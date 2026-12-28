import { describe, expect, it } from 'vitest';
import { estimateDailyVariableRate, forecast } from './forecast';
import { manualScheduleToSeries } from './schedule';
import type { LedgerTxn } from './types';

const paid = (id: string, postedDate: string, name: string, amount: bigint) => ({
  id, accountId: 'chq', postedDate, description: name, merchantName: name, amountMinor: amount, baseAmountMinor: amount,
  currency: 'CAD', type: 'expense', categoryId: null, isRecurring: false, businessClassification: 'personal',
}) as unknown as LedgerTxn;

const range = { start: '2026-12-01', end: '2026-12-30' }; // 30 days
const txns = [paid('r', '2026-12-06', 'Rent', -120_000n), paid('g', '2026-12-10', 'No Frills', -3_000n)];
const rent = manualScheduleToSeries({
  id: 's', name: 'Rent', amountMinor: 120_000n, cadence: 'monthly', interval: 1, startDate: '2026-12-06', endDate: null,
  dayOfMonth: 6, type: 'expense', direction: 'outflow', categoryId: null, accountId: null, isActive: true,
} as never, '2026-12-30');

describe('the daily spending estimate', () => {
  it('leaves out a bill that is forecast by date, whether typed in or found', () => {
    expect(estimateDailyVariableRate(txns, range)).toBe(4_100n);
    expect(estimateDailyVariableRate(txns, range, [rent])).toBe(100n);
    expect(estimateDailyVariableRate(txns, range, [{ ...rent, name: 'Maple Property', transactionIds: ['r'] }])).toBe(100n);
  });

  it('counts next month’s rent once in the projection', () => {
    const r = forecast({ startingBalanceMinor: 300_000n, today: '2026-12-30', horizonDays: 10, series: [rent], historyTxns: txns, historyRange: range, categories: [] });
    expect(r.knownExpensesMinor).toBe(120_000n);
    expect(r.projectedBalanceMinor).toBe(300_000n - 120_000n - 10n * 100n);
  });
});
