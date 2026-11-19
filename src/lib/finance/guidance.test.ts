import { describe, expect, it } from 'vitest';
import { buildGuidance, guidanceForPock, type Picture } from './guidance';

const base = (over: Partial<Picture> = {}): Picture => ({
  today: '2026-11-19', currency: 'CAD',
  accounts: [{ id: 'chq', name: 'Chequing', role: 'spending', minor: 150_000, fromBank: true }],
  history: [
    { month: '2026-08', incomeMinor: 400_000, spentMinor: 330_000 },
    { month: '2026-09', incomeMinor: 400_000, spentMinor: 340_000 },
    { month: '2026-10', incomeMinor: 400_000, spentMinor: 335_000 },
  ],
  firstActivity: '2026-08-01',
  availableMinor: 60_000,
  nextPay: { date: '2026-11-28', amountMinor: 200_000, confidence: 'confirmed' },
  income: { monthlyMinor: 400_000, confidence: 'confirmed' },
  billsBeforePay: [{ name: 'Phone', date: '2026-11-22', amountMinor: 8_500, confidence: 'confirmed' }],
  cards: [], cardPaymentsNeedingMatch: 0,
  spentThisMonthMinor: 190_000, incomeThisMonthMinor: 200_000,
  categories: [
    { id: 'eat', name: 'Eating out', flexible: true, spentMinor: 25_000, averageMinor: 45_000, budgetMinor: null },
    { id: 'gro', name: 'Groceries', flexible: true, spentMinor: 40_000, averageMinor: 60_000, budgetMinor: null },
    { id: 'shop', name: 'Shopping', flexible: true, spentMinor: 10_000, averageMinor: 20_000, budgetMinor: null },
    { id: 'rent', name: 'Housing', flexible: false, spentMinor: 150_000, averageMinor: 150_000, budgetMinor: null },
  ],
  billsMonthlyMinor: 175_000, recurringCount: 5, subscriptionChanges: [],
  goals: [], savingsTargetMinor: 50_000, transfersThisMonthMinor: 0,
  ...over,
});
const kinds = (p: Picture) => buildGuidance(p).map((i) => i.kind);
/** Every dollar figure in the cards' text. */
const dollars = (p: Picture) => buildGuidance(p).flatMap((i) => [i.title, i.why, i.recommendation, ...i.steps].join(' ').match(/\$[\d,]+(\.\d\d)?/g) ?? []);

describe('overspent: a recovery plan from real figures', () => {
  const p = base({
    availableMinor: -42_000,
    accounts: [{ id: 'chq', name: 'Chequing', role: 'spending', minor: 30_000, fromBank: true }, { id: 'sav', name: 'EQ Savings', role: 'saving', minor: 200_000, fromBank: true }],
    billsBeforePay: [{ name: 'Rent', date: '2026-11-25', amountMinor: 65_000, confidence: 'confirmed' }, { name: 'Claude', date: '2026-11-24', amountMinor: 2_846, confidence: 'estimated' }],
    goals: [{ id: 'g', name: 'Trip', targetMinor: 300_000, currentMinor: 50_000, monthlyMinor: 20_000, targetDate: null, paused: false }],
    cards: [{ id: 'visa', name: 'CIBC Visa', owedMinor: 90_000, stillDueMinor: 60_000, minimumMinor: 1_000, dueDate: '2026-11-26', onItsWayMinor: 0 }],
  });
  const [first] = buildGuidance(p);
  it('leads with it, plainly', () => {
    expect(first).toMatchObject({ kind: 'short-before-payday', tone: 'act', title: 'You’re $420 short before payday (Nov 28)' });
  });
  it('the steps use the card minimum, usual spending, the goal, and savings, in that order', () => {
    expect(first!.steps[0]).toMatch(/\$10 minimum on CIBC Visa by Nov 26/);
    expect(first!.steps[1]).toMatch(/about \$375 over 9 days, mostly groceries and eating out.*keeps about \$188/);
    expect(first!.steps[2]).toMatch(/Skip this month’s \$200 for Trip/);
    expect(first!.steps[3]).toMatch(/Move \$32\.50 from EQ Savings.*Pockit never moves money/);
  });
  it('shows the records it rests on, with how sure each is', () => {
    expect(first!.evidence.map((e) => [e.label, e.confidence])).toEqual([
      ['Free to spend now', 'confirmed'], ['Rent, Nov 25', 'confirmed'], ['Claude, Nov 24', 'estimated'], ['Next pay, Nov 28', 'confirmed'], ['Trip: this month', 'confirmed'],
    ]);
    // The goal it suggests skipping links to that goal itself.
    expect(first!.evidence.at(-1)!.link).toEqual({ screen: 'goals', id: 'g' });
  });
  it('no “on track” card while short', () => expect(kinds(p)).not.toContain('on-track'));
});

