import { describe, it, expect } from 'vitest';
import { computePosition, isScheduled, explainAvailable, explainLeftThisPeriod } from './position';
import type { LedgerTxn, LedgerAccount } from './types';

const TODAY = '2026-09-15';

let seq = 0;
function txn(p: Partial<LedgerTxn> & { amountMinor: bigint; postedDate: string }): LedgerTxn {
  return {
    id: p.id ?? `p${++seq}`,
    accountId: p.accountId ?? 'chq',
    postedDate: p.postedDate,
    description: p.description ?? 'Test',
    merchantName: p.merchantName ?? p.description ?? 'Test',
    merchantId: null,
    amountMinor: p.amountMinor,
    baseAmountMinor: p.baseAmountMinor ?? p.amountMinor,
    currency: 'CAD',
    type: p.type ?? 'expense',
    categoryId: p.categoryId ?? null,
    businessClassification: 'personal',
    isRecurring: false,
    recurringSeriesId: null,
    transferGroupId: p.transferGroupId ?? null,
    offsetsTransactionId: null,
  };
}

const CHQ: LedgerAccount = {
  id: 'chq', name: 'Chequing', type: 'chequing', normalBalance: 'debit', currency: 'CAD',
  openingBalanceMinor: 0n, openingBalanceDate: '2026-09-01',
  creditLimitMinor: null, isActive: true, excludeFromNetWorth: false,
};

const base = { accounts: [CHQ], categories: [], series: [], today: TODAY, currency: 'CAD' };

describe('scheduled vs posted', () => {
  it('treats a future date as not yet happened', () => {
    expect(isScheduled({ postedDate: '2026-09-28' }, TODAY)).toBe(true);
    expect(isScheduled({ postedDate: '2026-09-15' }, TODAY)).toBe(false);
    expect(isScheduled({ postedDate: '2026-09-01' }, TODAY)).toBe(false);
  });

  /**
   * The original bug: a bill entered for later in the month was counted as already
   * spent, so it disappeared from the balance and inflated the spending total.
   */
  it('does not count a future bill as money already spent', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'income', amountMinor: 500_000n, postedDate: '2026-09-01' }),
        txn({ type: 'expense', amountMinor: -100_000n, postedDate: '2026-09-05' }),
        txn({ type: 'expense', amountMinor: -50_000n, postedDate: '2026-09-28', description: 'Car insurance' }),
      ],
    });

    expect(position.spentMinor).toBe(100_000n);        // only what has actually happened
    expect(position.committedMinor).toBe(50_000n);     // the future bill is a commitment
    expect(position.cashNowMinor).toBe(400_000n);      // balance excludes the future bill
    expect(position.availableNowMinor).toBe(350_000n); // cash minus what is committed
  });

  it('keeps the future bill visible as a commitment the user can find', () => {
    const position = computePosition({
      ...base,
      txns: [txn({ type: 'expense', amountMinor: -50_000n, postedDate: '2026-09-28', description: 'Car insurance' })],
    });
    expect(position.commitments).toHaveLength(1);
    expect(position.commitments[0]).toMatchObject({
      name: 'Car insurance', amountMinor: 50_000n, origin: 'entered', kind: 'bill',
    });
  });

  it('counts future income as expected, not received', () => {
    const position = computePosition({
      ...base,
      txns: [txn({ type: 'income', amountMinor: 250_000n, postedDate: '2026-09-29', description: 'Payday' })],
    });
    expect(position.incomeReceivedMinor).toBe(0n);
    expect(position.incomeExpectedMinor).toBe(250_000n);
    expect(position.cashNowMinor).toBe(0n);
  });
});

