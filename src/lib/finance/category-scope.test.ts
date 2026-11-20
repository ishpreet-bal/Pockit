import { describe, expect, it } from 'vitest';
import { categorySpendingAmount, categoryWithDescendants, inCategoryScope, rollUpCategories, spendingByCategory } from './ledger';
import type { LedgerCategory, LedgerTxn } from './types';

const cat = (id: string, parentId: string | null, kind: LedgerCategory['kind'] = 'expense'): LedgerCategory =>
  ({ id, parentId, name: id, slug: id, kind, classification: 'variable', necessity: 'discretionary', color: null, icon: null } as LedgerCategory);

// A tree like the real one: purchases land on the leaves.
const categories = [
  cat('transport', null), cat('gas', 'transport'), cat('transit', 'transport'),
  cat('food', null), cat('groceries', 'food'), cat('restaurants', 'food'),
  cat('financial', null), cat('fees', 'financial'), cat('interest', 'financial'),
  cat('household', null),
  cat('salary', null, 'income'),
];

let n = 0;
const tx = (over: Partial<LedgerTxn>): LedgerTxn => ({
  id: `t${++n}`, accountId: 'card', postedDate: '2026-11-10', description: 'x', merchantName: null, merchantId: null,
  amountMinor: 1000n, baseAmountMinor: 1000n, currency: 'CAD', type: 'expense', categoryId: null, businessClassification: 'personal',
  isRecurring: false, recurringSeriesId: null, transferGroupId: null, offsetsTransactionId: null, ...over,
});

const txns: LedgerTxn[] = [
  tx({ categoryId: 'gas', baseAmountMinor: 5810n }),
  tx({ categoryId: 'transit', baseAmountMinor: 335n }),
  tx({ categoryId: 'transit', baseAmountMinor: 2340n }),
  tx({ categoryId: 'transport', baseAmountMinor: 1200n }), // straight on the parent
  tx({ categoryId: 'fees', baseAmountMinor: 1299n }),
  tx({ categoryId: 'interest', baseAmountMinor: 701n }),
  tx({ categoryId: 'groceries', baseAmountMinor: 13248n }),
  tx({ categoryId: 'groceries', type: 'refund', baseAmountMinor: -2499n }), // nets down
  tx({ categoryId: 'restaurants', baseAmountMinor: 4000n, othersShareMinor: 2000n }), // half is a friend's
  // A Costco trip split across two parents.
  tx({ categoryId: null, baseAmountMinor: 9000n, splits: [
    { categoryId: 'groceries', businessClassification: 'personal', amountMinor: 6000n },
    { categoryId: 'household', businessClassification: 'personal', amountMinor: 3000n },
  ] }),
  // Odd split amounts, to prove rounding matches too.
  tx({ categoryId: null, baseAmountMinor: 1000n, splits: [
    { categoryId: 'gas', businessClassification: 'personal', amountMinor: 333n },
    { categoryId: 'restaurants', businessClassification: 'personal', amountMinor: 333n },
    { categoryId: null, businessClassification: 'personal', amountMinor: 334n },
  ] }),
  tx({ categoryId: null, baseAmountMinor: 777n }),
  tx({ categoryId: 'salary', type: 'income', baseAmountMinor: 250000n }),
  tx({ categoryId: 'gas', type: 'transfer', baseAmountMinor: 9999n }), // never spending
];

describe('a category total and the list behind it', () => {
  const rolled = rollUpCategories(spendingByCategory(txns), categories);

  it.each(['transport', 'food', 'financial', 'household', 'gas', 'groceries'])('%s: the list adds up to the total, to the cent', (id) => {
    const scope = categoryWithDescendants(id, categories);
    const listed = txns.filter((t) => inCategoryScope(t, scope));
    const sum = listed.reduce((s, t) => s + categorySpendingAmount(t, scope), 0n);
    expect(sum).toBe(rolled.get(id) ?? 0n);
    expect(listed.length).toBeGreaterThan(0);
  });

  it('a parent includes its children (the empty-category bug)', () => {
    const scope = categoryWithDescendants('financial', categories);
    expect(txns.filter((t) => inCategoryScope(t, scope)).map((t) => t.categoryId)).toEqual(['fees', 'interest']);
  });

  it('uncategorised matches the uncategorised total, including an uncategorised split', () => {
    const leaf = spendingByCategory(txns).find((c) => c.categoryId === null)!.amountMinor;
    const listed = txns.filter((t) => inCategoryScope(t, 'uncategorised'));
    expect(listed.reduce((s, t) => s + categorySpendingAmount(t, 'uncategorised'), 0n)).toBe(leaf);
  });

  it('a split purchase shows under each of its categories, with only its share counted', () => {
    const costco = txns[9]!;
    const food = categoryWithDescendants('food', categories);
    const household = categoryWithDescendants('household', categories);
    expect(inCategoryScope(costco, food) && inCategoryScope(costco, household)).toBe(true);
    expect(categorySpendingAmount(costco, food)).toBe(6000n);
    expect(categorySpendingAmount(costco, household)).toBe(3000n);
  });

  it('refunds net down and transfers count nothing', () => {
    const groceries = categoryWithDescendants('groceries', categories);
    expect(categorySpendingAmount(txns[7]!, groceries)).toBe(-2499n);
    expect(categorySpendingAmount(txns[13]!, categoryWithDescendants('gas', categories))).toBe(0n);
  });

  it('survives a loop in the tree', () => {
    const loop = [cat('a', 'b'), cat('b', 'a')];
    expect([...categoryWithDescendants('a', loop)].sort()).toEqual(['a', 'b']);
  });
});
