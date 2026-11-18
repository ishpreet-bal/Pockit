// The adaptive budget, end to end: pay − bills − savings = everyday spending,
// split across categories; the savings target moves it; goals count toward the
// target; categories can be added, renamed and deleted without losing purchases.
//   node e2e/budget.mjs   (against the dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let token = null;
async function api(path, { method, body, as } = {}) {
  const res = await fetch(`${B}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${as ?? token}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const step = (s) => console.log(`\n▸ ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const day = (n) => new Date(Date.parse(`${today}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const monthAgo = (m, d = 10) => { const t = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); t.setUTCMonth(t.getUTCMonth() - m); return `${t.toISOString().slice(0, 7)}-${String(d).padStart(2, '0')}`; };

step('Someone paid $4,000 a month, with $1,200 of bills');
const s = await api('/api/mobile/auth/sign-up', { body: { firstName: 'Bea', email: `budget-${Date.now()}@example.com`, password: 'a-long-password-1', timezone: 'America/Toronto' } });
assert.equal(s.status, 201, JSON.stringify(s));
token = s.token;
await api('/api/onboarding', { body: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '3000' }] } });
await api('/api/onboarding/apply', { method: 'POST' });
await api('/api/schedules', { body: { name: 'Pay', amount: '4000', cadence: 'monthly', startDate: day(5), direction: 'inflow', dayOfMonth: Number(day(5).slice(8)) } });
await api('/api/schedules', { body: { name: 'Rent', amount: '1100', cadence: 'monthly', startDate: day(9), direction: 'outflow', dayOfMonth: Number(day(9).slice(8)) } });
await api('/api/schedules', { body: { name: 'Phone', amount: '100', cadence: 'monthly', startDate: day(12), direction: 'outflow', dayOfMonth: Number(day(12).slice(8)) } });
let b = await api('/api/mobile/budget');
assert.equal(b.status, 200, JSON.stringify(b));
assert.equal(b.plan.incomeMinor, 400000);
assert.equal(b.plan.fixedMinor, 120000);
assert.equal(b.plan.flexibleMinor, 280000);
ok(`$4,000 − $1,200 = ${b.plan.flexibleMinor / 100} for everyday spending (no savings yet)`);
assert.equal(b.plan.basis, 'typical');
const flex = b.categories.filter((c) => c.flexible);
assert.ok(flex.length >= 4, 'flexible categories');
assert.ok(b.categories.some((c) => c.name === 'Housing' && !c.flexible), 'housing is a bill category');
assert.equal(flex.reduce((t, c) => t + (c.suggestedMinor ?? 0), 0), 280000);
ok('a new person gets a typical split of exactly that amount; housing and bills aren’t in it');

step('A savings target of $800 takes $800 from everyday spending');
const preview = await api('/api/mobile/budget?target=80000');
assert.equal(preview.plan.flexibleMinor, 200000);
assert.equal(preview.plan.preview, true);
assert.equal((await api('/api/mobile/budget')).plan.savingsTargetMinor, null);
ok('previewing a target shows $2,000 and saves nothing');
assert.equal((await api('/api/mobile/budget', { body: { lines: [], savingsTarget: 800 } })).status, 200);
b = await api('/api/mobile/budget');
assert.equal(b.plan.savingsTargetMinor, 80000);
assert.equal(b.plan.flexibleMinor, 200000);
ok('saved: $4,000 − $1,200 − $800 = $2,000');

step('Goals count toward the target, not on top of it');
const goal = await api('/api/mobile/goals', { body: { name: 'Emergency fund', target: 5000, monthly: 600 } });
assert.ok(goal.status < 300, JSON.stringify(goal));
b = await api('/api/mobile/budget');
assert.equal(b.plan.goalsMinor, 60000);
assert.equal(b.plan.savingsMinor, 80000);
assert.equal(b.plan.unassignedSavingsMinor, 20000);
assert.equal(b.plan.flexibleMinor, 200000);
ok('$600 to a goal is part of the $800: still $2,000 to spend, $200 not given to a goal yet');
const plan = (await api('/api/mobile/summary')).plan;
assert.equal(plan.savingsMinor, 80000);
ok('the monthly plan on Home agrees ($800 saved)');

step('Use the suggested budget, then raise savings: the budget follows');
const use = b.categories.filter((c) => c.flexible && c.suggestedMinor).map((c) => ({ categoryId: c.id, amount: c.suggestedMinor / 100 }));
assert.equal((await api('/api/mobile/budget', { body: { lines: use } })).status, 200);
b = await api('/api/mobile/budget');
assert.equal(b.hasPlan, true);
assert.equal(b.plan.savingsTargetMinor, 80000, 'saving the plan keeps the target');
assert.equal(b.categories.filter((c) => c.planMinor).reduce((t, c) => t + c.planMinor, 0), 200000);
ok('budget saved, adding up to the $2,000, and the target is kept');

step('Add, rename and delete a category without losing purchases');
const pets = await api('/api/mobile/categories', { body: { name: 'Pets', kind: 'expense' } });
assert.ok(pets.category?.id, JSON.stringify(pets));
const acct = (await api('/api/mobile/balance')).accounts[0];
for (const [d, a] of [[monthAgo(1), 60], [monthAgo(2), 45], [today, 30]]) {
  const t = await api('/api/transactions', { body: { accountId: acct.id, postedDate: d, amount: String(a), type: 'expense', description: 'Pet store', categoryId: pets.category.id } });
  assert.ok(t.status < 300, JSON.stringify(t));
}
b = await api('/api/mobile/budget');
const petLine = b.categories.find((c) => c.id === pets.category.id);
assert.ok(petLine && petLine.flexible, 'a new category is part of everyday spending');
assert.equal(petLine.averageMinor, 5250);
ok(`Pets added, and its average is worked out from past months ($${petLine.averageMinor / 100})`);
assert.equal((await api(`/api/mobile/categories/${pets.category.id}`, { method: 'PATCH', body: { name: 'Pet care' } })).status, 200);
assert.ok((await api('/api/mobile/budget')).categories.some((c) => c.name === 'Pet care'));
ok('renamed to Pet care');
const food = b.categories.find((c) => c.name === 'Food');
assert.equal((await api(`/api/mobile/categories/${pets.category.id}`, { method: 'DELETE', body: {} })).status, 400);
const del = await api(`/api/mobile/categories/${pets.category.id}`, { method: 'DELETE', body: { moveTo: food.id } });
assert.equal(del.status, 200, JSON.stringify(del));
assert.equal(del.moved, 3);
const txns = await api(`/api/mobile/transactions?from=${monthAgo(3, 1)}&to=${today}`);
const petTxns = (txns.transactions ?? []).filter((t) => t.description === 'Pet store' || t.name === 'Pet store');
assert.equal(petTxns.length, 3, 'purchases still there');
assert.ok(!(await api('/api/mobile/budget')).categories.some((c) => c.id === pets.category.id), 'gone from the budget');
ok('deleting asks where its purchases go; all 3 moved to Food, none lost');

step('Someone else can’t touch these categories');
const other = await api('/api/mobile/auth/sign-up', { body: { firstName: 'Ox', email: `budget-other-${Date.now()}@example.com`, password: 'a-long-password-1', timezone: 'America/Toronto' } });
assert.equal((await api(`/api/mobile/categories/${food.id}`, { method: 'PATCH', body: { name: 'Mine now' }, as: other.token })).status, 404);
assert.equal((await api(`/api/mobile/categories/${food.id}`, { method: 'DELETE', body: { moveTo: food.id }, as: other.token })).status, 400);
ok('another account gets “not found”');

step('The Budget screen shows the month and moves with the savings target');
const br = await chromium.launch();
const ctx = await br.newContext({ viewport: { width: 390, height: 844 } });
await ctx.addInitScript((t) => { sessionStorage.setItem('pockit.session', t); try { localStorage.setItem('pockit.tourDone', '1'); } catch {} }, token);
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`${B}/app/budget`, { waitUntil: 'load' });
await p.getByText('HOW YOUR MONTH ADDS UP').waitFor({ timeout: 30000 });
const body = async () => (await p.textContent('body')) ?? '';
assert.ok(/Expected pay/.test(await body()) && /\$4,000/.test(await body()), 'expected pay shown');
assert.ok(/For everyday spending/.test(await body()) && /\$2,000/.test(await body()), 'everyday spending shown');
ok('the month adds up on screen: $4,000 pay, $2,000 for everyday spending');
await p.getByText('Change how much you save').click();
const input = p.getByLabel('Monthly savings target');
await input.fill('1000');
await p.getByText(/would go from \$2,000 to/).waitFor({ timeout: 10000 });
assert.ok(/to \$1,800/.test(await body()), 'preview says $1,800');
ok('typing $1,000 previews $1,800 for everyday spending');
await p.getByRole('button', { name: 'Save target' }).click();
await p.getByText(/went down from \$2,000 to \$1,800/).waitFor({ timeout: 15000 });
b = await api('/api/mobile/budget');
assert.equal(b.plan.savingsTargetMinor, 100000);
assert.equal(b.categories.filter((c) => c.planMinor && c.flexible).reduce((t, c) => t + c.planMinor, 0), 180000);
ok('saved: the budget now adds up to $1,800, keeping its split, and says what changed');
assert.equal(errs.length, 0, errs.join(' | '));
ok('no errors on the page');
await br.close();

console.log('\nBudget: all checks passed.');
