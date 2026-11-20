// End to end: what happens to history when banks and cards change. Runs against a
// started server and the local Plaid stand-in (e2e/fake-plaid.mjs), like bank.mjs:
//
//   node e2e/fake-plaid.mjs &
//   PLAID_API_BASE=http://127.0.0.1:4010 PLAID_CLIENT_ID=test PLAID_SECRET=test npm start
//   node e2e/bank-history.mjs
//
// The rule every step checks: nothing is ever lost, counted twice, or miscounted.
import assert from 'node:assert/strict';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const PLAID = process.env.FAKE_PLAID ?? 'http://127.0.0.1:4010';
let token = null;
let checks = 0;

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${APP}${path}`, {
    method: body && method === 'GET' ? 'POST' : method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ...json };
}
const fake = (path, body) => fetch(`${PLAID}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) }).then((r) => r.json());
const step = (s) => console.log(`\n▸ ${s}`);
const ok = (s) => { checks++; console.log(`  ✓ ${s}`); };
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const since = new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10);

async function signUp(label) {
  token = null;
  const r = await api('/api/mobile/auth/sign-up', { body: { firstName: label, email: `${label.toLowerCase()}-${Date.now()}@example.com`, password: 'a-long-password-1', timezone: 'America/Toronto' } });
  assert.equal(r.status, 201, JSON.stringify(r));
  token = r.token;
}
async function connect(mode = 'same') {
  await fake('/fake/next-item', { mode });
  const link = await api('/api/mobile/bank/link', { method: 'POST' });
  assert.equal(link.status, 200, JSON.stringify(link));
  assert.equal((await fetch(link.url, { method: 'POST' })).status, 200);
  const done = await api('/api/mobile/bank/complete', { body: { linkToken: link.linkToken, ticket: link.ticket } });
  assert.equal(done.status, 200, JSON.stringify(done));
  return done;
}
/** Everything the person sees over the last four months, and what it adds up to. */
async function ledger() {
  const r = await api(`/api/mobile/transactions?from=${since}&to=${today}`);
  const s = await api('/api/mobile/summary');
  return { count: r.transactions.length, out: r.totals.outMinor, in: r.totals.inMinor, spent: s.spending.spentMinor, rows: r.transactions };
}
const banks = () => api('/api/mobile/bank');
const balance = () => api('/api/mobile/balance');

await fake('/fake/reset');

/* ------------------------------------------------------------------ */
step('One person, one bank: the starting point');
await signUp('History');
let done = await connect();
assert.deepEqual([done.synced.accounts, done.synced.added], [3, 27]);
const base = await ledger();
ok(`${base.count} transactions, $${(base.out / 100).toFixed(2)} out, $${(base.spent / 100).toFixed(2)} spent this month`);

/* ------------------------------------------------------------------ */
step('“Not recurring”, tapped twice while the first is still saving, is one answer');
await Promise.all([1, 2, 3].map(() => api('/api/mobile/recurring', { body: { action: 'not-recurring', name: 'LinkedIn' } })));
let rec = await api('/api/mobile/recurring');
assert.equal(rec.notRecurring.filter((x) => x.name === 'LinkedIn').length, 1, JSON.stringify(rec.notRecurring));
ok('LinkedIn is listed once');
await Promise.all([1, 2].map(() => api('/api/mobile/recurring', { body: { action: 'restore', name: 'LinkedIn' } })));
rec = await api('/api/mobile/recurring');
assert.equal(rec.notRecurring.filter((x) => x.name === 'LinkedIn').length, 0);
ok('Undo, tapped twice, undoes it once and stays undone');
const sched = { name: 'Gym', amount: '49.99', cadence: 'monthly', startDate: today, direction: 'outflow' };
await Promise.all([1, 2].map(() => api('/api/schedules', { body: sched })));
rec = await api('/api/mobile/recurring');
assert.equal(rec.yours.filter((y) => y.name === 'Gym').length, 1, JSON.stringify(rec.yours.map((y) => y.name)));
ok('“Confirm” tapped twice makes one schedule');

/* ------------------------------------------------------------------ */
step('A category opens the purchases its figure adds up (Food = Groceries + Coffee + …)');
const budget = await api('/api/mobile/budget');
for (const cat of budget.categories.filter((c) => c.spentMinor !== 0)) {
  const list = await api(`/api/mobile/transactions?from=${budget.period.start}&to=${today}&category=${cat.id}`);
  assert.ok(list.transactions.length > 0, `${cat.name} shows $${cat.spentMinor / 100} but lists nothing`);
  assert.equal(list.totals.categoryMinor, cat.spentMinor, `${cat.name}: list adds to ${list.totals.categoryMinor}, figure is ${cat.spentMinor}`);
  ok(`${cat.name}: ${list.transactions.length} purchase${list.transactions.length === 1 ? '' : 's'} = $${(cat.spentMinor / 100).toFixed(2)}, to the cent`);
}

