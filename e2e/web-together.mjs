// The signed-in website's Together page and goal controls, in a real browser with
// two accounts: start a space, invite by email, the second person joins through the
// link, both see the space, a shared purchase, the split, recording a payment back
// (a record, not a payment), cancelling an invite, removing a member. And Goals: a
// new goal that starts next month, then started now, from the website.
//   node e2e/web-together.mjs   (dev server; APP_URL to point elsewhere; SHOTS=dir for screenshots)
import { execSync } from 'node:child_process';
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL ?? 'postgres://appuser@127.0.0.1:5434/hosted';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const step = (s) => console.log(`\n▸ ${s}`);
const stamp = Date.now();
try { execSync(`psql "${DB}" -tAqc "delete from pockit.rate_limits where key like 'signup:%' or key like 'sign-in:%' or key like 'signin:%'"`, { stdio: 'ignore' }); } catch { /* not local */ }

// The dev server compiles a page the first time it's asked for, which on a CI runner
// can take longer than a click's 30 seconds: ask for every page used here once, first.
for (const path of ['/together', '/goals', '/overview', '/sign-in']) {
  await fetch(`${B}${path}`, { redirect: 'manual', signal: AbortSignal.timeout(180_000) }).catch(() => null);
}

const b = await chromium.launch();
async function person(name) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const email = `webtog-${name.toLowerCase()}-${stamp}@example.com`, password = 'correcthorse1';
  const made = await (await ctx.request.post(`${B}/api/mobile/auth/sign-up`, { data: { firstName: name, email, password, timezone: 'America/Toronto' } })).json();
  const H = { authorization: `Bearer ${made.token}` };
  await ctx.request.post(`${B}/api/onboarding`, { headers: H, data: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '3000' }] } });
  await ctx.request.post(`${B}/api/onboarding/apply`, { headers: H });
  await ctx.request.patch(`${B}/api/onboarding/state`, { headers: H, data: { tourCompleted: true } });
  const p = await ctx.newPage();
  p.setDefaultNavigationTimeout(90_000);
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(`${B}/sign-in`);
  await p.fill('#email', email); await p.fill('#password', password);
  await p.getByRole('button', { name: /sign in/i }).click();
  await p.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 40000 });
  return { name, email, p, errs, ctx };
}
const shot = async (p, n) => { if (!process.env.SHOTS) return; await p.waitForTimeout(400); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); };

const ava = await person('Ava');
const ben = await person('Ben');

step('Together is in the website’s navigation');
await ava.p.goto(`${B}/overview`);
ok('a Together link in the sidebar', await ava.p.locator('a[href="/together"]').first().isVisible());
await ava.p.locator('a[href="/together"]').first().click();
await ava.p.waitForURL(/\/together/);
await ava.p.getByRole('heading', { name: 'Share money with someone' }).waitFor({ timeout: 30000 });
ok('with no shared space yet, it offers to start one', true);

step('Ava starts a space and invites Ben by email');
await ava.p.getByLabel('Shared space name').fill('Flat');
// Creating switches into the new space with a full page load: wait for it before going on.
await Promise.all([ava.p.waitForEvent('load', { timeout: 90_000 }), ava.p.getByRole('button', { name: 'Create' }).click()]);
await ava.p.getByRole('heading', { name: 'Flat' }).waitFor({ timeout: 30000 });
ok('the space appears, and Ava is using it', await ava.p.getByText('You’re in this space').waitFor({ timeout: 60000 }).then(() => true, () => false));
await ava.p.getByLabel('Email to invite').fill(ben.email);
await ava.p.getByRole('button', { name: 'Invite', exact: true }).click();
const link = await ava.p.locator('code').first().textContent({ timeout: 20000 });
ok('an invite link is shown to copy', /\/join\/[A-Za-z0-9_-]{30,}$/.test(link ?? ''), link);
ok('Ben is listed as invited, with an expiry', await ava.p.getByText(ben.email, { exact: false }).first().isVisible());

step('Ben opens the link and joins');
await ben.p.goto(link);
await ben.p.waitForURL(/\/overview/, { timeout: 30000 });
await ben.p.goto(`${B}/together`);
await ben.p.getByRole('heading', { name: 'Flat' }).waitFor({ timeout: 30000 });
ok('Ben sees the space with both members', await ben.p.getByText('Ava, You').or(ben.p.getByText('You, Ava')).first().isVisible());

