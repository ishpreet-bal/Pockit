import { describe, expect, it } from 'vitest';
import { assignDuplicates, type DuplicateSubject } from './duplicates';

const row = (id: string, date: string, minor: number, name: string): DuplicateSubject & { id: string } =>
  ({ id, postedDate: date, amountMinor: BigInt(minor), merchantName: name, description: name, accountId: 'visa', source: 'csv' });

describe('statement import duplicates, one to one', () => {
  it('two coffees in the file, one already recorded: one duplicate, one new', () => {
    const m = assignDuplicates([row('a', '2026-11-02', 485, 'TIM HORTONS'), row('b', '2026-11-02', 485, 'TIM HORTONS')], [row('x', '2026-11-02', 485, 'TIM HORTONS')]);
    expect([...m.values()].filter((v) => v.assigned)).toHaveLength(1);
  });
  it('the same statement imported twice: every row is a duplicate', () => {
    const before = [row('x1', '2026-11-02', 485, 'TIM HORTONS'), row('x2', '2026-11-02', 485, 'TIM HORTONS'), row('x3', '2026-11-05', 13248, 'LOBLAWS')];
    const again = before.map((r) => ({ ...r, id: `n${r.id}` }));
    const m = assignDuplicates(again, before);
    expect([...m.values()].every((v) => v.assigned)).toBe(true);
    expect(new Set([...m.values()].map((v) => v.candidateId)).size).toBe(3);
  });
  it('a near miss is offered as possible, not marked duplicate', () => {
    const m = assignDuplicates([row('a', '2026-11-06', 5000, 'POS 88213')], [row('x', '2026-11-02', 5000, 'BLACKBIRD BAKING')]);
    expect(m.get('a')).toMatchObject({ assigned: false });
  });
});
