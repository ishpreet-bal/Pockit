import { describe, expect, it } from 'vitest';
import { planBudget, rescale, split } from './adaptive-budget';

const cats = [
  { id: 'food', name: 'Food', slug: 'food', historyMinor: 0 },
  { id: 'car', name: 'Transportation', slug: 'transportation', historyMinor: 0 },
  { id: 'shop', name: 'Shopping', slug: 'shopping', historyMinor: 0 },
  { id: 'fun', name: 'Entertainment', slug: 'entertainment', historyMinor: 0 },
  { id: 'pets', name: 'Pets', slug: 'pets', historyMinor: 0 },
];
const sum = (xs: { amountMinor: number }[]) => xs.reduce((t, x) => t + x.amountMinor, 0);

describe('planBudget', () => {
  it('$4,000 income, $1,200 fixed, $800 saved leaves $2,000 to spend', () => {
    const p = planBudget({ incomeMinor: 400_000, billsMinor: 100_000, debtMinor: 20_000, goalsMinor: 0, savingsTargetMinor: 80_000, categories: cats });
    expect(p.fixedMinor).toBe(120_000);
    expect(p.savingsMinor).toBe(80_000);
    expect(p.flexibleMinor).toBe(200_000);
    expect(sum(p.suggestions)).toBe(200_000);
  });

  it('goal contributions are part of the target, not extra', () => {
    const p = planBudget({ incomeMinor: 400_000, billsMinor: 120_000, debtMinor: 0, goalsMinor: 60_000, savingsTargetMinor: 80_000, categories: cats });
    expect(p.savingsMinor).toBe(80_000);
    expect(p.unassignedSavingsMinor).toBe(20_000);
    expect(p.flexibleMinor).toBe(200_000);
  });

  it('goals bigger than the target are what gets saved', () => {
    const p = planBudget({ incomeMinor: 400_000, billsMinor: 120_000, debtMinor: 0, goalsMinor: 90_000, savingsTargetMinor: 80_000, categories: cats });
    expect(p.savingsMinor).toBe(90_000);
    expect(p.goalsOverTargetMinor).toBe(10_000);
    expect(p.flexibleMinor).toBe(190_000);
  });

  it('raising savings from $500 to $800 takes $300 from everyday spending', () => {
    const at = (t: number) => planBudget({ incomeMinor: 400_000, billsMinor: 120_000, debtMinor: 0, goalsMinor: 0, savingsTargetMinor: t, categories: cats }).flexibleMinor;
    expect(at(50_000) - at(80_000)).toBe(30_000);
  });

  it('without a target, savings is what goals commit', () => {
    const p = planBudget({ incomeMinor: 300_000, billsMinor: 100_000, debtMinor: 0, goalsMinor: 25_000, savingsTargetMinor: null, categories: cats });
    expect(p.savingsMinor).toBe(25_000);
    expect(p.unassignedSavingsMinor).toBe(0);
  });

  it('when costs and savings are more than income, it says by how much and plans $0', () => {
    const p = planBudget({ incomeMinor: 200_000, billsMinor: 180_000, debtMinor: 0, goalsMinor: 0, savingsTargetMinor: 50_000, categories: cats });
    expect(p.flexibleMinor).toBe(0);
    expect(p.shortfallMinor).toBe(30_000);
    expect(sum(p.suggestions)).toBe(0);
  });

  it('a new person gets typical shares: food most, an unknown category a little', () => {
    const p = planBudget({ incomeMinor: 400_000, billsMinor: 120_000, debtMinor: 0, goalsMinor: 0, savingsTargetMinor: 80_000, categories: cats });
    expect(p.basis).toBe('typical');
    const by = new Map(p.suggestions.map((s) => [s.categoryId, s.amountMinor]));
    expect(by.get('food')!).toBeGreaterThan(by.get('car')!);
    expect(by.get('pets')!).toBeGreaterThan(0);
    for (const s of p.suggestions) expect(s.amountMinor % 500 === 0 || s.categoryId === 'food').toBe(true);
  });

  it('with history, the split follows how they actually spend', () => {
    const lived = cats.map((c) => ({ ...c, historyMinor: c.id === 'shop' ? 90_000 : c.id === 'food' ? 30_000 : 5_000 }));
    const p = planBudget({ incomeMinor: 400_000, billsMinor: 120_000, debtMinor: 0, goalsMinor: 0, savingsTargetMinor: 80_000, categories: lived });
    expect(p.basis).toBe('history');
    const by = new Map(p.suggestions.map((s) => [s.categoryId, s.amountMinor]));
    expect(by.get('shop')!).toBeGreaterThan(by.get('food')!);
    expect(sum(p.suggestions)).toBe(200_000);
  });
});

describe('rescale and split', () => {
  it('keeps each category’s share when the total changes, exactly', () => {
    const r = rescale([{ categoryId: 'a', amountMinor: 100_000 }, { categoryId: 'b', amountMinor: 50_000 }], 120_000);
    expect(sum(r)).toBe(120_000);
    expect(r[0]!.amountMinor).toBeGreaterThan(r[1]!.amountMinor);
  });
  it('splitting nothing or into nothing is safe', () => {
    expect(split(0, cats, 0).every((s) => s.amountMinor === 0)).toBe(true);
    expect(split(100_000, [], 0)).toEqual([]);
  });
});