step('A shared purchase, the split, and who owes whom');
await ava.p.reload();
await ava.p.getByRole('heading', { name: 'Flat' }).waitFor();
await ava.p.getByRole('button', { name: 'Add a shared purchase' }).click();
await ava.p.getByLabel('What was it?').fill('Groceries');
await ava.p.getByLabel('Amount').fill('120');
await ava.p.getByRole('button', { name: 'Add', exact: true }).click();
await ava.p.getByText('Groceries').first().waitFor({ timeout: 20000 });
ok('the purchase shows under recent shared purchases', true);
await ben.p.reload();
await ben.p.getByText('You owe Ava').waitFor({ timeout: 20000 });
ok('Ben sees “You owe Ava $60” (split equally)', await ben.p.getByText('$60').first().isVisible());
await shot(ben.p, 'web-together-ben');

await ben.p.getByRole('button', { name: 'Record payment' }).click();
ok('recording a payment says Pockit doesn’t send money', await ben.p.getByText('Pockit doesn’t send money').isVisible());
await ben.p.getByPlaceholder('Note (optional), e.g. e-Transfer').fill('e-Transfer');
await ben.p.getByRole('button', { name: 'Record it' }).click();
await ben.p.getByText('All square.').waitFor({ timeout: 20000 });
ok('after recording it, they’re all square', true);

step('Custom split (owner only), cancelling an invite, removing a member');
await ava.p.reload();
await ava.p.getByRole('button', { name: 'Change shares' }).click();
const inputs = ava.p.getByLabel(/share in percent/);
await inputs.nth(0).fill('70'); await inputs.nth(1).fill('30');
await ava.p.getByRole('button', { name: 'Save shares' }).click();
await ava.p.getByText('How it splits · custom').waitFor({ timeout: 20000 });
ok('the split is now 70 / 30', await ava.p.getByText('70%').first().isVisible());
await ben.p.reload();
ok('Ben can’t change the split', !(await ben.p.getByRole('button', { name: 'Change shares' }).isVisible().catch(() => false)));
await ava.p.getByRole('button', { name: 'Or make a link to share' }).click();
await ava.p.getByRole('button', { name: 'Cancel invite' }).first().waitFor();
await ava.p.getByRole('button', { name: 'Cancel invite' }).first().click();
await ava.p.waitForTimeout(1500);
ok('the pending link is cancelled', await ava.p.getByRole('button', { name: 'Cancel invite' }).count() === 0);
await shot(ava.p, 'web-together-ava');
await ava.p.getByRole('button', { name: 'Remove Ben' }).click();
await ava.p.getByRole('button', { name: 'Remove', exact: true }).click();
await ava.p.waitForTimeout(1500);
ok('Ben is removed', !(await ava.p.getByText('Ben', { exact: true }).isVisible().catch(() => false)));
await ben.p.goto(`${B}/together`);
await ben.p.getByRole('heading', { name: 'Share money with someone' }).waitFor({ timeout: 30000 });
ok('Ben no longer sees the space', !(await ben.p.getByRole('heading', { name: 'Flat' }).isVisible().catch(() => false)));

step('Goals on the website: a goal that starts next month');
await ben.p.goto(`${B}/goals`);
await ben.p.getByRole('button', { name: 'New goal' }).first().click();
await ben.p.getByLabel('What are you saving for?').fill('Trip');
await ben.p.getByLabel('How much do you need?').fill('2400');
await ben.p.getByRole('button', { name: 'Next month' }).click();
await ben.p.getByLabel('By when? (optional)').fill(`${new Date().getFullYear() + 1}-12-01`);
ok('it explains nothing comes off this month', await ben.p.getByText('Nothing comes off this month’s plan').isVisible());
await ben.p.getByRole('button', { name: 'Create goal' }).click();
await ben.p.getByText(/Starts \w+ \d{4}: nothing comes off your plan before then/).waitFor({ timeout: 30000 });
ok('the goal shows when it starts', true);
await shot(ben.p, 'web-goals');
await ben.p.getByRole('button', { name: 'Now', exact: true }).click();
await ben.p.getByText('Saving now: it comes off what you can spend each month.').waitFor({ timeout: 20000 });
ok('“Now” starts it this month', true);

ok('no page errors', !ava.errs.length && !ben.errs.length, [...ava.errs, ...ben.errs].join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed` : '\nWebsite Together and goals: all checks passed.');
process.exit(fails ? 1 : 0);
