// Recurring payments end to end, through the API the app and the website use.
// The reported case: a Claude membership on a CIBC card, worded differently from one
// month to the next and billed in US dollars, wasn't found. Then managing it:
// confirm (no duplicate), change the date, pause, "it ended", "not recurring", undo.
//   node e2e/recurring.mjs   (dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL ?? 'postgres://appuser@127.0.0.1:5434/hosted';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const ok = (m) => console.log(`  ✓ ${m}`);
const step = (m) => console.log(`\n▸ ${m}`);
/** The same day of the month, n months back (clamped to the 28th so every month has it). */
const monthsAgo = (n, day) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - n); d.setUTCDate(day); return d.toISOString().slice(0, 10); };
const daysAgo = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };

async function person(name) {
  const r = await fetch(`${B}/api/mobile/auth/sign-up`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firstName: name, email: `rec-${name.toLowerCase()}-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' }) });
  const { token } = await r.json();
  const api = async (path, { method, body } = {}) => {
    const res = await fetch(`${B}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  await api('/api/onboarding/apply', { method: 'POST' });
  const account = async (n, type, balance) => (await api('/api/mobile/accounts', { body: { name: n, type, balance } })).id;
  const spend = async (accountId, postedDate, amount, description) => {
    const t = await api('/api/transactions', { body: { accountId, type: 'expense', amount, postedDate, description } });
    assert.equal(t.status, 200, JSON.stringify(t));
    return t.id;
  };
  return { api, account, spend };
}
const backdate = (ids) => execSync(`psql "${DB}" -qc "update pockit.accounts set opening_balance_date = current_date - 400 where id in (${ids.map((i) => `'${i}'`).join(',')})"`);

const { api, account, spend } = await person('Riya');
const chq = await account('CIBC Chequing', 'chequing', 4000);
const visa = await account('CIBC Dividend Visa', 'credit_card', 0);
backdate([chq, visa]);
const day = Math.min(28, Number(today.slice(8, 10)) - 3 > 0 ? Number(today.slice(8, 10)) - 3 : 1);

step('Claude on the CIBC Visa: three months, three wordings, US-dollar amounts');
await spend(visa, monthsAgo(2, day), '27.71', 'CLAUDE.AI SUBSCRIPTION ANTHROPIC.COM CA');
await spend(visa, monthsAgo(1, day), '28.03', 'ANTHROPIC* CLAUDE SAN FRANCISCO');
await spend(visa, monthsAgo(0, day), '28.46', 'CLAUDE.AI SUBSCRIPTION');
// Spotify moved from the card to chequing; a phone bill; Netflix charged just once.
for (const n of [3, 2]) await spend(visa, monthsAgo(n, 5), '11.99', 'Spotify P1A2B3');
for (const n of [1, 0]) await spend(chq, monthsAgo(n, 5), '11.99', 'PAYPAL *SPOTIFY');
await spend(chq, daysAgo(6), '18.99', 'NETFLIX.COM 866-579-7172 CA');
// Everyday spending that must never become a bill.
for (const n of [20, 14, 9, 5, 2]) await spend(visa, daysAgo(n), String(9 + n / 10), 'TIM HORTONS #1234');

let d = await api('/api/mobile/recurring');
const claude = d.found.find((f) => f.name === 'Claude');
assert.ok(claude, `Claude not found: ${JSON.stringify(d.found.map((f) => f.name))}`);
assert.equal(claude.status, 'detected');
assert.equal(claude.cadence, 'monthly');
assert.equal(claude.times, 3);
assert.deepEqual([claude.minMinor, claude.maxMinor], [2771, 2846]);
assert.equal(claude.account, 'CIBC Dividend Visa');
assert.equal(claude.next, monthsAgo(-1, day));
ok(`Claude found: monthly, $27.71–$28.46, next ${claude.next}, on the CIBC Dividend Visa`);
const spotify = d.found.filter((f) => f.name === 'Spotify');
assert.equal(spotify.length, 1);
assert.equal(spotify[0].times, 4);
assert.deepEqual(spotify[0].accounts, ['CIBC Dividend Visa', 'CIBC Chequing']);
ok('Spotify is one subscription across the card and chequing (via PayPal), not two');
assert.deepEqual(d.hints.map((h) => [h.name, h.amountMinor]), [['Netflix', 1899]]);
ok('Netflix, charged once, is asked about, not counted');
assert.ok(!d.found.some((f) => /tim hortons/i.test(f.name)));
ok('Tim Hortons stays a habit, not a bill');
const before = d.overview;
assert.equal(before.subscriptionsMonthlyMinor, claude.monthlyMinor + spotify[0].monthlyMinor);
ok(`totals: ${before.subscriptionsMonthlyMinor / 100} a month in subscriptions, ${before.subscriptionsAnnualMinor / 100} a year`);

const s = await api('/api/mobile/summary');
assert.ok(s.home.upcoming.some((u) => u.name === 'Claude' && u.date === claude.next), `Claude is in what’s coming up: ${JSON.stringify(s.home.upcoming)}`);
ok('Claude is in what’s coming up on Home');

step('Confirm Claude: it becomes yours, and isn’t listed (or counted) twice');
const c = await api('/api/schedules', { body: { name: claude.name, amount: String(claude.amountMinor / 100), cadence: 'monthly', startDate: claude.next, dayOfMonth: Number(claude.next.slice(8)), accountId: claude.accountId, categoryId: claude.categoryId } });
assert.equal(c.status, 200, JSON.stringify(c));
d = await api('/api/mobile/recurring');
assert.ok(d.yours.some((y) => y.name === 'Claude' && y.account === 'CIBC Dividend Visa'));
assert.ok(!d.found.some((f) => f.name === 'Claude'));
assert.equal(d.overview.subscriptionsMonthlyMinor, before.subscriptionsMonthlyMinor - claude.monthlyMinor + d.yours.find((y) => y.name === 'Claude').monthlyMinor);
ok('confirmed once, on the same card');

step('Change its date and how often; pause it');
const mine = d.yours.find((y) => y.name === 'Claude');
const later = monthsAgo(-1, Math.min(28, day + 2));
let p = await api(`/api/schedules/${mine.id}`, { method: 'PATCH', body: { nextDate: later } });
assert.equal(p.status, 200);
d = await api('/api/mobile/recurring');
assert.equal(d.yours.find((y) => y.name === 'Claude').next, later);
ok(`next date moved to ${later}`);
p = await api(`/api/schedules/${mine.id}`, { method: 'PATCH', body: { cadence: 'annual', amount: '300' } });
d = await api('/api/mobile/recurring');
assert.equal(d.yours.find((y) => y.name === 'Claude').monthlyMinor, 2500);
ok('corrected to $300 a year ($25 a month)');
await api(`/api/schedules/${mine.id}`, { method: 'PATCH', body: { status: 'paused' } });
d = await api('/api/mobile/recurring');
const paused = d.yours.find((y) => y.name === 'Claude');
assert.equal(paused.paused, true);
assert.equal(paused.next, null);
assert.equal(d.overview.subscriptionsMonthlyMinor, spotify[0].monthlyMinor);
ok('paused: listed, not counted');
assert.equal((await api(`/api/schedules/${mine.id}`, { method: 'PATCH', body: { status: 'active' } })).status, 200);

step('Spotify ended; Netflix isn’t a subscription; undo');
await api('/api/mobile/recurring', { body: { action: 'ended', name: 'Spotify' } });
await api('/api/mobile/recurring', { body: { action: 'not-recurring', name: 'Netflix' } });
d = await api('/api/mobile/recurring');
assert.ok(!d.found.some((f) => f.name === 'Spotify'));
assert.equal(d.hints.length, 0);
assert.deepEqual(d.notRecurring.map((x) => [x.name, x.endedOn]).sort(), [['Netflix', null], ['Spotify', today]]);
ok('ended and dismissed: out of the list and the totals');
// It ended yesterday, and today there's a new charge.
execSync(`psql "${DB}" -qc "update pockit.recurring_series set end_date = current_date - 1 where name = 'Spotify' and status = 'cancelled' and workspace_id = (select workspace_id from pockit.accounts where id = '${chq}')"`);
await spend(chq, today, '11.99', 'PAYPAL *SPOTIFY');
d = await api('/api/mobile/recurring');
assert.ok(d.found.some((f) => f.name === 'Spotify'), 'charged again after it ended: back');
ok('Spotify charged again after it “ended”: it comes back');
await api('/api/mobile/recurring', { body: { action: 'restore', name: 'Netflix' } });
d = await api('/api/mobile/recurring');
assert.deepEqual(d.hints.map((h) => h.name), ['Netflix']);
ok('undo brings Netflix back');

step('Someone else can’t touch these');
const other = await person('Sam');
assert.equal((await other.api(`/api/schedules/${mine.id}`, { method: 'PATCH', body: { amount: '1' } })).status, 404);
assert.equal((await other.api('/api/mobile/recurring')).yours.length, 0);
ok('another account gets 404 and sees none of them');

console.log('\nRecurring: all checks passed.');
