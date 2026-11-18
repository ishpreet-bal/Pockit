import { describe, expect, it } from 'vitest';
import { reconcileIncome, type Deposit } from './income';

const pay = (date: string, amountMinor = 200_000) => ({ seriesKey: 'manual:pay', name: 'Pay', date, amountMinor });
const dep = (id: string, date: string, amountMinor: number, extra: Partial<Deposit> = {}): Deposit => ({ id, date, amountMinor, name: id, type: 'income', categorySlug: null, ...extra });

describe('reconcileIncome', () => {
  it('a payday whose deposit arrived counts once, at the real amount', () => {
    const r = reconcileIncome({ today: '2026-11-18', expected: [pay('2026-11-14'), pay('2026-11-28')], deposits: [dep('p1', '2026-11-14', 201_250)] });
    expect(r.receivedPayMinor).toBe(201_250);
    expect(r.upcoming.map((u) => u.date)).toEqual(['2026-11-28']);
    expect(r.projectedMinor).toBe(401_250);
    expect(r.receivedPay[0]!.forDate).toBe('2026-11-14');
  });

  it('pay that lands a couple of days early still matches its payday', () => {
    const r = reconcileIncome({ today: '2026-11-27', expected: [pay('2026-11-28')], deposits: [dep('p', '2026-11-26', 200_000)] });
    expect(r.upcoming).toEqual([]);
    expect(r.projectedMinor).toBe(200_000);
  });

  it('a passed payday with no deposit is “not seen yet”, not money you have', () => {
    const r = reconcileIncome({ today: '2026-11-18', expected: [pay('2026-11-14')], deposits: [] });
    expect(r.notSeen).toHaveLength(1);
    expect(r.projectedMinor).toBe(0);
  });

  it('a gift or bonus is extra income, not pay; refunds and own-account transfers are not income', () => {
    const r = reconcileIncome({
      today: '2026-11-18', expected: [pay('2026-11-14')],
      deposits: [
        dep('pay', '2026-11-14', 200_000),
        dep('gift', '2026-11-10', 25_000, { categorySlug: 'other-income' }),
        dep('etransfer', '2026-11-12', 6_000),
        dep('refund', '2026-11-11', 4_000, { type: 'refund' }),
        dep('savings', '2026-11-15', 50_000, { type: 'transfer' }),
      ],
    });
    expect(r.receivedPayMinor).toBe(200_000);
    expect(r.extraMinor).toBe(31_000);
    expect(r.refundsMinor).toBe(4_000);
    expect(r.transfersInMinor).toBe(50_000);
    expect(r.projectedMinor).toBe(231_000);
  });

  it('two deposits never satisfy one payday, and one deposit never satisfies two', () => {
    const r = reconcileIncome({ today: '2026-11-30', expected: [pay('2026-11-14'), pay('2026-11-28')], deposits: [dep('a', '2026-11-14', 200_000)] });
    // The 28th has passed with nothing matching it: not seen yet, and not counted.
    expect(r.notSeen.map((x) => x.date)).toEqual(['2026-11-28']);
    expect(r.receivedPay).toHaveLength(1);
    expect(r.projectedMinor).toBe(200_000);
  });

  it('something filed as Salary is pay even at an unusual amount', () => {
    const r = reconcileIncome({ today: '2026-11-18', expected: [pay('2026-11-14')], deposits: [dep('bigger', '2026-11-14', 320_000, { categorySlug: 'salary' })] });
    expect(r.extraMinor).toBe(0);
    expect(r.receivedPayMinor).toBe(320_000);
  });
});
