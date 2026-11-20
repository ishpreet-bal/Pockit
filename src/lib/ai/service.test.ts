import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const env: Record<string, unknown> = {};
vi.mock('@/lib/env', () => ({ env: new Proxy({}, { get: (_t, k: string) => env[k] }) }));
let consent = true;
vi.mock('./consent', () => ({ hasAiConsent: async () => consent }));
let allowed = true;
vi.mock('@/lib/auth/rate-limit', () => ({ checkRateLimit: async () => ({ allowed }) }));
const parse = vi.fn();
vi.mock('@anthropic-ai/sdk', () => {
  class APIError extends Error { status = 500; }
  class Anthropic { static APIError = APIError; beta = { messages: { parse } }; }
  return { default: Anthropic };
});

const { askStructured, redact, resetAiService } = await import('./service');
const schema = z.object({ kind: z.enum(['subscription', 'unsure']), reason: z.string() });
const task = { name: 't', instructions: 'x', input: { merchant: 'CLAUDE.AI SUBSCRIPTION card 4520881234567890' }, schema };
const reply = (parsed_output: unknown, stop_reason = 'end_turn') => ({ model: 'claude-opus-5-5', stop_reason, parsed_output, usage: { input_tokens: 10, output_tokens: 5 } });

describe('the AI service', () => {
  beforeEach(() => {
    for (const k of Object.keys(env)) delete env[k];
    env.ANTHROPIC_API_KEY = 'sk-test'; env.AI_PROVIDER = 'auto';
    consent = true; allowed = true; parse.mockReset(); resetAiService();
  });

  it('without a key it answers "not configured" and calls nothing', async () => {
    delete env.ANTHROPIC_API_KEY;
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: false, reason: 'not-configured' });
    expect(parse).not.toHaveBeenCalled();
  });

  it('never sends anything without the person’s yes', async () => {
    consent = false;
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: false, reason: 'no-consent' });
    expect(parse).not.toHaveBeenCalled();
  });

  it('respects the daily limit', async () => {
    allowed = false;
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: false, reason: 'limit' });
  });

  it('returns a validated answer, removes card numbers before sending, and caches', async () => {
    parse.mockResolvedValue(reply({ kind: 'subscription', reason: 'Monthly charge from Claude' }));
    const a = await askStructured({ userId: 'u' }, task);
    expect(a).toEqual({ ok: true, data: { kind: 'subscription', reason: 'Monthly charge from Claude' }, cached: false });
    const sent = parse.mock.calls[0]![0];
    expect(JSON.stringify(sent.messages)).not.toContain('4520881234567890');
    expect(sent.model).toBe('claude-opus-5-5');
    expect(sent.output_config.effort).toBe('low');
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: true, cached: true });
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it('an answer that doesn’t fit the schema is never used', async () => {
    parse.mockResolvedValue(reply({ kind: 'definitely', reason: 1 }));
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('a refusal or an outage is "no suggestion", not an error', async () => {
    parse.mockResolvedValueOnce(reply(null, 'refusal'));
    expect(await askStructured({ userId: 'u' }, task)).toMatchObject({ ok: false, reason: 'refused' });
    parse.mockRejectedValueOnce(new Error('socket hang up'));
    expect(await askStructured({ userId: 'u2' }, task)).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('redacts numbers and emails, and leaves ordinary words', () => {
    expect(redact('AMEX 4520 8812 3456 7890 ref 993812 to bob@example.com, call 416-555-0199')).toBe('AMEX [number] ref [number] to [email], call [number]');
    expect(redact('TIM HORTONS #4412')).toBe('TIM HORTONS #4412');
  });
});
