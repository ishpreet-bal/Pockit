// Small things that should just work:
// - The password Show button appears only once something is typed, on the website
//   and in the app, without the field moving, and goes away when it's emptied.
// - The spending wheel fills once, smoothly, even when its numbers arrive late:
//   it never snaps back and starts again, and it never says "nothing spent" while
//   it's still loading.
//   node e2e/polish.mjs   (against the dev server; APP_URL to point elsewhere)
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let fails = 0;
// Same place and size, to within half a pixel (sub-pixel rounding isn't movement).
const same = (a, b) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) < 0.5);
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

const b = await chromium.launch();

console.log('\n▸ Password Show button, website');
{
  const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
  for (const path of ['/sign-up', '/sign-in']) {
    await p.goto(`${B}${path}`, { waitUntil: 'networkidle' });
    if (path === '/sign-up') { await p.locator('#firstName').fill('Wren'); await p.getByRole('button', { name: 'Continue' }).click(); }
    const field = p.locator('#password');
    await field.waitFor();
    await p.waitForTimeout(600); // let the step's entrance (a short slide up) finish before measuring
    const show = p.getByRole('button', { name: 'Show password' });
    ok(`${path}: no Show button on an empty field`, await show.count() === 0);
    const before = await field.boundingBox();
    await field.type('x');
    ok(`${path}: it appears with the first character`, await show.count() === 1);
    const after = await field.boundingBox();
    ok(`${path}: the field doesn't move or resize`, same(before, after), `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
    await show.click();
    ok(`${path}: it shows the password`, await field.getAttribute('type') === 'text');
    await field.fill('');
    ok(`${path}: emptying the field hides the button and the password again`, await show.count() === 0 && await field.getAttribute('type') === 'password');
  }
  await p.close();
}

console.log('\n▸ Password Show button, app');
{
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto(`${B}/app/sign-in`, { waitUntil: 'load' });
  const field = p.getByLabel('Password', { exact: true });
  await field.waitFor({ timeout: 30000 });
  const show = p.getByRole('button', { name: 'Show password' });
  ok('sign in: no Show button on an empty field', await show.count() === 0);
  const before = await field.boundingBox();
  await field.pressSequentially('x');
  await show.waitFor({ timeout: 3000 }).catch(() => {});
  ok('sign in: it appears with the first character', await show.count() === 1);
  const after = await field.boundingBox();
  ok('sign in: the field doesn’t move or resize', same(before, after), `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  await show.click();
  ok('sign in: it shows the password', await field.getAttribute('type') !== 'password');
  await field.fill('');
  await p.waitForTimeout(100);
  ok('sign in: emptying it hides the button and the password', await show.count() === 0 && await field.getAttribute('type') === 'password');
  await p.close();
}

console.log('\n▸ The spending wheel, with its numbers arriving late');
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
  const api = async (path, body, token) => {
    const r = await ctx.request.fetch(`${B}${path}`, { method: body ? 'POST' : 'GET', headers: token ? { authorization: `Bearer ${token}` } : {}, data: body });
    return r.json();
  };
  const { token } = await api('/api/mobile/auth/sign-up', { firstName: 'Wren', email: `wheel-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' });
  await api('/api/onboarding', { accounts: [{ name: 'Chequing', type: 'chequing', balance: '2000' }] }, token);
  await api('/api/onboarding/apply', {}, token);
  await ctx.request.patch(`${B}/api/onboarding/state`, { headers: { authorization: `Bearer ${token}` }, data: { tourCompleted: true } });
  const acct = (await api('/api/mobile/balance', null, token)).accounts[0];
  const cats = (await api('/api/mobile/budget', null, token)).categories.filter((c) => c.flexible);
  for (const [i, amt] of [120, 80, 45, 30].entries()) {
    await api('/api/transactions', { accountId: acct.id, postedDate: today, amount: String(amt), type: 'expense', description: `Shop ${i}`, categoryId: cats[i].id }, token);
  }
  // The dev server compiles an endpoint the first time it's called; on a CI runner that
  // can add seconds on top of the deliberate 700 ms below. Call the ones Spending uses first.
  for (const path of ['/api/mobile/outlook', '/api/mobile/summary', '/api/mobile/budget', '/api/mobile/me']) await api(path, null, token).catch(() => null);
  await ctx.addInitScript((t) => { sessionStorage.setItem('pockit.session', t); try { localStorage.setItem('pockit.tourDone', '1'); } catch {} }, token);
  const p = await ctx.newPage();
  // A slow phone connection: the budget answer takes 700 ms.
  await p.route('**/api/mobile/budget', async (rq) => { await new Promise((r) => setTimeout(r, 700)); await rq.continue(); });
  await p.goto(`${B}/app`, { waitUntil: 'load' });
  await p.getByText('Spending', { exact: true }).first().waitFor({ timeout: 30000 });
  // Watch every frame from the moment Spending is opened.
  await p.evaluate(() => {
    const w = window; w.__cover = []; w.__empty = false;
    const tick = () => {
      const svg = [...document.querySelectorAll('svg')].find((s) => s.getAttribute('width') === '128');
      const circles = svg ? svg.querySelectorAll('circle') : [];
      const cover = circles.length > 1 ? circles[circles.length - 1] : null;
      if (cover) w.__cover.push(Math.abs(Number.parseFloat(cover.getAttribute('stroke-dashoffset') ?? cover.style.strokeDashoffset ?? '0') || 0));
      if (document.body.innerText.includes('Nothing spent yet this month')) w.__empty = true;
      if (w.__cover.length < 400) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await p.getByText('Spending', { exact: true }).first().click();
  // Wait for the wheel to appear (slower on a cold server), then for it to fill.
  await p.waitForFunction(() => window.__cover.length > 0, null, { timeout: 30000 }).catch(() => null);
  await p.waitForTimeout(2600);
  const { cover, empty } = await p.evaluate(() => ({ cover: window.__cover, empty: window.__empty }));
  const drops = cover.filter((v, i) => i > 0 && v < cover[i - 1] - 0.5).length;
  ok('the wheel was drawn and filled in', cover.length > 10 && Math.max(...cover) > 300, `${cover.length} frames, max ${Math.max(0, ...cover).toFixed(0)}`);
  ok('it fills once: never snaps back and starts again', drops === 0, `${drops} snap-backs`);
  ok('it never says “nothing spent” while loading', !empty);
  ok('the categories it shows are the real ones', await p.getByText(cats[0].name, { exact: true }).first().waitFor({ timeout: 15000 }).then(() => true, () => false));

  // Back to Overview and in again: drawn at once, from what was already loaded.
  await p.getByText('Overview', { exact: true }).first().click();
  await p.waitForTimeout(300);
  await p.getByText('Spending', { exact: true }).first().click();
  await p.waitForTimeout(150);
  ok('coming back, the categories are there straight away', await p.getByText(cats[0].name, { exact: true }).count() > 0);
  await ctx.close();
}

await b.close();
console.log(fails ? `\n${fails} failed.` : '\nPolish: all checks passed.');
process.exit(fails ? 1 : 0);
