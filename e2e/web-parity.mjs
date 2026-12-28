// The signed-in website gets the same refinements as the app.
// Budget: how the month adds up, a savings target that previews and then moves
// the everyday budget (keeping the split), and a starting split for someone new.
//   node e2e/web-parity.mjs   (against the dev server; APP_URL to point elsewhere)
//   SHOTS=dir to save screenshots.
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` — ${extra}`}`); if (!c) fails++; };
const step = (s) => console.log(`\n▸ ${s}`);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const day = (n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
const EMAIL = `web-${Date.now()}@example.com`, PASSWORD = 'correcthorse1';
const made = await (await ctx.request.post(`${B}/api/mobile/auth/sign-up`, { data: { firstName: 'Rae', email: EMAIL, password: PASSWORD, timezone: 'America/Toronto' } })).json();
const H = { authorization: `Bearer ${made.token}` };
await ctx.request.post(`${B}/api/onboarding`, { headers: H, data: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '3000' }] } });
await ctx.request.post(`${B}/api/onboarding/apply`, { headers: H });
await ctx.request.patch(`${B}/api/onboarding/state`, { headers: H, data: { tourCompleted: true } });
await ctx.request.post(`${B}/api/schedules`, { headers: H, data: { name: 'Pay', amount: '4000', cadence: 'monthly', startDate: day(5), direction: 'inflow', dayOfMonth: Number(day(5).slice(8)) } });
await ctx.request.post(`${B}/api/schedules`, { headers: H, data: { name: 'Rent', amount: '1200', cadence: 'monthly', startDate: day(9), direction: 'outflow', dayOfMonth: Number(day(9).slice(8)) } });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
const shot = async (n) => { if (!process.env.SHOTS) return; await p.waitForTimeout(500); await p.screenshot({ path: `${process.env.SHOTS}/${n}.png`, fullPage: true }); };
await p.goto(`${B}/sign-in`);
await p.fill('#email', EMAIL); await p.fill('#password', PASSWORD);
await p.getByRole('button', { name: /sign in/i }).click();
await p.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 40000 });

step('Setup answers saved at the same moment are all kept');
{
  const patch = (data) => ctx.request.patch(`${B}/api/onboarding/state`, { headers: H, data });
  let lost = 0;
  for (let i = 0; i < 5; i++) {
    await Promise.all([patch({ answers: {}, stage: 'financial_setup_started' }), patch({ answers: { intents: ['save'] } }), patch({ answers: { comfort: 'stressful' } }), patch({ answers: { experience: 'new' } })]);
    const a = (await (await ctx.request.get(`${B}/api/onboarding/state`, { headers: H })).json()).answers;
    if (!(a.intents?.[0] === 'save' && a.comfort === 'stressful' && a.experience === 'new')) lost++;
  }
  ok('five rounds of four overlapping saves: nothing lost', lost === 0, `${lost} rounds lost an answer`);
  await patch({ stage: 'done' }); // back to a finished setup, so Home opens
}

step('Home on the website follows the setup answers, as Pock promised');
await ctx.request.patch(`${B}/api/onboarding/state`, { headers: H, data: { answers: { intents: ['spending'], comfort: 'stressful' } } });
await p.goto(`${B}/overview`);
await p.getByText('Safe to spend').first().waitFor({ timeout: 30000 });
ok('“it weighs on me” brings a plain explanation of the main number', await p.getByText('What “Safe to spend” means').count() === 1);
ok('“keeping spending on track” brings the budgets closest to running out', await p.getByRole('heading', { name: 'Budgets to watch' }).count() === 1);
await shot('home-focus');

step('Budget on the website: how the month adds up');
await p.goto(`${B}/budget`);
await p.getByText('How your month adds up', { exact: true }).waitFor({ timeout: 30000 });
await p.getByText('For everyday spending').waitFor({ timeout: 20000 });
const card = p.locator('section, div').filter({ has: p.getByText('How your month adds up', { exact: true }) }).last();
ok('pay, bills and what’s left are shown: $4,000 − $1,200 = $2,800', /\$4,000/.test(await card.textContent()) && /−\$1,200/.test(await card.textContent()) && /\$2,800/.test(await card.textContent()));
ok('someone new gets a starting split of that amount', await p.getByText('A starting split of $2,800').count() === 1);
const moneyIn = { textContent: () => p.getByRole('heading', { name: 'Money in this month' }).evaluate((h) => h.parentElement.parentElement.innerText) };
// In a month's last days, five days from now is next month's payday: then this month says none is left.
const sameMonth = day(5).slice(0, 7) === today.slice(0, 7);
ok('money in this month: the payday in 5 days is “still expected”, an estimate, nothing counted as arrived yet', !sameMonth ? /no payday is left in it/.test(await moneyIn.textContent()) :
  /Still expected · estimate/i.test(await moneyIn.textContent()) && /\$0\.00 so far|\$0 so far/.test(await moneyIn.textContent()) && /\+?\$4,000/.test(await moneyIn.textContent()), (await moneyIn.textContent()).slice(0, 200));
await shot('budget-new');
await p.getByRole('button', { name: 'Use this budget' }).click();
await p.getByText(/^Budget set: \$2,800 across \d+ categories\.$/).waitFor({ timeout: 15000 });
let api = await (await ctx.request.get(`${B}/api/mobile/budget`, { headers: H })).json();
ok('using it saves a budget that adds up to $2,800', api.hasPlan && api.categories.filter((c) => c.planMinor && c.flexible).reduce((t, c) => t + c.planMinor, 0) === 280000);

step('A savings target previews, then moves the budget');
await p.getByRole('button', { name: 'Set a savings target' }).click();
await p.getByLabel('Monthly savings target').fill('500');
await p.getByText(/would go from \$2,800 to/).waitFor({ timeout: 10000 });
ok('typing $500 previews $2,300 before anything is saved', /to \$2,300/.test(await card.textContent()) && (await (await ctx.request.get(`${B}/api/mobile/budget`, { headers: H })).json()).plan.savingsTargetMinor === null);
await shot('budget-preview');
await p.getByRole('button', { name: 'Save target' }).click();
await p.getByText(/went down from \$2,800 to \$2,300, spread across your categories the way you had it/).waitFor({ timeout: 15000 });
api = await (await ctx.request.get(`${B}/api/mobile/budget`, { headers: H })).json();
ok('saved: target $500, everyday budget now adds up to $2,300', api.plan.savingsTargetMinor === 50000 && api.categories.filter((c) => c.planMinor && c.flexible).reduce((t, c) => t + c.planMinor, 0) === 230000);
await shot('budget-saved');

step('Settings on the website: seven groups, each its own page');
const GROUPS = ['Personal information', 'Financial preferences', 'Appearance', 'Accessibility', 'Notifications', 'Connected accounts & security', 'Account management'];
await p.goto(`${B}/settings`);
const nav = p.getByRole('navigation', { name: 'Settings' });
await nav.waitFor({ timeout: 30000 });
ok('all seven groups are listed, in order', JSON.stringify(await nav.locator('li a > span > span:first-child').allTextContents()) === JSON.stringify(GROUPS));
for (const g of GROUPS) {
  await nav.getByRole('link', { name: new RegExp(`^${g.replace(/[&]/g, '.')}`) }).click();
  await p.getByRole('heading', { level: 2, name: g }).waitFor({ timeout: 15000 });
}
ok('each group opens its own page', true);
await shot('settings-account');

await p.goto(`${B}/settings?section=personal`, { waitUntil: 'networkidle' });
await p.getByLabel('First name').fill('Rae Lin');
await p.getByRole('button', { name: 'Save', exact: true }).click();
await p.getByText('Saved.', { exact: true }).waitFor({ timeout: 10000 });
ok('the name saves', (await (await ctx.request.get(`${B}/api/mobile/me`, { headers: H })).json()).name === 'Rae Lin');

await p.goto(`${B}/settings?section=accessibility`, { waitUntil: 'networkidle' });
await p.getByLabel(/Reduce motion on this site/).check();
await p.reload();
ok('“Reduce motion on this site” applies, and is remembered', await p.evaluate(() => document.documentElement.getAttribute('data-motion')) === 'reduced');
await p.getByLabel(/Reduce motion on this site/).uncheck();

await p.goto(`${B}/settings?section=security`, { waitUntil: 'networkidle' }); // typed before the page is live, React never sees it
await p.getByLabel('Current password').fill(PASSWORD);
ok('the password Show button appears only once something is typed', await p.getByRole('button', { name: 'Show password' }).waitFor({ timeout: 5000 }).then(() => true, () => false));
await p.getByLabel('New password').fill('anothergood1');
await p.getByRole('button', { name: 'Change password' }).click();
await p.getByText(/Password changed/).waitFor({ timeout: 15000 });
ok('the password changes, and the new one signs in', (await ctx.request.post(`${B}/api/mobile/auth/sign-in`, { data: { email: EMAIL, password: 'anothergood1' } })).status() === 200);
await shot('settings-security');

await p.goto(`${B}/settings?section=account`, { waitUntil: 'networkidle' });
await p.getByRole('button', { name: 'Sign out' }).click();
await p.waitForURL(/sign-in/, { timeout: 20000, waitUntil: 'commit' });
ok('Sign out signs out', /sign-in/.test(p.url()));

await p.fill('#email', EMAIL); await p.fill('#password', 'anothergood1');
await p.getByRole('button', { name: /sign in/i }).click();
await p.waitForURL((u) => !/sign-in/.test(u.pathname), { timeout: 40000 });
await p.goto(`${B}/settings?section=account`, { waitUntil: 'networkidle' });
await p.getByRole('button', { name: 'Delete account…' }).click();
await p.getByLabel('Your password, to confirm').fill('not-my-password');
await p.getByRole('button', { name: 'Delete my account' }).click();
await p.getByRole('alert').waitFor({ timeout: 10000 });
ok('a wrong password doesn’t delete anything: the account still signs in', (await ctx.request.post(`${B}/api/mobile/auth/sign-in`, { data: { email: EMAIL, password: 'anothergood1' } })).status() === 200);
await p.getByLabel('Your password, to confirm').fill('anothergood1');
await p.getByRole('button', { name: 'Delete my account' }).click();
await p.waitForURL(/welcome/, { timeout: 20000, waitUntil: 'commit' });
ok('the right password deletes the account', (await ctx.request.post(`${B}/api/mobile/auth/sign-in`, { data: { email: EMAIL, password: 'anothergood1' } })).status() !== 200);

ok('no errors on the page', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed.` : '\nWebsite parity: all checks passed.');
process.exit(fails ? 1 : 0);
