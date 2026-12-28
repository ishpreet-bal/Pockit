// Money that must not go wrong: both sides of a transfer, a goal's total, the
// sign-in lockout, and ids that aren't ids.
//   node e2e/integrity.mjs   (against the dev server; APP_URL to point elsewhere)
const APP = process.env.APP_URL ?? 'http://localhost:3000';
let token = null;
let fails = 0;
const ok = (m, c, extra = '') => { console.log(`  ${c ? '✓' : '✗'} ${m}${c ? '' : ` (${extra})`}`); if (!c) fails++; };
const step = (s) => console.log(`\n▸ ${s}`);
async function api(path, { method, body, auth = true } = {}) {
  const res = await fetch(`${APP}${path}`, {
    method: method ?? (body ? 'POST' : 'GET'),
    headers: { 'content-type': 'application/json', ...(auth && token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
}
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const EMAIL = `integrity-${Date.now()}@example.com`, PASSWORD = 'a-long-password-1';
const made = await api('/api/mobile/auth/sign-up', { body: { firstName: 'Indy', email: EMAIL, password: PASSWORD, timezone: 'America/Toronto' } });
if (made.status !== 201) throw new Error(`sign-up: ${JSON.stringify(made)}`);
token = made.token;

// Two accounts of my own to move money between.
const first = await api('/api/mobile/accounts', { body: { name: 'Chequing', type: 'chequing', balance: 1000 } });
const second = await api('/api/mobile/accounts', { body: { name: 'Savings', type: 'savings', balance: 200 } });
if (first.status >= 300 || second.status >= 300) throw new Error(`accounts: ${JSON.stringify([first, second])}`);
const accounts = async () => Object.fromEntries((await api('/api/mobile/balance')).accounts.map((a) => [a.name, a]));
const listed = async () => (await api('/api/mobile/transactions?excluded=1')).transactions ?? [];
const start = await accounts();
const sides = async () => (await listed()).filter((t) => t.type === 'transfer');

step('A transfer between my own accounts has two sides');
const t = await api('/api/transactions', { body: { amount: '100.00', description: 'To savings', accountId: start.Chequing.id, toAccountId: start.Savings.id, postedDate: today, type: 'transfer' } });
ok('recorded', t.status === 200, JSON.stringify(t));
let both = await sides();
ok('both sides listed', both.length === 2, JSON.stringify(both));
const incoming = both.find((x) => x.amountMinor > 0), outgoing = both.find((x) => x.amountMinor < 0);

step('Saving the edit form on the side that came IN keeps it coming in');
await api(`/api/transactions/${incoming.id}`, { method: 'PATCH', body: { amount: '100.00', type: 'transfer', notes: 'rainy day' } });
both = await sides();
ok('still +$100', both.find((x) => x.id === incoming.id)?.amountMinor === 10000, JSON.stringify(both.map((x) => x.amountMinor)));

step('Correcting the amount on one side corrects the other');
await api(`/api/transactions/${outgoing.id}`, { method: 'PATCH', body: { amount: '150.00' } });
both = await sides();
ok('−$150 and +$150', both.find((x) => x.id === outgoing.id)?.amountMinor === -15000 && both.find((x) => x.id === incoming.id)?.amountMinor === 15000, JSON.stringify(both.map((x) => x.amountMinor)));

step('Deleting one side takes the other with it');
await api(`/api/transactions/${outgoing.id}`, { method: 'DELETE' });
both = await sides();
ok('neither is left', both.length === 0, JSON.stringify(both.map((x) => [x.name, x.amountMinor])));

step('A goal: taking out more than it holds, then undoing that');
const goal = await api('/api/mobile/goals', { body: { name: 'Trip', target: 1000, saved: 50 } });
const gid = goal.id ?? goal.goal?.id;
const took = await api(`/api/mobile/goals/${gid}`, { method: 'PATCH', body: { add: -100 } });
ok('it empties', took.currentMinor === 0, JSON.stringify(took));
const entries = (await api(`/api/mobile/goals/${gid}`)).contributions;
const out = entries.find((c) => c.amountMinor < 0);
ok('the entry says what really came out: $50', out?.amountMinor === -5000, JSON.stringify(entries));
await api(`/api/mobile/goals/${gid}/contributions/${out.id}`, { method: 'DELETE' });
const back = await api(`/api/mobile/goals/${gid}`, { method: 'PATCH', body: { name: 'Trip!' } });
ok('undone: back to $50, not $100', back.currentMinor === 5000, JSON.stringify(back));

step('An id that isn’t one is “not found”, not a crash');
for (const [m, p, b] of [
  ['PATCH', '/api/transactions/nope', { notes: 'x' }], ['DELETE', '/api/transactions/nope'], ['POST', '/api/transactions/nope'],
  ['PATCH', '/api/mobile/accounts/nope', { paymentDueDay: 3 }], ['DELETE', '/api/mobile/transactions/nope/share'],
  ['GET', '/api/pock?thread=nope'], ['DELETE', '/api/pock?thread=nope'],
]) { const r = await api(p, { method: m, body: b }); ok(`${m} ${p}`, r.status === 404, `HTTP ${r.status}`); }

step('A locked account never says whether a guessed password was right');
let wrong;
for (let i = 0; i < 8; i++) wrong = await api('/api/mobile/auth/sign-in', { auth: false, body: { email: EMAIL, password: `wrong-password-${i}` } });
const right = await api('/api/mobile/auth/sign-in', { auth: false, body: { email: EMAIL, password: PASSWORD } });
ok('locked', right.status === 401 && !right.token, JSON.stringify(right));
ok('the right and a wrong password get the same answer', right.error === wrong.error, `${wrong.error} / ${right.error}`);

console.log(fails ? `\n${fails} failed.` : '\nIntegrity: all checks passed.');
process.exit(fails ? 1 : 0);
