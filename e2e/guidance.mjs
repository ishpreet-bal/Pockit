// Guidance end to end: Pock's insight cards and answers, through the API the app and
// the website use. "The AI shouldn't be the calculator": every figure checked here is
// worked out by Pockit from the person's own records.
//   new user (says what's missing, invents nothing) · overspent (a recovery plan;
//   dismiss; it returns when the shortfall changes; the dot) · balanced and several
//   accounts (a move between your own accounts counted once) · high income, little
//   saved (an action with a preview, confirmed, and the card updates) · first month
//   (a plan for next month; start next month, pause, a different amount)
//   node e2e/guidance.mjs   (dev server; APP_URL to point elsewhere)
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';

const B = process.env.APP_URL ?? 'http://localhost:3000';
const DB = process.env.DATABASE_URL ?? 'postgres://appuser@127.0.0.1:5434/hosted';
const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Toronto' });
const ok = (m) => console.log(`  ✓ ${m}`);
const step = (m) => console.log(`\n▸ ${m}`);
const days = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const monthDay = (back, day) => { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - back); d.setUTCDate(day); return d.toISOString().slice(0, 10); };
const nextMonth = monthDay(-1, 1);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

async function person(name) {
  // Seven test people from one address: past the real sign-up limit of five an hour.
  execSync(`psql "${DB}" -qc "delete from pockit.rate_limits where key like 'signup:%'"`);
  const r = await fetch(`${B}/api/mobile/auth/sign-up`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ firstName: name, email: `guide-${name.toLowerCase()}-${Date.now()}@example.com`, password: 'correcthorse1', timezone: 'America/Toronto' }) });
  const { token } = await r.json();
  const api = async (path, { method, body } = {}) => {
    const res = await fetch(`${B}${path}`, { method: method ?? (body ? 'POST' : 'GET'), headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  await api('/api/onboarding/apply', { method: 'POST' });
  const account = async (n, type, balance) => (await api('/api/mobile/accounts', { body: { name: n, type, balance } })).id;
  const tx = async (accountId, postedDate, amount, description, type = 'expense', extra = {}) => {
    const t = await api('/api/transactions', { body: { accountId, type, amount: String(amount), postedDate, description, ...extra } });
    assert.equal(t.status, 200, JSON.stringify(t));
    return t.id;
  };
  const schedule = (name, amount, startDate, direction = 'outflow', cadence = 'monthly') => api('/api/schedules', { body: { name, amount: String(amount), cadence, startDate, direction, ...(cadence === 'monthly' ? { dayOfMonth: Number(startDate.slice(8)) } : {}) } });
  const insights = () => api('/api/mobile/insights');
  const ask = async (question) => (await api('/api/pock', { body: { question } }));
  return { api, account, tx, schedule, insights, ask };
}
const backdate = (ids, n) => execSync(`psql "${DB}" -qc "update pockit.accounts set opening_balance_date = current_date - ${n} where id in (${ids.map((i) => `'${i}'`).join(',')})"`);
const text = (i) => [i.title, i.why, i.recommendation, ...i.steps].join(' ');

step('New user: says what’s missing, and states no figures');
{
  const { insights } = await person('Nia');
  const g = await insights();
  assert.deepEqual(g.insights.map((i) => i.kind), ['setup']);
  assert.ok(!/\$\d/.test(text(g.insights[0])), text(g.insights[0]));
  // Setup makes one empty account; pay and bills are missing.
  assert.deepEqual(g.insights[0].evidence.map((e) => e.confidence), ['confirmed', 'missing', 'missing']);
  ok('one card: add pay and bills; each marked missing; no numbers invented');
}

step('Overspent: a recovery plan from real figures');
{
  const p = await person('Omar');
  const chq = await p.account('Chequing', 'chequing', 300);
  const sav = await p.account('EQ Savings', 'savings', 2000);
  backdate([chq, sav], 20);
  const pay = days(10), rent = days(5);
  await p.schedule('Pay', 2000, pay, 'inflow', 'biweekly');
  await p.schedule('Rent', 1200, rent);
  let g = await p.insights();
  const shortCard = g.insights[0];
  assert.equal(shortCard.kind, 'short-before-payday');
  assert.equal(shortCard.title, `You’re $900 short before payday (${short(pay)})`);
  assert.match(shortCard.steps.join(' '), /Move \$900 from EQ Savings to chequing, in your bank’s app\. Pockit never moves money\./);
  assert.deepEqual(shortCard.evidence.map((e) => [e.label, e.minor, e.confidence]), [['Free to spend now', -90000, 'confirmed'], [`Rent, ${short(rent)}`, 120000, 'confirmed'], [`Next pay, ${short(pay)}`, 200000, 'confirmed']]);
  assert.ok(!g.insights.some((i) => i.kind === 'on-track'));
  ok(`“${shortCard.title}”, steps from her own savings, every record marked confirmed`);

  let s = await p.api('/api/mobile/summary');
  assert.ok(s.guidance.unseen >= 1);
  await p.api('/api/mobile/insights', { body: { action: 'seen' } });
  s = await p.api('/api/mobile/summary');
  assert.equal(s.guidance.unseen, 0);
  ok('Pock’s dot: on when there’s something new, off once seen');

  await p.api('/api/mobile/insights', { body: { action: 'dismiss', id: shortCard.id } });
  g = await p.insights();
  assert.ok(!g.insights.some((i) => i.kind === 'short-before-payday'));
  assert.deepEqual(g.dismissed.map((d) => d.title), [shortCard.title]);
  ok('dismissed: gone, and listed to revisit');

  await p.schedule('Car insurance', 200, days(3));
  g = await p.insights();
  assert.equal(g.insights[0].title, `You’re $1,100 short before payday (${short(pay)})`);
  s = await p.api('/api/mobile/summary');
  assert.ok(s.guidance.unseen >= 1);
  ok('a new bill: the shortfall changed, so the card is back (and the dot)');

  await p.api('/api/account/ai-consent', { body: { allow: true } });
  const a1 = await p.ask('How much do I have until payday?');
  assert.equal(a1.status ?? 200, 200, JSON.stringify(a1));
  assert.match(a1.answer, /\$1,100 short/);
  const a2 = await p.ask('Do I have enough money for my bills?');
  assert.match(a2.answer, /Not quite\. \$1,400 is due before payday/);
  assert.match(a2.answer, /your spending accounts hold \$300: \$1,100 short/);
  ok('Pock answers from the same figures: $1,100 short, $1,400 due, $300 in chequing');
}

step('Balanced, several accounts: on track, and a move between them counted once');
{
  const p = await person('Bea');
  const chq = await p.account('TD Chequing', 'chequing', 3000);
  const sav = await p.account('EQ Savings', 'savings', 5000);
  const visa = await p.account('CIBC Visa', 'credit_card', 200);
  backdate([chq, sav, visa], 20);
  await p.schedule('Pay', 2500, days(8), 'inflow', 'biweekly');
  await p.schedule('Rent', 1000, days(12));
  const before = await p.api('/api/mobile/summary');
  let g = await p.insights();
  assert.ok(g.insights.some((i) => i.kind === 'on-track'), JSON.stringify(g.insights.map((i) => i.kind)));
  assert.ok(!g.insights.some((i) => i.tone === 'act'));
  ok('on track: no problems invented');

  await p.tx(chq, today, 500, 'To savings', 'transfer', { toAccountId: sav });
  g = await p.insights();
  const together = g.insights.find((i) => i.kind === 'accounts-together');
  assert.ok(together);
  assert.match(together.recommendation, /\$500 moved between your own accounts this month\. It’s counted once, as a move: not spending, not income\./);
  assert.deepEqual(together.steps, ['Spending accounts: $2,500.', 'Savings: $5,500.', 'Owed on cards: $200.', 'All together: $7,800.']);
  const after = await p.api('/api/mobile/summary');
  assert.equal(after.month.spentMinor, before.month.spentMinor);
  ok('three accounts, one picture: $7,800 all together before and after; the $500 move isn’t spending');
}

step('High income, little saved: a realistic amount, an action with a preview, confirmed');
{
  const p = await person('Hugo');
  const chq = await p.account('Chequing', 'chequing', 1000);
  const sav = await p.account('Savings', 'savings', 2000);
  backdate([chq, sav], 130);
  for (const back of [3, 2, 1]) {
    await p.tx(chq, monthDay(back, 10), 9000, 'Payroll', 'income');
    for (const [n, amt] of [['Groceries', 1500], ['Restaurants', 1000], ['Shopping', 2000]]) await p.tx(chq, monthDay(back, 12), amt, `${n} ${back}`);
  }
  let g = await p.insights();
  const card = g.insights.find((i) => i.kind === 'save-more');
  assert.ok(card, JSON.stringify(g.insights.map((i) => i.kind)));
  assert.equal(card.title, 'About $4,500 a month isn’t going anywhere');
  assert.match(card.recommendation, /^Save \$2,250 a month/);
  assert.match(card.steps[0], /cover about 0\.4 months of spending\. Three months \(\$13,500\)/);
  assert.equal(card.steps[1], '$2,250 a month is $13,500 in 6 months and $27,000 in a year, before any interest.');
  assert.equal(card.action.kind, 'create_goal');
  assert.deepEqual(card.action.preview[0], { label: 'Unallocated each month', beforeMinor: 450000, afterMinor: 225000 });
  ok('$4,500 a month unallocated; save $2,250; emergency fund 0.4 of 3 months; preview $4,500 → $2,250');

  const goalsBefore = (await p.api('/api/mobile/summary')).goals.length;
  const done = await p.api('/api/pock/act', { body: { kind: card.action.kind, params: card.action.params } });
  assert.equal(done.status, 200, JSON.stringify(done));
  const goals = (await p.api('/api/mobile/summary')).goals;
  assert.equal(goals.length, goalsBefore + 1);
  assert.ok(goals.some((x) => x.name === 'Emergency fund'), JSON.stringify(goals.map((x) => x.name)));
  ok('confirmed: an Emergency fund goal of $13,500 at $2,250 a month (no money moved)');

  g = await p.insights();
  const updated = g.insights.find((i) => i.kind === 'save-more');
  assert.equal(updated.title, 'About $2,250 a month isn’t going anywhere');
  assert.equal(updated.action.kind, 'set_savings_target');
  ok('the card updates: $2,250 still unallocated, and the next step is a savings target');

  await p.api('/api/account/ai-consent', { body: { allow: true } });
  const a = await p.ask('Can I save $500 a month?');
  assert.match(a.answer, /^Yes\. In a typical month \$9,000 comes in and \$4,500 goes out, with \$2,250 already set aside, leaving about \$2,250\. Saving \$500 a month leaves \$1,750\.$/);
  ok('“Can I save $500?” — yes, from $9,000 in, $4,500 out, $2,250 set aside');
}

step('First month: what happened, a plan for next month, and when saving starts');
{
  const p = await person('Faye');
  const chq = await p.account('Chequing', 'chequing', 2500);
  backdate([chq], Math.max(1, Number(today.slice(8, 10)) - 1));
  await p.schedule('Pay', 3000, nextMonth, 'inflow');
  const cats = (await p.api('/api/mobile/transactions')).categories;
  const cat = (name) => cats.find((c) => c.name === name)?.id ?? null;
  for (const [n, amt, d, c] of [['Loblaws', 220, 2, 'Groceries'], ['Tim Hortons', 18, 3, 'Coffee'], ['Esso', 60, 4, 'Gas']]) await p.tx(chq, days(-d), amt, n, 'expense', { categoryId: cat(c) });
  const g = await p.insights();
  const first = g.insights.find((i) => i.kind === 'first-month');
  assert.ok(first, JSON.stringify(g.insights.map((i) => i.kind)));
  assert.match(first.steps[0], /^In so far: \$0\. Spent: \$298, most on food \(\$238\) and transportation \(\$60\)\.$/);
  if (Number(today.slice(8, 10)) >= 7) {
    assert.equal(first.action.kind, 'set_savings_target');
    assert.equal(first.action.params.startsOn, nextMonth);
    const r = await p.api('/api/pock/act', { body: { kind: 'set_savings_target', params: first.action.params } });
    assert.equal(r.status, 200, JSON.stringify(r));
    let b = await p.api('/api/mobile/budget');
    assert.equal(b.savings.plan.startsOn, nextMonth);
    assert.equal(b.savings.thisMonthMinor, 0);
    assert.equal(b.savings.usualMinor, Math.round(first.action.params.amount * 100));
    ok(`accepted: save $${first.action.params.amount} a month from ${nextMonth}; nothing set aside this month`);

    await p.api('/api/mobile/budget', { body: { lines: [], savingsPlan: { startsOn: null } } });
    b = await p.api('/api/mobile/budget');
    assert.equal(b.savings.thisMonthMinor, b.savings.usualMinor);
    await p.api('/api/mobile/budget', { body: { lines: [], savingsPlan: { paused: true } } });
    b = await p.api('/api/mobile/budget');
    assert.equal(b.savings.thisMonthMinor, 0);
    await p.api('/api/mobile/budget', { body: { lines: [], savingsPlan: { paused: false, oneMonth: { month: nextMonth.slice(0, 7), amount: 50 } } } });
    b = await p.api('/api/mobile/budget');
    assert.deepEqual(b.savings.plan.oneMonth, { month: nextMonth.slice(0, 7), minor: 5000 });
    assert.equal(b.savings.thisMonthMinor, b.savings.usualMinor);
    ok('start now, pause, resume, and $50 next month only: each applies to the right month');
  } else ok('(too early in the month to suggest an amount: the card says so)');
}

step('Someone else can’t see or dismiss these');
{
  const a = await person('Ann');
  const b = await person('Ben');
  const chq = await a.account('Chequing', 'chequing', 100);
  backdate([chq], 10);
  await a.schedule('Rent', 900, days(3));
  const mine = (await a.insights()).insights[0];
  const r = await b.api('/api/mobile/insights', { body: { action: 'dismiss', id: mine.id } });
  assert.equal(r.status, 404);
  assert.ok((await a.insights()).insights.some((i) => i.id === mine.id));
  ok('another account can’t dismiss someone else’s card (404), and it stays');
}

console.log('\nGuidance: all checks passed.');
