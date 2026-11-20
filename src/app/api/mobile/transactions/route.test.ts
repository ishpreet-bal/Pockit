import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

vi.mock('@/lib/auth/api', () => ({ requireAuthApi: async () => ({
  user: { id: 'user', timezone: 'America/Toronto' },
  workspace: { id: 'workspace', baseCurrency: 'CAD' },
}) }));
const fixture: { txns: unknown[]; categories: unknown[] } = { txns: [], categories: [] };
vi.mock('@/lib/data/repository', () => ({ WorkspaceRepo: class {
  async listTransactions() { return fixture.txns; }
  async listCategories() { return fixture.categories; }
  async listAccounts() { return [{ id: 'card', name: 'Visa', normalBalance: 'credit', isActive: true, type: 'credit_card', currency: 'CAD' }]; }
} }));
vi.mock('@/lib/data/cost-shares', () => ({ listShares: async () => [] }));
vi.mock('@/lib/ai/service', () => ({ aiConfigured: () => false }));

describe('mobile transaction month selection', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-03-01T02:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('defaults to the user’s month rather than the server’s month', async () => {
    const response = await GET(new Request('http://localhost/api/mobile/transactions'));
    expect((await response.json()).month).toBe('2026-02');
  });

  it.each(['2026-00', '2026-13', '0000-01', 'not-a-month'])('handles invalid month %s without a database error', async (month) => {
    const response = await GET(new Request(`http://localhost/api/mobile/transactions?month=${month}`));
    expect(response.status).toBe(200);
    expect((await response.json()).month).toBe('2026-02');
  });

  it('keeps an explicitly chosen valid month', async () => {
    const response = await GET(new Request('http://localhost/api/mobile/transactions?month=2024-02'));
    expect((await response.json()).month).toBe('2024-02');
  });
});

describe('a category view matches its Spending figure', () => {
  const c = (id: string, parentId: string | null, name: string) => ({ id, parentId, name, slug: id, kind: 'expense', icon: null });
  const t = (id: string, categoryId: string | null, minor: number, type = 'expense', extra = {}) => ({
    id, accountId: 'card', postedDate: '2026-02-10', description: id, merchantName: null, merchantId: null,
    amountMinor: BigInt(minor), baseAmountMinor: BigInt(minor), currency: 'CAD', type, categoryId, businessClassification: 'personal',
    isRecurring: false, recurringSeriesId: null, transferGroupId: null, offsetsTransactionId: null, ...extra,
  });
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-02-20T17:00:00Z'));
    fixture.categories = [c('fin', null, 'Financial'), c('fees', 'fin', 'Bank fees'), c('int', 'fin', 'Interest'), c('food', null, 'Food')];
    fixture.txns = [
      t('fee', 'fees', 1299), t('interest', 'int', 701), t('lunch', 'food', 1500),
      t('split', null, 1000, 'expense', { splits: [{ categoryId: 'fees', businessClassification: 'personal', amountMinor: 400n }, { categoryId: 'food', businessClassification: 'personal', amountMinor: 600n }] }),
    ];
  });
  afterEach(() => { vi.useRealTimers(); fixture.txns = []; fixture.categories = []; });

  it('a parent category lists the purchases in its sub-categories, and totals them', async () => {
    const res = await (await GET(new Request('http://localhost/api/mobile/transactions?from=2026-02-01&to=2026-02-20&category=fin'))).json();
    expect(res.transactions.map((x: { id: string }) => x.id).sort()).toEqual(['fee', 'interest', 'split']);
    expect(res.totals.categoryMinor).toBe(1299 + 701 + 400);
    expect(res.scope).toEqual(['Financial', 'Bank fees', 'Interest']);
  });

  it('no category filter keeps the old shape', async () => {
    const res = await (await GET(new Request('http://localhost/api/mobile/transactions?from=2026-02-01&to=2026-02-20'))).json();
    expect(res.transactions).toHaveLength(4);
    expect(res.totals.categoryMinor).toBeNull();
  });
});