describe('the one calculation used everywhere', () => {
  it('reconciles income, spending and commitments', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'income', amountMinor: 520_000n, postedDate: '2026-09-01' }),
        txn({ type: 'expense', amountMinor: -274_000n, postedDate: '2026-09-10' }),
        txn({ type: 'expense', amountMinor: -84_000n, postedDate: '2026-09-25', description: 'Rent' }),
      ],
    });
    // income − spent − committed
    expect(position.leftThisPeriodMinor).toBe(520_000n - 274_000n - 84_000n);
    expect(position.availableNowMinor).toBe(position.cashNowMinor - position.committedMinor);
  });

  it('excludes transfers from every figure', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'income', amountMinor: 500_000n, postedDate: '2026-09-01' }),
        txn({ type: 'transfer', amountMinor: -60_000n, postedDate: '2026-09-05', transferGroupId: 'g' }),
        txn({ type: 'transfer', amountMinor: -60_000n, postedDate: '2026-09-25', transferGroupId: 'h' }),
      ],
    });
    expect(position.spentMinor).toBe(0n);
    expect(position.committedMinor).toBe(0n);
    expect(position.leftThisPeriodMinor).toBe(500_000n);
  });

  it('nets refunds against spending', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'expense', amountMinor: -10_000n, postedDate: '2026-09-02' }),
        txn({ type: 'refund', amountMinor: 3_000n, postedDate: '2026-09-04' }),
      ],
    });
    expect(position.spentMinor).toBe(7_000n);
  });
});

describe('figures explain themselves', () => {
  it('names a shortfall plainly and offers an action', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'income', amountMinor: 20_000n, postedDate: '2026-09-01' }),
        txn({ type: 'expense', amountMinor: -80_000n, postedDate: '2026-09-28', description: 'Rent' }),
      ],
    });
    const figure = explainAvailable(position);
    expect(figure.amountMinor).toBeLessThan(0n);
    expect(figure.tone).toBe('attention');
    expect(figure.label).not.toMatch(/available monthly/i); // the old opaque label
    expect(figure.explanation).toMatch(/short/i);
    expect(figure.action?.href).toBeTruthy();
  });

  it('does not alarm a user who simply has no bills set up yet', () => {
    const position = computePosition({
      ...base,
      txns: [txn({ type: 'income', amountMinor: 500_000n, postedDate: '2026-09-01' })],
    });
    const figure = explainAvailable(position);
    expect(figure.tone).toBe('neutral');
    expect(figure.action?.label).toMatch(/recurring/i);
  });

  it('explains the period figure in terms of its inputs', () => {
    const position = computePosition({
      ...base,
      txns: [
        txn({ type: 'income', amountMinor: 500_000n, postedDate: '2026-09-01' }),
        txn({ type: 'expense', amountMinor: -600_000n, postedDate: '2026-09-02' }),
      ],
    });
    const figure = explainLeftThisPeriod(position);
    expect(figure.label).toMatch(/overspend/i);
    expect(figure.explanation).toMatch(/\$/);
    expect(figure.action?.href).toBe('/budget');
  });
});

/**
 * Regression: "what is coming" is not a calendar-month question. Adding rent due on
 * the 1st while standing in the middle of the month showed no effect anywhere,
 * because the next occurrence fell outside the current period.
 */
describe('coming up looks past the end of the month', () => {
  it('surfaces a bill due early next month', () => {
    const position = computePosition({
      ...base,
      today: '2026-09-16',
      txns: [txn({ type: 'expense', amountMinor: -180_000n, postedDate: '2026-10-01', description: 'Rent' })],
    });

    // Not part of September's maths...
    expect(position.committedMinor).toBe(0n);
    expect(position.commitments).toHaveLength(0);

    // ...but the user still sees it coming.
    expect(position.soonCommitments).toHaveLength(1);
    expect(position.soonCommitments[0]!.name).toBe('Rent');
  });

  it('still counts a bill inside the period toward the period maths', () => {
    const position = computePosition({
      ...base,
      today: '2026-09-16',
      txns: [txn({ type: 'expense', amountMinor: -50_000n, postedDate: '2026-09-28', description: 'Insurance' })],
    });
    expect(position.committedMinor).toBe(50_000n);
    expect(position.commitments).toHaveLength(1);
    expect(position.soonCommitments).toHaveLength(1);
  });

  it('does not count next month income as this month income', () => {
    const position = computePosition({
      ...base,
      today: '2026-09-16',
      txns: [txn({ type: 'income', amountMinor: 250_000n, postedDate: '2026-10-05', description: 'Payday' })],
    });
    expect(position.incomeExpectedMinor).toBe(0n);
    expect(position.soonCommitments.some((c) => c.kind === 'income')).toBe(true);
  });
});

