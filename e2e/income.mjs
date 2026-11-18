// Money in this month, reconciled: a payday whose deposit landed counts once (as
// received), later paydays are "expected", a missed one is "not seen yet" and not
// counted; gifts are extra income; refunds and own-account moves aren't income;
// and saying what a deposit is changes how it's counted.
//   node e2e/income.mjs   (against the dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';

const B = process.env.APP_URL ?? 'http://localhost:3000';
let token = null;
async function api(path, { method, body } = {}) {
  const res = await fetch(`${B}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const step = (s) => console.log(`\n▸ ${s}`);
const ok = (s) => console.log(`  ✓ ${s}`);
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const dom = Number(today.slice(8));
const at = (d) => `${today.slice(0, 7)}-${String(d).padStart(2, '0')}`;
const lastDay = new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 0)).getUTCDate();
if (dom < 4 || dom > lastDay - 2) { console.log(`Skipped: needs a day between the 4th and ${lastDay - 2} (today is ${today}).`); process.exit(0); }

step('Pay on the ' + (dom - 2) + ' (arrived), on the last day (to come), and a side gig on the ' + (dom - 1) + ' (never arrived)');
const s = await api('/api/mobile/auth/sign-up', { body: { firstName: 'Ines', email: `income-${Date.now()}@example.com`, password: 'a-long-password-1', timezone: 'America/Toronto' } });
assert.equal(s.status, 201, JSON.stringify(s));
token = s.token;
await api('/api/onboarding', { body: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '500' }, { name: 'Savings', type: 'savings', balance: '2000' }] } });
await api('/api/onboarding/apply', { method: 'POST' });
const pay = await api('/api/schedules', { body: { name: 'Pay', amount: '2000', cadence: 'monthly', startDate: at(dom - 2), direction: 'inflow', dayOfMonth: dom - 2 } });
assert.ok(pay.status < 300, JSON.stringify(pay));
await api('/api/schedules', { body: { name: 'Pay (last day)', amount: '2000', cadence: 'monthly', startDate: at(lastDay), direction: 'inflow', dayOfMonth: 31 } });
await api('/api/schedules', { body: { name: 'Side gig', amount: '300', cadence: 'monthly', startDate: at(dom - 1), direction: 'inflow', dayOfMonth: dom - 1 } });
const accts = (await api('/api/mobile/balance')).accounts;
const chq = accts.find((a) => a.name === 'Chequing');
const add = async (date, amount, type, description, accountId = chq.id) => {
  const r = await api('/api/transactions', { body: { accountId, postedDate: date, amount: String(amount), type, description } });
  assert.ok(r.status < 300, JSON.stringify(r));
  return r.transaction?.id ?? r.id;
};
await add(at(dom - 2), 2012.5, 'income', 'ACME PAYROLL');
const gift = await add(at(dom - 3), 250, 'income', 'E-TRANSFER FROM MOM');
await add(at(dom - 1), 40, 'refund', 'AMAZON REFUND');
// (A move in from savings arrives from the bank; here it's made by marking a deposit, below.)

let m = (await api('/api/mobile/summary')).incomeMonth;
assert.ok(m, 'incomeMonth returned');
assert.equal(m.receivedPayMinor, 201250, JSON.stringify(m.receivedPay));
assert.equal(m.receivedPay[0].forDate, at(dom - 2));
ok('the payroll deposit is pay, matched to its payday, at the real amount ($2,012.50)');
assert.ok(!m.upcoming.some((u) => u.name === 'Pay' && u.date === at(dom - 2)), 'not also expected');
assert.ok(m.upcoming.some((u) => u.date === at(lastDay) && u.amountMinor === 200000));
ok('that payday is no longer “expected”; the last-day pay is still to come');
assert.ok(m.notSeen.some((n) => n.name === 'Side gig'));
assert.ok(!m.upcoming.some((u) => u.name === 'Side gig'));
ok('the side gig that never arrived is “not seen yet”, and not counted');
assert.equal(m.extraMinor, 25000);
assert.equal(m.refundsMinor, 4000);
ok('the e-Transfer from Mom is extra income; the refund is kept apart, not income');
assert.equal(m.projectedMinor, 201250 + 25000 + 200000);
ok(`this month, all in: $${m.projectedMinor / 100} (arrived + still to come, nothing twice)`);

step('Saying what a deposit is changes how it counts');
const d = await api(`/api/mobile/transactions/${gift}`);
assert.equal(d.status, 200, JSON.stringify(d));
const salary = d.categories.find((c) => c.slug === 'salary');
assert.ok(salary, 'salary category offered for money in');
await api(`/api/transactions/${gift}`, { method: 'PATCH', body: { type: 'income', categoryId: salary.id } });
m = (await api('/api/mobile/summary')).incomeMonth;
assert.equal(m.extraMinor, 0);
assert.equal(m.receivedPayMinor, 201250 + 25000);
ok('marked as Pay: it moves from extra income to pay');
const before = (await api('/api/mobile/balance')).accounts.find((a) => a.name === 'Chequing').balanceMinor;
await api(`/api/transactions/${gift}`, { method: 'PATCH', body: { type: 'transfer' } });
const after = (await api('/api/mobile/balance')).accounts.find((a) => a.name === 'Chequing').balanceMinor;
assert.equal(after, before, `balance changed from ${before} to ${after}`);
m = (await api('/api/mobile/summary')).incomeMonth;
assert.equal(m.receivedPayMinor, 201250);
assert.equal(m.transfersInMinor, 25000);
assert.equal(m.extraMinor, 0);
ok('marked as a move from my own account: no longer income, and the balance doesn’t move (it used to flip into money going out)');

console.log('\nMoney in: all checks passed.');