describe('balanced: optimisations only, nothing invented', () => {
  it('says it’s on track and what’s working, with no problem cards', () => {
    const g = buildGuidance(base());
    expect(g.map((i) => i.kind)).toEqual(['on-track']);
    expect(g[0]!.steps).toEqual([
      'Bills before payday (Nov 28) ($85) are covered.',
      '$600 free until payday (Nov 28): about $66.67 a day.',
      // By day 19, eating out and groceries are on pace for their usual; only shopping is lower.
      'Spending less than usual on shopping.',
      '$500 a month going to savings and goals.',
    ]);
    expect(g[0]!.recommendation).toBe('Nothing needs changing.');
  });
});

describe('high income, little saved', () => {
  const p = base({
    income: { monthlyMinor: 900_000, confidence: 'confirmed' },
    history: [{ month: '2026-09', incomeMinor: 900_000, spentMinor: 450_000 }, { month: '2026-10', incomeMinor: 900_000, spentMinor: 470_000 }],
    savingsTargetMinor: null,
    accounts: [{ id: 'chq', name: 'Chequing', role: 'spending', minor: 300_000, fromBank: true }, { id: 'sav', name: 'Savings', role: 'saving', minor: 200_000, fromBank: true }],
  });
  const card = buildGuidance(p).find((i) => i.kind === 'save-more')!;
  it('finds what’s unallocated and a realistic amount (half of it, rounded down to $25)', () => {
    expect(card.title).toBe('About $4,400 a month isn’t going anywhere');
    expect(card.recommendation).toMatch(/^Save \$2,200 a month/);
  });
  it('emergency fund status and growth over time', () => {
    expect(card.steps[0]).toMatch(/cover about 0\.4 months of spending\. Three months \(\$13,800\)/);
    expect(card.steps[1]).toBe('$2,200 a month is $13,200 in 6 months and $26,400 in a year, before any interest.');
  });
  it('offers an action with a preview, which proposes and never moves money', () => {
    expect(card.action).toMatchObject({ kind: 'create_goal', params: { name: 'Emergency fund', target: 13_800, monthly: 2_200 } });
    expect(card.action!.preview[0]).toEqual({ label: 'Unallocated each month', beforeMinor: 440_000, afterMinor: 220_000 });
    expect(card.action!.note).toMatch(/doesn’t move money/);
  });
});

describe('several accounts: one picture, transfers counted once', () => {
  it('totals across accounts and says the moves aren’t spending', () => {
    const p = base({
      accounts: [
        { id: 'chq', name: 'TD Chequing', role: 'spending', minor: 150_000, fromBank: true },
        { id: 'sav', name: 'EQ Savings', role: 'saving', minor: 500_000, fromBank: true },
        { id: 'visa', name: 'CIBC Visa', role: 'card', minor: 80_000, fromBank: true },
      ],
      cards: [{ id: 'visa', name: 'CIBC Visa', owedMinor: 80_000, stillDueMinor: null, minimumMinor: null, dueDate: null, onItsWayMinor: 0 }],
      transfersThisMonthMinor: 100_000,
    });
    const card = buildGuidance(p).find((i) => i.kind === 'accounts-together')!;
    expect(card.steps).toEqual(['Spending accounts: $1,500.', 'Savings: $5,000.', 'Owed on cards: $800.', 'All together: $5,700.']);
    expect(card.recommendation).toMatch(/\$1,000 moved between your own accounts.*not spending, not income/);
  });
});

describe('new user, and not enough data', () => {
  it('no accounts: says what’s missing, and states no figures at all', () => {
    const p = base({ accounts: [], history: [], firstActivity: null, availableMinor: 0, nextPay: null, income: null, billsBeforePay: [], recurringCount: 0, spentThisMonthMinor: 0, incomeThisMonthMinor: 0, savingsTargetMinor: null });
    expect(kinds(p)).toEqual(['setup']);
    expect(dollars(p)).toEqual([]);
    expect(buildGuidance(p)[0]!.evidence.map((e) => e.confidence)).toEqual(['missing', 'missing', 'missing']);
  });
  it('no pay known: no savings advice that would need it', () => {
    const p = base({ income: null, history: [], nextPay: null, firstActivity: '2026-11-02' });
    expect(kinds(p)).not.toContain('save-more');
    const first = buildGuidance(p).find((i) => i.kind === 'first-month')!;
    expect(first.steps[3]).toMatch(/needs your pay/);
    expect(first.action).toBeUndefined();
  });
  it('first month: what happened, and a plan for next month to accept, edit or replace', () => {
    const p = base({ history: [], firstActivity: '2026-11-01', spentThisMonthMinor: 190_000 });
    const first = buildGuidance(p).find((i) => i.kind === 'first-month')!;
    expect(first.steps[0]).toBe('In so far: $2,000. Spent: $1,900, most on housing ($1,500), groceries ($400) and eating out ($250).');
    expect(first.action).toMatchObject({ kind: 'set_savings_target', params: { startsOn: '2026-12-01' } });
    expect(first.recommendation).toMatch(/You can change the amount or the start date, or set your own/);
  });
});

