import { beforeEach, describe, expect, it, vi } from 'vitest';

const create = vi.fn();
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create }; } }));

const { AnthropicProvider } = await import('./anthropic');
const { MAX_EXTRACTION_CHARS } = await import('./types');

const reply = (stop_reason: string) => ({
  stop_reason, usage: { input_tokens: 1, output_tokens: 1 },
  content: [{ type: 'tool_use', id: 't', name: 'record_transactions', input: { transactions: [] } }],
});
const read = (content = 'a statement') => new AnthropicProvider('sk-test').extractTransactions({ kind: 'text', content, filename: 'a.txt', currencyHint: 'CAD' } as never);

describe('reading a statement', () => {
  beforeEach(() => create.mockReset());

  it('takes a finished reply', async () => {
    create.mockResolvedValue(reply('tool_use'));
    expect((await read()).data.transactions).toEqual([]);
  });

  it('refuses a reply that was cut off, even when what arrived fits the schema', async () => {
    create.mockResolvedValue(reply('max_tokens'));
    await expect(read()).rejects.toThrow(/too long/);
  });

  it('refuses a file it would have to cut, without sending it', async () => {
    await expect(read('x'.repeat(MAX_EXTRACTION_CHARS + 1))).rejects.toThrow(/too long/);
    expect(create).not.toHaveBeenCalled();
  });
});
