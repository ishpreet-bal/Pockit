import { describe, expect, it, vi } from 'vitest';

const ask = vi.fn();
vi.mock('./service', () => ({ askStructured: (...a: unknown[]) => ask(...a) }));
const { suggestCategories } = await import('./categorize');

describe('category suggestions', () => {
  it('keeps only suggestions for real items and real categories', async () => {
    ask.mockResolvedValue({ ok: true, cached: false, data: { suggestions: [
      { key: 't1', categoryId: 'subs', confidence: 'high', what: 'Claude.ai subscription' },
      { key: 't2', categoryId: 'made-up', confidence: 'high', what: 'x' },
      { key: 'ghost', categoryId: 'subs', confidence: 'high', what: 'x' },
      { key: 't3', categoryId: null, confidence: 'low', what: 'unknown' },
    ] } });
    const r = await suggestCategories({ userId: 'u' }, [
      { key: 't1', text: 'CLAUDE.AI SUBSCRIPTION', amount: 27.9, date: '2026-11-14' },
      { key: 't2', text: 'X', amount: 1, date: '2026-11-14' },
      { key: 't3', text: 'POS 88213', amount: 27, date: '2026-11-14' },
    ], [{ id: 'subs', name: 'Subscriptions', parent: null }]);
    expect(r.ok && r.data.suggestions.map((s) => s.key)).toEqual(['t1', 't3']);
  });
  it('passes through "not configured" untouched', async () => {
    ask.mockResolvedValue({ ok: false, reason: 'not-configured', message: 'x' });
    expect(await suggestCategories({ userId: 'u' }, [], [])).toMatchObject({ ok: false, reason: 'not-configured' });
  });
});
