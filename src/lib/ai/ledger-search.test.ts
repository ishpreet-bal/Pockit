import { describe, expect, it } from 'vitest';
import { searchTransactions, summarizeSearch, type SearchRow } from './ledger-search';
import { buildActionTools } from './actions';

let n = 0;
const row = (name: string, dollars: number, over: Partial<SearchRow> = {}): SearchRow => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, date: '2026-11-10', name, bankText: name.toUpperCase(),
  amountMinor: Math.round(dollars * 100), incoming: false, type: 'expense', categoryId: null, categoryName: null, accountName: 'Visa', ...over,
});
const rows = [
  row('Magna Electronics Cafeteria', 4.5), row('Magna Electronics Cafeteria', 3.25), row('Magna Electronics Cafeteria', 4.99),
  row('Magna Electronics Cafeteria', 5), row('Magna Electronics Cafeteria', 12.4), row('Magna Electronics', 2500, { type: 'income', incoming: true }),
  row('Tim Hortons', 4.85),
];
const cats = [{ id: '10000000-0000-4000-8000-000000000001', name: 'Food', kind: 'expense', parentId: null }, { id: '10000000-0000-4000-8000-000000000002', name: 'Groceries', kind: 'expense', parentId: '10000000-0000-4000-8000-000000000001' }];

describe('finding transactions for Pock', () => {
  it('"Magna electronic expenses under $5": partial words, strictly under, spending only', () => {
    const r = searchTransactions(rows, { text: 'magna electronic', amountUnder: 5 }, () => null);
    expect(r.rows.map((x) => x.amountMinor)).toEqual([450, 325, 499]);
  });
  it('"$5 or less" includes $5', () => {
    expect(searchTransactions(rows, { text: 'magna', amountAtMost: 5 }, () => null).rows).toHaveLength(4);
  });
  it('pay from the same company is not swept in unless asked', () => {
    expect(searchTransactions(rows, { text: 'magna', kind: 'any' }, () => null).rows).toHaveLength(6);
  });
  it('an unknown category is an error, not an empty answer', () => {
    expect(searchTransactions(rows, { category: 'Snacks' }, () => null).error).toMatch(/no category/);
  });
  it('summarises names and totals', () => {
    const s = summarizeSearch(searchTransactions(rows, { text: 'magna', amountUnder: 5 }, () => null).rows);
    expect(s).toMatchObject({ count: 3, netSpentDollars: 12.74, names: [{ name: 'Magna Electronics Cafeteria', count: 3 }] });
  });
});

describe('Pock proposing a bulk change', () => {
  const { tools, proposals } = buildActionTools({ today: '2026-11-20', currency: 'CAD', categories: cats, accounts: [{ id: '20000000-0000-4000-8000-000000000001', name: 'Visa', type: 'credit_card' }], ledger: rows });
  const tool = (name: string) => tools.find((t) => t.name === name)!;
  it('proposes exactly what it found, as a card; nothing changes yet', async () => {
    const r = await tool('propose_recategorize').run({ text: 'magna electronic', amountUnder: 5, toCategory: 'food' }) as { proposed?: boolean };
    expect(r.proposed).toBe(true);
    expect(proposals[0]).toMatchObject({ kind: 'recategorize', title: 'Move 3 to Food', params: { categoryName: 'Food', rulePattern: null } });
    expect((proposals[0]!.params.transactionIds as string[])).toHaveLength(3);
  });
  it('refuses to touch everything at once', async () => {
    expect(await tool('propose_recategorize').run({ toCategory: 'Food' })).toMatchObject({ error: expect.stringMatching(/Too broad/) });
  });
  it('asks when the category does not exist', async () => {
    expect(await tool('propose_recategorize').run({ text: 'magna', toCategory: 'Lunches' })).toMatchObject({ error: expect.stringMatching(/Ask which/) });
  });
  it('remembers for the future only for a whole merchant', async () => {
    await tool('propose_recategorize').run({ text: 'tim hortons', toCategory: 'Groceries', rememberForMerchant: true });
    expect(proposals.at(-1)!.params.rulePattern).toBe('tim hortons');
  });
});
