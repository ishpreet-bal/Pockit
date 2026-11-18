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

step('Budget on the website: how the month adds up');
await p.goto(`${B}/budget`);
await p.getByText('How your month adds up', { exact: true }).waitFor({ timeout: 30000 });
await p.getByText('For everyday spending').waitFor({ timeout: 20000 });
const card = p.locator('section, div').filter({ has: p.getByText('How your month adds up', { exact: true }) }).last();
ok('pay, bills and what’s left are shown: $4,000 − $1,200 = $2,800', /\$4,000/.test(await card.textContent()) && /−\$1,200/.test(await card.textContent()) && /\$2,800/.test(await card.textContent()));
ok('someone new gets a starting split of that amount', await p.getByText('A starting split of $2,800').count() === 1);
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

ok('no errors on the page', errs.length === 0, errs.join(' | '));
await b.close();
console.log(fails ? `\n${fails} failed.` : '\nWebsite parity: all checks passed.');
process.exit(fails ? 1 : 0);