/* ------------------------------------------------------------------ */
step('Disconnect the bank and keep its history');
let b = await banks();
const first = b.connections[0];
const hist = await api(`/api/mobile/bank/${first.id}/history`);
assert.ok(hist.transactions.length >= base.count, 'the choice screen lists every transaction (own transfers too)');
ok(`the choice screen sees ${hist.accounts.length} accounts and ${hist.transactions.length} transactions`);
let r = await api(`/api/mobile/bank/${first.id}/disconnect`, { body: { mode: 'keep' } });
assert.equal(r.status, 200, JSON.stringify(r));
assert.equal(r.removed, 0);
assert.equal((await banks()).connections.length, 0);
let bal = await balance();
assert.ok(!bal.accounts.some((a) => a.name.startsWith('First Platypus')), 'a disconnected bank still counts as money you have');
assert.equal(bal.past.length, 3);
ok('the bank is gone; its accounts are “past”: history kept, balances no longer counted');
let now = await ledger();
assert.deepEqual([now.count, now.out, now.spent], [base.count, base.out, base.spent]);
ok('every transaction and every total is exactly as before');

/* ------------------------------------------------------------------ */
step('Connect the same bank again (Plaid gives every account and purchase new ids)');
done = await connect('reconnect');
assert.equal(done.synced.added, 0, `reconnecting added ${done.synced.added} transactions that were already here`);
assert.equal(done.synced.held, 27);
ok(`nothing added twice: all ${done.synced.held} held as already recorded`);
now = await ledger();
assert.deepEqual([now.count, now.out, now.spent], [base.count, base.out, base.spent]);
ok('while Pockit asks, totals are unchanged');
b = await banks();
assert.equal(b.reviews.length, 3, JSON.stringify(b.reviews));
assert.ok(b.reviews.every((x) => x.kind === 'reconnect'), JSON.stringify(b.reviews.map((x) => x.kind)));
ok(`asked about ${b.reviews.length} accounts: “${b.reviews[0].reasons[0]}”, “${b.reviews[0].reasons[1]}”…`);
const detail = await api(`/api/mobile/bank/matches/${b.reviews.find((x) => x.newAccount.type === 'credit_card').id}`);
assert.ok(detail.pairs.length > 10 && detail.pairs.every((p) => p.existing.amountMinor === p.incoming.amountMinor));
ok(`the card’s ${detail.pairs.length} pairs are shown side by side for review`);

step('Merge each one: one account, one history');
for (const q of b.reviews) {
  const [a1, a2] = await Promise.all([1, 2].map(() => api(`/api/mobile/bank/matches/${q.id}`, { body: { decision: 'merge' } })));
  assert.ok(a1.ok && a2.ok);
  assert.ok(a1.alreadyDecided || a2.alreadyDecided, 'a double tap decided twice');
}
ok('a double tap on the answer decides once');
now = await ledger();
assert.deepEqual([now.count, now.out, now.spent], [base.count, base.out, base.spent]);
bal = await balance();
assert.equal(bal.past.length, 0);
assert.equal(bal.accounts.filter((a) => a.name.startsWith('First Platypus')).length, 3);
assert.equal(bal.accounts.find((a) => a.name === 'First Platypus Bank Visa').balanceMinor, 64255);
ok('three accounts, the bank’s balances, the same transactions and totals');
assert.equal((await banks()).reviews.length, 0);
ok('no questions left');

/* ------------------------------------------------------------------ */
step('The Visa is lost and replaced: a new card number, the recent history sent again');
await fake('/fake/replace-card');
const synced = await api('/api/mobile/bank/sync', { method: 'POST' });
assert.ok(synced.synced.every((x) => x.ok), JSON.stringify(synced));
b = await banks();
const repl = b.reviews.find((x) => x.kind === 'replacement');
assert.ok(repl, JSON.stringify(b.reviews));
assert.ok(repl.reasons.some((x) => /Different card number/.test(x)));
ok(`asked: “${repl.reasons.join('”, “')}”`);
now = await ledger();
assert.equal(now.count, base.count + 1, 'only the new Costco purchase should be counted while asking');
ok('only the genuinely new purchase counts while Pockit asks');
r = await api(`/api/mobile/bank/matches/${repl.id}`, { body: { decision: 'replace' } });
assert.equal(r.status, 200, JSON.stringify(r));
bal = await balance();
assert.ok(bal.past.some((a) => /Replaced by/.test(a.why)), JSON.stringify(bal.past));
assert.ok(bal.accounts.some((a) => a.name.endsWith('Visa') && a.balanceMinor === 21940));
ok(`the old card is past (“${bal.past[0].why}”); the new one counts, with its own balance`);
now = await ledger();
assert.equal(now.count, base.count + 1);
assert.equal(now.out, base.out + 5420);
ok('history kept once, the new purchase added once');

