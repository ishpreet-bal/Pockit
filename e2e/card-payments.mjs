// Paying a credit card from chequing, end to end through the API the app and the
// website use. The worked example: chequing $3,000, card owes $1,200, pay $1,200.
// - Recorded by hand with both sides: chequing $1,800, card $0, one transfer, no
//   spending, and what's available to spend doesn't move.
// - Only the chequing side so far (as when the card's bank hasn't posted it): the
//   card still shows the bank's $1,200, with $1,200 on its way, and available to
//   spend doesn't take the $1,200 off twice. Matching it by hand records the card side.
// - Two cards and no clue which: it asks; "not a card payment" is respected.
//   node e2e/card-payments.mjs   (dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL ?? 'postgres://appuser@127.0.0.1:5434/hosted';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const ok = (m) => console.log(`  ✓ ${m}`);
const step = (m) => console.log(`\n▸ ${m}`);

async function person(name) {
  const r = await fetch(`${B}/api/mobile/auth/sign-up`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firstName: name, email: `card-${name.toLowerCase()}-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' }) });
  const { token } = await r.json();
  const api = async (path, { method, body } = {}) => {
    const res = await fetch(`${B}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  await api('/api/onboarding/apply', { method: 'POST' });
  const account = async (name, type, balance) => (await api('/api/mobile/accounts', { body: { name, type, balance } })).id;
  return { api, account };
}
/** Balances typed in today count from tomorrow; for the test they started ten days ago. */
const backdate = (ids) => execSync(`psql "${DB}" -qc "update pockit.accounts set opening_balance_date = current_date - 10 where id in (${ids.map((i) => `'${i}'`).join(',')})"`);
const summary = async (api) => api('/api/mobile/summary');

step('Recorded by hand, both sides: $3,000 → $1,800 in chequing, $1,200 → $0 on the card');
{
  const { api, account } = await person('Ava');
  const chq = await account('Chequing', 'chequing', 3000);
  const visa = await account('Visa', 'credit_card', 1200);
  backdate([chq, visa]);
  const before = await summary(api);
  const pay = await api('/api/transactions', { body: { accountId: chq, toAccountId: visa, type: 'debt_payment', amount: '1200', postedDate: today, description: 'Visa payment' } });
  assert.equal(pay.status, 200, JSON.stringify(pay));
  const s = await summary(api);
  const part = (id) => s.home.parts.find((p) => p.id === id);
  assert.equal(part(chq).minor, 180000);
  assert.equal(part(visa).minor, 0);
  ok('chequing $1,800, card $0');
  const card = s.cardDetail.find((c) => c.id === visa);
  assert.equal(card.owedMinor, 0);
  assert.equal(s.cardPayments.length, 0);
  ok('nothing left on its way: both sides are in');
  assert.equal(s.month.spentMinor, before.month.spentMinor);
  assert.equal(s.home.safeToSpendMinor, before.home.safeToSpendMinor);
  ok(`not spending, and available to spend doesn’t move (${before.home.safeToSpendMinor / 100} before and after)`);
  const list = await api('/api/mobile/transactions?excluded=1');
  const legs = list.transactions.filter((t) => t.move && Math.abs(t.amountMinor) === 120000);
  assert.equal(legs.length, 2);
  ok('two linked sides of one transfer: −$1,200 from chequing, +$1,200 to the card');
}

step('Only the chequing side so far: the card shows the bank’s $1,200, with $1,200 on its way');
{
  const { api, account } = await person('Ben');
  const chq = await account('Chequing', 'chequing', 3000);
  const visa = await account('CIBC Visa', 'credit_card', 1200);
  backdate([chq, visa]);
  const before = await summary(api);
  const pay = await api('/api/transactions', { body: { accountId: chq, type: 'debt_payment', amount: '1200', postedDate: today, description: 'PAYMENT CIBC VISA' } });
  assert.equal(pay.status, 200);
  let s = await summary(api);
  let card = s.cardDetail.find((c) => c.id === visa);
  assert.equal(card.owedMinor, 120000);
  assert.equal(card.onItsWayMinor, 120000);
  assert.equal(card.owedAfterPaymentsMinor, 0);
  ok('the card isn’t marked paid early: owed $1,200, $1,200 on its way, $0 once it arrives');
  assert.deepEqual(s.cardPayments.map((p) => [p.state, p.card, p.amountMinor]), [['on-its-way', 'CIBC Visa', 120000]]);
  ok('listed as a payment on its way to the CIBC Visa');
  assert.equal(s.home.safeToSpendMinor, before.home.safeToSpendMinor);
  ok('available to spend doesn’t take the $1,200 off twice');

  // The person matches it (a card added by hand has no bank to send its side).
  const m = await api(`/api/transactions/${pay.id}`, { method: 'PATCH', body: { paysAccountId: visa } });
  assert.equal(m.status, 200, JSON.stringify(m));
  s = await summary(api);
  card = s.cardDetail.find((c) => c.id === visa);
  assert.equal(card.owedMinor, 0);
  assert.equal(card.onItsWayMinor, 0);
  assert.equal(s.cardPayments.length, 0);
  assert.equal(s.home.safeToSpendMinor, before.home.safeToSpendMinor);
  ok('matched by hand: the card side is recorded, card $0, nothing on its way, available unchanged');
}

step('Two cards and no clue which: it asks, and “not a card payment” is respected');
{
  const { api, account } = await person('Cal');
  const chq = await account('Chequing', 'chequing', 3000);
  const a = await account('Visa', 'credit_card', 500);
  const b = await account('Mastercard', 'credit_card', 300);
  backdate([chq, a, b]);
  const pay = await api('/api/transactions', { body: { accountId: chq, type: 'debt_payment', amount: '200', postedDate: today, description: 'Credit card payment' } });
  let s = await summary(api);
  assert.deepEqual(s.cardPayments.map((p) => [p.state, p.card]), [['needs-match', null]]);
  assert.equal(s.cardDetail.find((c) => c.id === a).onItsWayMinor, 0);
  assert.equal(s.cardDetail.find((c) => c.id === b).onItsWayMinor, 0);
  ok('needs a match, and neither card is changed by a guess');
  await api(`/api/transactions/${pay.id}`, { method: 'PATCH', body: { notCardPayment: true } });
  s = await summary(api);
  assert.equal(s.cardPayments.length, 0);
  ok('“not a card payment”: it stops asking');
  const wrong = await api(`/api/transactions/${pay.id}`, { method: 'PATCH', body: { paysAccountId: chq } });
  assert.equal(wrong.status, 404);
  ok('a chequing account can’t be picked as the card it paid');
}

console.log('\nCard payments: all checks passed.');
