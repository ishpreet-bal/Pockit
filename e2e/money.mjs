/**
 * Which accounts are spending money, and all your money. Shaped like a real
 * account: EQ Bank savings holding the money, an empty chequing, two cards, and
 * investments added by hand. Run: node e2e/money.mjs
 * With MIGRATED=0 it only checks what must work before migration 0020 is applied.
 */
import assert from 'node:assert/strict';

const base = process.env.BASE ?? 'http://localhost:3000';
const migrated = process.env.MIGRATED !== '0';
let n = 0;
const check = (label, value) => { assert.ok(value, label); console.log(`  ✓ ${label}`); n++; };
let token = '';
const api = async (path, { method, body } = {}) => {
  const res = await fetch(`${base}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};

token = (await api('/api/mobile/auth/sign-up', { body: { firstName: 'Ish', email: `money-${Date.now()}@example.com`, password: 'correcthorse1' } })).token;
await api('/api/onboarding', { body: { accounts: [{ name: 'CIBC Chequing', type: 'chequing', balance: '0' }] } });
await api('/api/onboarding/apply', { method: 'POST' });
for (const [name, type, balance] of [['EQ Bank Savings Plus', 'savings', 4980], ['CIBC Visa', 'credit_card', 2000], ['Amex Cobalt', 'credit_card', 777], ['Wealthsimple TFSA', 'investment', 10000]]) {
  check(`${name} added`, (await api('/api/mobile/accounts', { body: { name, type, balance } })).status === 200);
}
// Balances count from tomorrow, so look a day ahead isn't needed: parts carry the opening balances.
const s1 = await api('/api/mobile/summary');
const parts = Object.fromEntries(s1.home.parts.map((p) => [p.name, p]));
check('EQ Bank counts as spending money (the chequing is empty)', parts['EQ Bank Savings Plus'].role === 'spending');
check('safe to spend is $4,980 − $2,777, not thousands short', s1.home.safeToSpendMinor === 498000 - 277700);
check('the explanation names EQ Bank', /EQ Bank Savings Plus/.test(s1.home.explanation));
check('investments are listed, set aside', parts['Wealthsimple TFSA'].role === 'set-aside' && parts['Wealthsimple TFSA'].minor === 1000000);

if (migrated) {
  const eq = parts['EQ Bank Savings Plus'];
  check('turning EQ Bank off saves', (await api(`/api/mobile/accounts/${eq.id}`, { method: 'PATCH', body: { countsAsSpending: false } })).status === 200);
  const s2 = await api('/api/mobile/summary');
  check('…and safe to spend follows', s2.home.safeToSpendMinor === -277700);
  await api(`/api/mobile/accounts/${eq.id}`, { method: 'PATCH', body: { countsAsSpending: null } });
  check('back to the default', (await api('/api/mobile/summary')).home.safeToSpendMinor === 498000 - 277700);
} else {
  const eq = parts['EQ Bank Savings Plus'];
  const r = await api(`/api/mobile/accounts/${eq.id}`, { method: 'PATCH', body: { countsAsSpending: false } });
  check('before the update, changing it says to try again (nothing breaks)', r.status === 503);
}
console.log(`\n${n} money checks passed.`);