step('After the swap, the bank posts to the old card: a late refund, and a copy of a new-card purchase');
const beforeLate = await ledger();
await fake('/fake/late-on-old-card');
await api('/api/mobile/bank/sync', { method: 'POST' });
now = await ledger();
assert.equal(now.count, beforeLate.count + 1, 'the refund is added, the copy is not');
assert.equal(now.in, beforeLate.in + 2499);
assert.equal(now.out, beforeLate.out);
ok('the late refund is kept (on the old card’s history), never dropped');
b = await banks();
assert.ok(b.toCheck >= 1, JSON.stringify(b));
const check = await api('/api/mobile/bank/pairs');
assert.ok(check.pairs.some((p) => p.incoming.bankText.startsWith('COSTCO')));
ok('the Costco copy is held for you to check, not counted twice');
r = await api('/api/mobile/bank/pairs', { body: { decisions: check.pairs.map((p) => ({ id: p.id, status: 'duplicate' })) } });
assert.equal(r.status, 200, JSON.stringify(r));
assert.equal((await banks()).toCheck, 0);
assert.equal((await ledger()).count, beforeLate.count + 1);
ok('answered “same purchase”: nothing left to check, still counted once');

/* ------------------------------------------------------------------ */
step('A genuinely new card at the same bank is just added');
await fake('/fake/add-card');
await api('/api/mobile/bank/sync', { method: 'POST' });
assert.equal((await banks()).reviews.length, 0);
now = await ledger();
assert.equal(now.count, beforeLate.count + 1 + 2, 'the late refund, then both new-card purchases');
ok('no question, both of its purchases counted (one is a coffee identical to one on the Visa)');

/* ------------------------------------------------------------------ */
step('Disconnect and choose what to keep');
b = await banks();
const h2 = await api(`/api/mobile/bank/${b.connections[0].id}/history`);
const keep = h2.transactions.filter((x) => /Tim Hortons|Loblaws/.test(x.name)).map((x) => x.id);
const before = await ledger();
r = await api(`/api/mobile/bank/${b.connections[0].id}/disconnect`, { body: { mode: 'select', keepIds: keep } });
assert.equal(r.status, 200, JSON.stringify(r));
assert.equal(r.kept, keep.length);
now = await ledger();
const keptOut = before.rows.filter((x) => keep.includes(x.id) && x.amountMinor < 0).reduce((s, x) => s - x.amountMinor, 0);
assert.equal(now.out, keptOut, 'the totals are the kept transactions, no more, no less');
ok(`kept ${r.kept}, removed ${r.removed}: totals now add up to only what was kept ($${(keptOut / 100).toFixed(2)})`);
bal = await balance();
assert.ok(bal.past.every((a) => a.count > 0));
ok(`accounts left with nothing are hidden; ${bal.past.length} past account${bal.past.length === 1 ? '' : 's'} keep what was kept`);

step('Changed your mind: restore what was removed (tapped twice)');
const removedNow = (await api('/api/mobile/bank/removed')).removed;
assert.equal(removedNow.length, 1);
assert.equal(removedNow[0].count, r.removed);
const [r1, r2] = await Promise.all([1, 2].map(() => api('/api/mobile/bank/removed', { body: { connectionId: removedNow[0].connectionId } })));
assert.equal(r1.restored + r2.restored, removedNow[0].count, JSON.stringify([r1, r2]));
now = await ledger();
assert.deepEqual([now.count, now.out, now.in], [before.count, before.out, before.in]);
assert.equal((await api('/api/mobile/bank/removed')).removed.length, 0);
ok(`all ${removedNow[0].count} back, once; totals exactly as before removing`);

step('Disconnect and remove everything');
await signUp('Remove');
await connect();
b = await banks();
r = await api(`/api/mobile/bank/${b.connections[0].id}/disconnect`, { body: { mode: 'remove' } });
assert.equal(r.kept, 0);
now = await ledger();
assert.deepEqual([now.count, now.out, now.spent], [0, 0, 0]);
assert.equal((await balance()).past.length, 0);
ok('no transactions, no totals, no leftover accounts');

console.log(`\n${checks} checks passed.`);
