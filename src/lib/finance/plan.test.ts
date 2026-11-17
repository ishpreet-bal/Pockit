import { describe, expect, it } from 'vitest';
import { allowance, monthlyPlan, perMonth, projectedFinish } from './plan';

describe('monthly plan', () => {
  it('turns any cadence into a monthly amount', () => {
    expect(perMonth(100_00, 365.25 / 12)).toBe(100_00);
    expect(perMonth(1_000_00, 14)).toBe(2_174_11); // every two weeks ≈ 2.17 times a month
    expect(perMonth(50_00, 7)).toBe(217_41);
  });

  it('income − bills − debt − budgets − savings = free', () => {
    const p = monthlyPlan({
      recurring: [
        { name: 'Pay', amountMinor: 2_000_00, intervalDays: 14, kind: 'income' },
        { name: 'Rent', amountMinor: 1_500_00, intervalDays: 365.25 / 12, kind: 'bill' },
        { name: 'Car loan', amountMinor: 300_00, intervalDays: 365.25 / 12, kind: 'debt' },
      ],
      budgets: [{ categoryId: 'g', name: 'Groceries', planMinor: 500_00, spentMinor: 120_00 }],
      goals: [
        { id: 'e', name: 'Emergency fund', monthlyMinor: 300_00, contributedThisMonthMinor: 0, paused: false },
        { id: 'v', name: 'Vacation', monthlyMinor: 200_00, contributedThisMonthMinor: 0, paused: false },
        { id: 'c', name: 'Car', monthlyMinor: 200_00, contributedThisMonthMinor: 0, paused: true },
      ],
    });
    expect(p.incomeMinor).toBe(4_348_21);
    expect(p.savingsMinor).toBe(500_00); // the paused car goal takes nothing
    expect(p.freeMinor).toBe(4_348_21 - 1_500_00 - 300_00 - 500_00 - 500_00);
  });

  it('moving savings between goals keeps the total; raising it lowers what is free', () => {
    const base = { recurring: [{ name: 'Pay', amountMinor: 4_000_00, intervalDays: 365.25 / 12, kind: 'income' as const }], budgets: [] };
    const a = monthlyPlan({ ...base, goals: [{ id: 'e', name: 'E', monthlyMinor: 500_00, contributedThisMonthMinor: 0, paused: false }, { id: 'v', name: 'V', monthlyMinor: 300_00, contributedThisMonthMinor: 0, paused: false }] });
    const b = monthlyPlan({ ...base, goals: [{ id: 'e', name: 'E', monthlyMinor: 300_00, contributedThisMonthMinor: 0, paused: false }, { id: 'v', name: 'V', monthlyMinor: 500_00, contributedThisMonthMinor: 0, paused: false }] });
    expect(a.freeMinor).toBe(b.freeMinor);
    const c = monthlyPlan({ ...base, goals: [{ id: 'e', name: 'E', monthlyMinor: 1_000_00, contributedThisMonthMinor: 0, paused: false }] });
    expect(c.freeMinor).toBe(3_000_00);
  });
});

describe('allowance', () => {
  const goals = [
    { id: 'e', name: 'Emergency', monthlyMinor: 300_00, contributedThisMonthMinor: 100_00, paused: false },
    { id: 'v', name: 'Vacation', monthlyMinor: 200_00, contributedThisMonthMinor: 250_00, paused: false },
    { id: 'c', name: 'Car', monthlyMinor: 200_00, contributedThisMonthMinor: 0, paused: true },
  ];
  it('takes every commitment off the bank money, each on its own line', () => {
    const a = allowance({ bankMinor: 4_980_00, cardsMinor: 2_777_00, billsBeforePaydayMinor: 95_00, goals, budgets: [{ categoryId: 'g', name: 'Groceries', planMinor: 500_00, spentMinor: 420_00 }], payday: '2026-11-20' });
    expect(a.savingsLeftMinor).toBe(200_00); // 300 − 100; the vacation is already funded; the car is paused
    expect(a.plannedLeftMinor).toBe(80_00);
    expect(a.availableMinor).toBe(4_980_00 - 2_777_00 - 95_00 - 200_00 - 80_00);
    expect(a.lines.map((l) => l.key)).toEqual(['bank', 'cards', 'bills', 'savings', 'planned', 'available']);
    expect(a.lines.at(-1)!.minor).toBe(a.availableMinor);
  });
  it('an over-spent budget takes nothing more', () => {
    const a = allowance({ bankMinor: 1_000_00, cardsMinor: 0, billsBeforePaydayMinor: 0, goals: [], budgets: [{ categoryId: 'g', name: 'Food', planMinor: 100_00, spentMinor: 300_00 }], payday: null });
    expect(a.availableMinor).toBe(1_000_00);
  });
});

describe('bills inside a budgeted category are not counted twice', () => {
  it('a Housing budget that holds the rent adds only what is beyond it', () => {
    const p = monthlyPlan({
      recurring: [{ name: 'Rent', amountMinor: 1_800_00, intervalDays: 365.25 / 12, kind: 'bill' }],
      budgets: [{ categoryId: 'h', name: 'Housing', planMinor: 2_000_00, spentMinor: 0, coveredMinor: 1_800_00 }],
      goals: [],
    });
    expect(p.budgetsMinor).toBe(200_00);
    const a = allowance({ bankMinor: 3_000_00, cardsMinor: 0, billsBeforePaydayMinor: 1_800_00, goals: [], payday: null,
      budgets: [{ categoryId: 'h', name: 'Housing', planMinor: 2_000_00, spentMinor: 0, coveredMinor: 1_800_00 }] });
    expect(a.plannedLeftMinor).toBe(200_00);
    expect(a.availableMinor).toBe(1_000_00);
  });
});

describe('a monthly bill is exactly one a month', () => {
  it('$100 sent monthly with 35-day gaps is still $100, not $87', async () => {
    const { lineMonthly } = await import('./plan');
    expect(lineMonthly({ amountMinor: 100_00, intervalDays: 35, cadence: 'monthly' })).toBe(100_00);
    expect(lineMonthly({ amountMinor: 100_00, intervalDays: 61, cadence: 'monthly' })).toBe(50_00); // every 2 months
    expect(lineMonthly({ amountMinor: 25_00, intervalDays: 7, cadence: 'weekly' })).toBe(108_33);
    expect(lineMonthly({ amountMinor: 120_00, intervalDays: 365, cadence: 'annual' })).toBe(10_00);
    expect(lineMonthly({ amountMinor: 100_00, intervalDays: 10, cadence: 'custom' })).toBe(304_38);
  });
});

describe('projected finish', () => {
  it('counts whole months at the monthly amount', () => {
    expect(projectedFinish('2026-11-17', 1_000_00, 300_00)).toBe('2027-03');
    expect(projectedFinish('2026-11-17', 0, 300_00)).toBeNull();
    expect(projectedFinish('2026-11-17', 500_00, 0)).toBeNull();
  });
});
