/**
 * Goals that start in a later month. Run: node e2e/goal-start.mjs
 *  - a goal set to start next month takes nothing from this month's plan or from
 *    what's available to spend, and appears in next month's plan;
 *  - "start now" brings it into this month; moving it out again takes it back out;
 *  - a start this month or earlier is just "now"; Pock can propose one starting later.
 */
import assert from 'node:assert/strict';

const base = process.env.BASE ?? process.env.APP_URL ?? 'http://localhost:3000';
let n = 0;
const check = (label, value) => { assert.ok(value, label); console.log(`  ✓ ${label}`); n++; };
let token = '';
const api = async (path, { method, body } = {}) => {
  const res = await fetch(`${base}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const monthAfter = (k) => { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 10); };
const next = monthAfter(1);

token = (await api('/api/mobile/auth/sign-up', { body: { firstName: 'Start', email: `start-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' } })).token;
assert.ok(token, 'signed up');
await api('/api/onboarding', { body: { accounts: [{ name: 'Chequing', type: 'chequing', balance: '3000' }] } });
await api('/api/onboarding/apply', { method: 'POST' });

await api('/api/mobile/goals', { body: { name: 'Emergency fund', target: 5000, monthly: 300 } });
let s = await api('/api/mobile/summary');
const before = { savings: s.plan.savingsMinor, available: s.allowance.availableMinor, nextSavings: s.nextMonth.lines.find((l) => l.key === 'savings').minor };
check('one goal saving now: $300 this month', before.savings === 30_000);

const made = await api('/api/mobile/goals', { body: { name: 'Trip', target: 2400, monthly: 200, startsOn: `${next.slice(0, 7)}-15` } });
check('a goal can be created to start next month', made.status === 201);
s = await api('/api/mobile/summary');
const trip = s.goals.find((g) => g.name === 'Trip');
check('it is stored as the 1st of that month', trip.startsOn === next);
check('this month’s savings don’t include it', s.plan.savingsMinor === before.savings);
check('what’s available to spend isn’t reduced by it', s.allowance.availableMinor === before.available);
check('next month’s plan includes its $200', s.nextMonth.lines.find((l) => l.key === 'savings').minor === before.nextSavings + 20_000);
check('its finish date counts from when it starts (12 months of $200 → 12 months after the month before it starts)', trip.projected === monthAfter(12).slice(0, 7));

await api(`/api/mobile/goals/${made.id}`, { method: 'PATCH', body: { startsOn: null } });
s = await api('/api/mobile/summary');
check('“start now” brings it into this month', s.plan.savingsMinor === before.savings + 20_000 && s.allowance.availableMinor === before.available - 20_000);
check('and it no longer shows a start month', s.goals.find((g) => g.name === 'Trip').startsOn === null);

await api(`/api/mobile/goals/${made.id}`, { method: 'PATCH', body: { startsOn: monthAfter(2) } });
s = await api('/api/mobile/summary');
check('moving the start two months out takes it out of this month again', s.plan.savingsMinor === before.savings && s.goals.find((g) => g.name === 'Trip').startsOn === monthAfter(2));
check('…and out of next month too', s.nextMonth.lines.find((l) => l.key === 'savings').minor === before.nextSavings);

const now = await api('/api/mobile/goals', { body: { name: 'Phone', target: 600, monthly: 100, startsOn: today } });
s = await api('/api/mobile/summary');
check('a start date in this month is simply “now”', now.status === 201 && s.goals.find((g) => g.name === 'Phone').startsOn === null && s.plan.savingsMinor === before.savings + 10_000);

const dated = await api('/api/mobile/goals', { body: { name: 'Car', target: 1200, monthly: 100, startsOn: next, targetDate: monthAfter(13) } });
s = await api('/api/mobile/summary');
check('“needed a month” counts from the start month, not from today ($1,200 over 12 months = $100)', dated.status === 201 && s.goals.find((g) => g.name === 'Car').neededMinor === 10_000);

console.log(`\nGoals that start later: ${n} checks passed.`);