describe('safe to spend runs to payday', () => {
  const CARD: LedgerAccount = { ...CHQ, id: 'card', name: 'Amex', type: 'credit_card', normalBalance: 'credit' };
  const position = computePosition({
    ...base,
    accounts: [CHQ, CARD],
    txns: [
      txn({ type: 'income', amountMinor: 100_000n, postedDate: '2026-09-01' }),
      txn({ accountId: 'card', type: 'expense', amountMinor: 30_000n, postedDate: '2026-09-10' }),
      txn({ type: 'expense', amountMinor: -20_000n, postedDate: '2026-09-18', description: 'Phone' }),
      txn({ type: 'income', amountMinor: 200_000n, postedDate: '2026-09-19', description: 'Payday' }),
      txn({ type: 'expense', amountMinor: -50_000n, postedDate: '2026-09-25', description: 'Rent' }),
    ],
  });
  it('counts only the bills before the next payday', () => {
    expect(position.nextPayday).toBe('2026-09-19');
    expect(position.dueBeforePaydayMinor).toBe(20_000n);
    // $1,000 cash, minus $300 on the card, minus the $200 phone bill. Rent comes after payday.
    expect(position.availableNowMinor).toBe(50_000n);
  });
  it('says every part of the sum', () => {
    const e = explainAvailable(position).explanation;
    expect(e).toContain('$1,000');
    expect(e).toContain('$300 owed on cards');
    expect(e).toContain('$200 of bills before payday on Sep 19');
  });
});

describe('which accounts are spending money (EQ Bank used for everything)', () => {
  const EQ: LedgerAccount = { ...CHQ, id: 'eq', name: 'EQ Bank Savings Plus', type: 'savings', openingBalanceMinor: 498_000n };
  const EMPTY_CHQ: LedgerAccount = { ...CHQ, id: 'cibc-chq', name: 'CIBC Chequing', openingBalanceMinor: 0n };
  const VISA: LedgerAccount = { ...CHQ, id: 'cibc-visa', name: 'CIBC Visa', type: 'credit_card', normalBalance: 'credit', openingBalanceMinor: 200_000n };
  const AMEX: LedgerAccount = { ...CHQ, id: 'amex', name: 'Amex Cobalt', type: 'credit_card', normalBalance: 'credit', openingBalanceMinor: 77_700n };
  const pos = (accounts: LedgerAccount[]) => computePosition({ ...base, accounts, txns: [] });

  it('savings counts when the chequing account has nothing in it', () => {
    const p = pos([EQ, EMPTY_CHQ, VISA, AMEX]);
    // $4,980 − $2,000 − $777: positive, not thousands short.
    expect(p.cashNowMinor).toBe(220_300n);
    expect(p.availableNowMinor).toBe(220_300n);
    expect(explainAvailable(p).explanation).toContain('in EQ Bank Savings Plus');
  });
  it('savings stays set aside when chequing has the spending money', () => {
    const p = pos([EQ, { ...EMPTY_CHQ, openingBalanceMinor: 150_000n }, AMEX]);
    expect(p.cashNowMinor).toBe(150_000n - 77_700n);
    expect(p.cashParts.find((x) => x.accountId === 'eq')?.role).toBe('set-aside');
  });
  it('the person’s own choice wins either way', () => {
    expect(pos([{ ...EQ, countsAsSpending: false }, EMPTY_CHQ, AMEX]).cashNowMinor).toBe(-77_700n);
    expect(pos([{ ...EQ, countsAsSpending: true }, { ...EMPTY_CHQ, openingBalanceMinor: 150_000n }, AMEX]).cashNowMinor).toBe(498_000n + 150_000n - 77_700n);
  });
});
