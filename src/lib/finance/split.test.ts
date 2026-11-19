import { describe, expect, it } from 'vitest';
import { balances } from './split';

const A = { id: 'a', name: 'Ava' }, B = { id: 'b', name: 'Ben' };
describe('who owes whom in a shared space', () => {
  it('equal: Ava paid $60, Ben $120: Ava owes Ben $30', () => {
    const r = balances([A, B], new Map([['a', 6000], ['b', 12000]]));
    expect(r.people.map((p) => [p.shareMinor, p.balanceMinor])).toEqual([[9000, -3000], [9000, 3000]]);
    expect(r.settle).toEqual([{ fromId: 'a', from: 'Ava', toId: 'b', to: 'Ben', amountMinor: 3000 }]);
  });
  it('custom 60/40: Ava carries $108 of $180, so she owes Ben $48', () => {
    const r = balances([{ ...A, weightBps: 6000 }, { ...B, weightBps: 4000 }], new Map([['a', 6000], ['b', 12000]]));
    expect(r.people.map((p) => [p.sharePct, p.shareMinor])).toEqual([[60, 10800], [40, 7200]]);
    expect(r.settle[0]!.amountMinor).toBe(4800);
  });
  it('a recorded settlement squares it up, and nothing is left to pay', () => {
    const r = balances([{ ...A, weightBps: 6000 }, { ...B, weightBps: 4000 }], new Map([['a', 6000], ['b', 12000]]), [{ from: 'a', to: 'b', amountMinor: 4800 }]);
    expect(r.people.map((p) => p.balanceMinor)).toEqual([0, 0]);
    expect(r.settle).toEqual([]);
  });
  it('three people, odd cents: shares add up to the total exactly', () => {
    const r = balances([A, B, { id: 'c', name: 'Cy' }], new Map([['a', 10000]]));
    expect(r.people.reduce((t, p) => t + p.shareMinor, 0)).toBe(10000);
    expect(r.settle.reduce((t, s) => t + s.amountMinor, 0)).toBe(6666);
  });
});
