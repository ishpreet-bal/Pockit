/**
 * The plan, goals and Activity, wired together. Run: node e2e/plan.mjs
 *  - monthly savings are the goals' monthly amounts; changing one changes the plan and
 *    what's available, pausing takes a goal out, putting money in counts this month;
 *  - Activity filters (search, category, account, dates, sort) and transaction actions
 *    (flag, leave out of budgets, delete) really work.
 */
import assert from 'node:assert/strict';

const base = process.env.BASE ?? 'http://localhost:3000';
let n = 0;
const check = (label, value) => { assert.ok(value, label); console.log(`  ✓ ${label}`); n++; };
let token = '';
const api = async (path, { method, body } = {}) => {
  const res = await fetch(`${base}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

token = (await api('/api/mobile/auth/sign-up', { body: { firstName: 'Plan', email: `plan-${Date.now()}@example.com`, password: 'correcthorse1' } })).token;
await api('/api/onboarding', { body: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '3000' }] } });
await api('/api/onboarding/apply', { method: 'POST' });
await api('/api/schedules', { body: { name: 'Pay', amount: '2000', cadence: 'biweekly', startDate: day(6), direction: 'inflow' } });

const e = (await api('/api/mobile/goals', { body: { name: 'Emergency fund', target: 5000, monthly: 300 } })).id;
const v = (await api('/api/mobile/goals', { body: { name: 'Vacation', target: 2000, monthly: 200 } })).id;
let s = await api('/api/mobile/summary');
check('monthly savings = the goals’ monthly amounts', s.plan.savingsMinor === 50_000);
check('income is the pay as a monthly amount', s.plan.incomeMinor > 400_000 && s.plan.incomeMinor < 450_000);
check('free = income − bills − debt − budgets − savings', s.plan.freeMinor === s.plan.incomeMinor - s.plan.billsMinor - s.plan.debtMinor - s.plan.budgetsMinor - s.plan.savingsMinor);
check('available takes off the savings still to put aside', s.allowance.savingsLeftMinor === 50_000 && s.allowance.availableMinor === s.allowance.bankMinor - s.allowance.cardsMinor - s.allowance.billsMinor - 50_000 - s.allowance.plannedLeftMinor);
check('every step is its own line, ending in the answer', s.allowance.lines.map((l) => l.key).join() === 'bank,cards,bills,savings,planned,available');
const before = s.allowance.availableMinor;

assert.equal((await api(`/api/mobile/goals/${v}`, { method: 'PATCH', body: { monthly: 400 } })).status, 200);
s = await api('/api/mobile/summary');
check('raising a goal’s amount raises savings and lowers what’s available', s.plan.savingsMinor === 70_000 && s.allowance.availableMinor === before - 20_000);

await api(`/api/mobile/goals/${v}`, { method: 'PATCH', body: { paused: true } });
s = await api('/api/mobile/summary');
check('a paused goal takes nothing', s.plan.savingsMinor === 30_000 && s.goals.find((g) => g.id === v).paused === true);
await api(`/api/mobile/goals/${v}`, { method: 'PATCH', body: { paused: false } });

await api(`/api/mobile/goals/${e}`, { method: 'PATCH', body: { add: 100 } });
s = await api('/api/mobile/summary');
check('money put in this month counts against what’s still to put aside', s.allowance.savingsLeftMinor === 20_000 + 40_000 && s.month.savedMinor === 10_000);
const hist = await api(`/api/mobile/goals/${e}`);
check('the goal keeps a history', hist.contributions.length === 1 && hist.contributions[0].amountMinor === 10_000);
check('the goal says when it’ll be done', typeof s.goals.find((g) => g.id === e).projected === 'string');
check('the calendar has the pay and one line for goal money', s.calendar.some((c) => c.kind === 'income') && s.calendar.filter((c) => c.kind === 'goal').length === 1);

// Activity
const meta = await api('/api/mobile/transactions');
const acct = meta.accounts[0].id;
const groceries = meta.categories.find((c) => /grocer/i.test(c.name));
const dining = meta.categories.find((c) => /restaurant|eating|dining/i.test(c.name)) ?? meta.categories.find((c) => c.kind === 'expense' && c.id !== groceries.id);
for (const [description, amount, categoryId, postedDate] of [['Loblaws', '82.10', groceries.id, day(-1)], ['Pizza Pizza', '24.50', dining.id, day(-2)], ['Metro', '41.00', groceries.id, day(-40)]]) {
  assert.equal((await api('/api/transactions', { body: { amount, description, accountId: acct, categoryId, postedDate, type: 'expense' } })).status < 300, true);
}
const range = `from=${day(-60)}&to=${day(0)}`;
let list = await api(`/api/mobile/transactions?${range}`);
check('a date range reaches back past this month', list.transactions.length === 3);
check('search finds by name', (await api(`/api/mobile/transactions?${range}&q=pizza`)).transactions.length === 1);
check('category filter', (await api(`/api/mobile/transactions?${range}&category=${groceries.id}`)).transactions.length === 2);
check('account filter', (await api(`/api/mobile/transactions?${range}&account=${acct}`)).transactions.length === 3);
const largest = (await api(`/api/mobile/transactions?${range}&sort=largest`)).transactions;
check('sort by size', largest[0].name === 'Loblaws' && largest[2].name === 'Pizza Pizza');

const pizza = list.transactions.find((t) => t.name === 'Pizza Pizza');
await api(`/api/transactions/${pizza.id}`, { method: 'PATCH', body: { needsReview: true } });
check('flagging is remembered', (await api(`/api/mobile/transactions/${pizza.id}`)).needsReview === true);
await api(`/api/transactions/${pizza.id}`, { method: 'PATCH', body: { type: 'transfer' } });
check('left out of budgets: gone from the list…', (await api(`/api/mobile/transactions?${range}`)).transactions.length === 2);
const withOut = await api(`/api/mobile/transactions?${range}&excluded=1`);
check('…and shown, marked, when asked for', withOut.transactions.length === 3 && withOut.transactions.find((t) => t.id === pizza.id).excluded === true);
const metro = list.transactions.find((t) => t.name === 'Metro');
assert.equal((await api(`/api/transactions/${metro.id}`, { method: 'DELETE' })).status, 200);
check('a purchase you added can be deleted', (await api(`/api/mobile/transactions?${range}`)).transactions.length === 1);

console.log(`\n${n} plan checks passed.`);
