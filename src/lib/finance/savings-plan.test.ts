import { describe, expect, it } from 'vitest';
import { describeSavingsPlan, NO_PLAN, readSavingsPlan, savingsForMonth } from './savings-plan';

const $ = (m: number) => `$${m / 100}`;

describe('when saving happens', () => {
  it('starts now: this month', () => expect(savingsForMonth(20_000, NO_PLAN, '2026-11-19')).toBe(20_000));

  it('starts next month: nothing this month, the amount from December', () => {
    const plan = { ...NO_PLAN, startsOn: '2026-12-01' };
    expect(savingsForMonth(20_000, plan, '2026-11-19')).toBe(0);
    expect(savingsForMonth(20_000, plan, '2026-12-03')).toBe(20_000);
    expect(describeSavingsPlan(20_000, plan, '2026-11-19', $)).toBe('Starts Dec 1');
  });

  it('a different amount next month only', () => {
    const plan = { ...NO_PLAN, oneMonth: { month: '2026-12', minor: 30_000 } };
    expect(savingsForMonth(20_000, plan, '2026-11-19')).toBe(20_000);
    expect(savingsForMonth(20_000, plan, '2026-12-10')).toBe(30_000);
    expect(savingsForMonth(20_000, plan, '2027-01-10')).toBe(20_000);
    expect(describeSavingsPlan(20_000, plan, '2026-11-19', $)).toBe('$300 in December, then $200');
  });

  it('paused: nothing, whatever else is set', () => {
    expect(savingsForMonth(20_000, { startsOn: null, oneMonth: { month: '2026-11', minor: 5 }, paused: true }, '2026-11-19')).toBe(0);
  });

  it('reads only what makes sense from storage', () => {
    expect(readSavingsPlan({ savingsPlan: { startsOn: 'soon', oneMonth: { month: '2026-12', minor: -1 }, paused: 'yes' } })).toEqual(NO_PLAN);
    expect(readSavingsPlan(null)).toEqual(NO_PLAN);
  });
});
