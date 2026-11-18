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
// Dates in the account's time zone (Toronto), so the suite passes at any hour.
const day = (n) => new Date(Date.now() + n * 86_400_000).toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });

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

// Goal history: money you already had doesn't count as this month's saving; entries can be fixed or removed.
const goalOf = async (id) => (await api('/api/mobile/summary')).goals.find((g) => g.id === id);
const savedBefore = (await api('/api/mobile/summary')).month.savedMinor;
await api(`/api/mobile/goals/${e}`, { method: 'PATCH', body: { add: 4500, alreadyHad: true } });
s = await api('/api/mobile/summary');
check('money you already had raises the goal but not this month’s saving', (await goalOf(e)).currentMinor === 460_000 && s.month.savedMinor === savedBefore);
let entries = (await api(`/api/mobile/goals/${e}`)).contributions;
const opening = entries.find((c) => c.source === 'opening');
check('it is marked as money you already had', opening && opening.amountMinor === 450_000);
assert.equal((await api(`/api/mobile/goals/${e}/contributions/${opening.id}`, { method: 'PATCH', body: { amount: 4000 } })).status, 200);
check('editing an entry moves the goal total by the difference', (await goalOf(e)).currentMinor === 410_000);
check('a date that doesn’t exist is refused', (await api(`/api/mobile/goals/${e}/contributions/${opening.id}`, { method: 'PATCH', body: { date: '2026-02-31' } })).status === 400);
assert.equal((await api(`/api/mobile/goals/${e}/contributions/${opening.id}`, { method: 'DELETE' })).status, 200);
check('removing an entry takes it off the goal', (await goalOf(e)).currentMinor === 10_000 && (await api(`/api/mobile/goals/${e}`)).contributions.length === 1);
check('a malformed id is “not found”, not a crash', (await api(`/api/mobile/goals/${e}/contributions/not-a-uuid`, { method: 'DELETE' })).status === 404);

// Recurring: say something isn't, and undo it.
assert.equal((await api('/api/mobile/recurring', { body: { action: 'not-recurring', name: 'Tim Hortons' } })).status, 200);
check('“not recurring” is remembered by name', (await api('/api/mobile/recurring')).notRecurring.some((x) => (x.name ?? x) === 'Tim Hortons'));
await api('/api/mobile/recurring', { body: { action: 'restore', name: 'Tim Hortons' } });
check('and can be undone', !(await api('/api/mobile/recurring')).notRecurring.some((x) => (x.name ?? x) === 'Tim Hortons'));
const weekday = await api('/api/schedules', { body: { name: 'Breakfast (weekdays)', amount: '25', cadence: 'weekly', startDate: day(1), direction: 'outflow' } });
check('a weekday habit can be added as a weekly amount', weekday.status < 300);
const breakfast = (await api('/api/mobile/summary')).plan.bills.find((b) => /breakfast/i.test(b.name));
check('a weekly $25 counts as $108.33 a month, not 4 weeks', breakfast && breakfast.monthlyMinor === 10_833);

// Split one purchase across categories.
const one = (await api('/api/transactions', { body: { amount: '120.00', description: 'Costco', accountId: acct, categoryId: groceries.id, postedDate: day(0), type: 'expense' } }));
const costco = one.id ?? one.transaction?.id ?? (await api(`/api/mobile/transactions?q=costco`)).transactions[0].id;
check('parts that don’t add up are refused', (await api(`/api/mobile/transactions/${costco}/categories`, { method: 'PUT', body: { lines: [{ categoryId: groceries.id, amount: 90 }, { categoryId: dining.id, amount: 20 }] } })).status === 400);
assert.equal((await api(`/api/mobile/transactions/${costco}/categories`, { method: 'PUT', body: { lines: [{ categoryId: groceries.id, amount: 90 }, { categoryId: dining.id, amount: 30 }] } })).status, 200);
const parts = (await api(`/api/mobile/transactions/${costco}`)).parts;
check('a purchase can be split across categories', parts?.length === 2 && parts.reduce((t, x) => t + Math.abs(x.amountMinor), 0) === 12_000);

// A card purchase paid off from chequing is $500 of spending, not $1,000.
const spentBefore = (await api('/api/mobile/summary')).month.spentMinor;
const card = (await api('/api/mobile/accounts', { body: { name: 'Test Visa', type: 'credit_card', balance: 0 } })).id;
assert.equal((await api('/api/transactions', { body: { amount: '500.00', description: 'Best Buy', accountId: card, categoryId: groceries.id, postedDate: day(0), type: 'expense' } })).status < 300, true);
assert.equal((await api('/api/transactions', { body: { amount: '500.00', description: 'TEST VISA PAYMENT', accountId: acct, postedDate: day(0), type: 'debt_payment' } })).status < 300, true);
s = await api('/api/mobile/summary');
check('a card purchase and paying the card count once', s.month.spentMinor - spentBefore === 50_000);
const act = await api(`/api/mobile/transactions?from=${day(0)}&to=${day(0)}`);
check('paying the card is a move between your accounts, not spending', act.transactions.find((t) => t.name === 'TEST VISA PAYMENT')?.move === true);
check('next month comes from what is scheduled, with every line itemised', s.nextMonth && s.nextMonth.lines.every((l) => Array.isArray(l.items)) && typeof s.nextMonth.freeMinor === 'number');
check('next month’s pay is the paydays that fall in it', s.nextMonth.lines.find((l) => l.key === 'income').items.every((i) => i.date.startsWith(s.nextMonth.month)));

// Someone else can't see or change any of it.
const mine = token;
token = (await api('/api/mobile/auth/sign-up', { body: { firstName: 'Other', email: `other-${Date.now()}@example.com`, password: 'correcthorse1' } })).token;
const theirCats = (await api('/api/mobile/transactions')).categories;
check('another account can’t read my goal history', (await api(`/api/mobile/goals/${e}`)).contributions?.length !== 1);
check('another account can’t remove my goal entries', (await api(`/api/mobile/goals/${e}/contributions/${entries[0].id}`, { method: 'DELETE' })).status === 404);
check('another account can’t split my purchase', (await api(`/api/mobile/transactions/${costco}/categories`, { method: 'PUT', body: { lines: [{ categoryId: theirCats[0].id, amount: 60 }, { categoryId: theirCats[1].id, amount: 60 }] } })).status === 404);
token = mine;
check('…and my split is unchanged', (await api(`/api/mobile/transactions/${costco}`)).parts?.length === 2);
check('my categories can’t be used by someone else', (await api(`/api/mobile/transactions/${costco}/categories`, { method: 'PUT', body: { lines: [{ categoryId: theirCats[0].id, amount: 60 }, { categoryId: groceries.id, amount: 60 }] } })).status === 400);

console.log(`\n${n} plan checks passed.`);