describe('it changes when your finances do', () => {
  it('a payday short card goes away once covered, and its fingerprint tracks the amount', () => {
    const short = buildGuidance(base({ availableMinor: -42_000 }));
    const bigger = buildGuidance(base({ availableMinor: -90_000 }));
    expect(short[0]!.fingerprint).not.toBe(bigger[0]!.fingerprint);
    expect(kinds(base({ availableMinor: 10_000 }))).not.toContain('short-before-payday');
  });
  it('a statement due soon appears, and says whether chequing covers it', () => {
    const p = base({ cards: [{ id: 'visa', name: 'CIBC Visa', owedMinor: 300_000, stillDueMinor: 250_000, minimumMinor: 5_000, dueDate: '2026-11-23', onItsWayMinor: 0 }] });
    const card = buildGuidance(p).find((i) => i.kind === 'card-due')!;
    expect(card).toMatchObject({ tone: 'act', title: 'CIBC Visa: $2,500 due in 4 days' });
    expect(card.recommendation).toMatch(/at least the \$50 minimum/);
  });
});

describe('Pock gets the same figures', () => {
  it('the verified picture and the cards, labelled', () => {
    const p = base({ availableMinor: -42_000 });
    const text = guidanceForPock(p, buildGuidance(p));
    expect(text).toMatch(/Free to spend now: -\$420\./);
    expect(text).toMatch(/Next pay: 2026-11-28, \$2,000 \(confirmed\)/);
    expect(text).toMatch(/INSIGHTS POCKIT HAS ALREADY WORKED OUT/);
    expect(text).toMatch(/You’re \$420 short/);
  });
});

describe('everyday questions, answered from the picture', async () => {
  const { quickAnswer } = await import('./guidance');
  const ask = (q: string, p: Picture = base()) => quickAnswer(q, p, buildGuidance(p));
  it('can I save $500?', () => {
    // Typical month: $4,000 in, $3,350 out, $500 already set aside: $150 left.
    expect(ask('Can I save $500 a month?')).toBe('Not without changing something. A typical month leaves about $150 after spending and the $500 already set aside, so $500 a month is $350 more than that. Spending $350 less a month, or saving $150 for now, would work.');
    expect(ask('could I save $100?')).toMatch(/^Yes\. .*leaving about \$150\. Saving \$100 a month leaves \$50\.$/);
  });
  it('how much until payday', () => {
    expect(ask('How much do I have until payday?')).toBe('$600 until payday (Nov 28): about $66.67 a day over 9 days. That’s after $85 of bills due before then.');
  });
  it('enough for bills', () => {
    expect(ask('Do I have enough money for my bills?')).toBe('Yes. $85 is due before payday (Nov 28) (Phone $85 on Nov 22), and your spending accounts hold $1,500.');
  });
  it('which subscriptions', () => {
    const p = base({ recurring: [{ name: 'Claude', monthlyMinor: 2_803, subscription: true, confidence: 'estimated' }, { name: 'Rent', monthlyMinor: 150_000, subscription: false, confidence: 'confirmed' }, { name: 'Spotify', monthlyMinor: 1_199, subscription: true, confidence: 'confirmed' }] });
    expect(ask('What subscriptions am I paying for?', p)).toBe('2 subscriptions, about $40.02 a month ($480 a year): Claude $28.03, Spotify $11.99.');
  });
  it('spending too much: from the same card the app shows', () => {
    expect(ask('Am I spending too much?', base({ availableMinor: -42_000 }))).toMatch(/^You’re \$420 short before payday/);
    expect(ask('am i spending too much')).toMatch(/^You’re on track this month/);
  });
  it('where to cut', () => {
    expect(ask('Where can I cut back?')).toBe('Your biggest everyday categories: Groceries ($400 this month, usually $600); Eating out ($250 this month, usually $450); Shopping ($100 this month, usually $200). Bills and rent are harder to change quickly; these are where a cut shows up this month.');
  });
  it('on track for a vacation', () => {
    const p = base({ goals: [{ id: 'v', name: 'Vacation', targetMinor: 300_000, currentMinor: 100_000, monthlyMinor: 30_000, targetDate: '2027-05-19', paused: false }] });
    expect(ask('Am I on track for my vacation?', p)).toBe('Vacation: $2,000 to go by May 19, so $334 a month. You’re putting in $300: $34 a month short.');
  });
  it('no income known: says so instead of guessing', () => {
    expect(ask('Can I save $500?', base({ income: null, history: [] }))).toMatch(/doesn’t know your income yet/);
  });
  it('not one of these: no canned answer', () => expect(ask('What is a TFSA?')).toBeNull());
});
