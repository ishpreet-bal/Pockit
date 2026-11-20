import 'server-only';
import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { env } from '@/lib/env';
import { checkRateLimit } from '@/lib/auth/rate-limit';
import { hasAiConsent } from './consent';

/**
 * The one way Pockit asks Claude a small structured question: "is this a
 * subscription?", "which category fits this purchase?", "what is this charge?".
 *
 * Where AI is allowed, and where it isn't (docs/AUDIT-2026-11.md):
 *   - It interprets: merchant names, whether something repeats, what a charge is.
 *   - It never computes a total, never decides a duplicate or which account is
 *     which, and never changes a record. Everything it says is a suggestion the
 *     person sees and accepts, or doesn't.
 *
 * Every call here:
 *   - runs on the server only; the key is ANTHROPIC_API_KEY and never leaves it;
 *   - needs the person's yes for this AI company (lib/ai/consent.ts);
 *   - sends only what the question needs, with card and account numbers, emails
 *     and phone numbers removed (redact), and never a name or an email of the person;
 *   - is capped per person per day (AI_DAILY_LIMIT, default 60) and cached, so a
 *     screen opened twice doesn't pay twice;
 *   - is validated against a schema, and anything that doesn't fit is dropped;
 *   - retries what's worth retrying (the SDK: 429, 5xx, network), with a timeout,
 *     and fails quietly to "no suggestion" rather than an error screen.
 *
 * Without a key every call answers { ok: false, reason: 'not-configured' } and the
 * app simply shows no AI suggestions. Nothing else depends on it.
 */

/** The current Opus. Override with AI_MODEL; classification runs at low effort. */
export const DEFAULT_MODEL = 'claude-opus-5-5';

export type AiOutcome<T> =
  | { ok: true; data: T; cached: boolean }
  | { ok: false; reason: 'not-configured' | 'no-consent' | 'limit' | 'refused' | 'invalid' | 'unavailable'; message: string };

/** Whether Claude is set up for these calls (a key, and Anthropic chosen or left on auto). */
export function aiConfigured(): boolean {
  if (!env.ANTHROPIC_API_KEY) return false;
  return env.AI_PROVIDER === 'anthropic' || env.AI_PROVIDER === 'auto';
}

let client: Anthropic | null = null;
function anthropic(): Anthropic {
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 2, timeout: 45_000 });
  return client;
}

/** Card and account numbers, emails and phone numbers: never needed to answer, never sent. */
export function redact(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\+?\d[\d\s().-]{8,}\d/g, (m) => (m.replace(/\D/g, '').length >= 9 ? '[number]' : m))
    .replace(/\b\d{5,}\b/g, '[number]');
}

const CACHE_MS = 24 * 3_600_000;
const cache = new Map<string, { at: number; data: unknown }>();
function remember(key: string, data: unknown) {
  if (cache.size > 1000) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), data });
}

const RULES = [
  'You help Pockit, a personal budgeting app, read bank transactions.',
  'Answer only from the data given. If it does not say, answer "unsure"; never guess a fact.',
  'Never calculate totals or balances, never invent merchants, amounts or dates.',
  'Keep every reason under 20 words, in plain English, no jargon.',
].join('\n');

/**
 * Ask one structured question. `input` is sent as JSON after `redact` has run over
 * every string in it; `schema` is what the answer must look like.
 */
export async function askStructured<S extends z.ZodType>(
  who: { userId: string },
  task: { name: string; instructions: string; input: unknown; schema: S; maxTokens?: number },
): Promise<AiOutcome<z.infer<S>>> {
  if (!aiConfigured()) return { ok: false, reason: 'not-configured', message: 'AI suggestions aren’t switched on.' };
  if (!(await hasAiConsent(who.userId))) return { ok: false, reason: 'no-consent', message: 'Allow Pock to use Anthropic first.' };

  const input = JSON.stringify(task.input, (_k, v) => (typeof v === 'string' ? redact(v) : v));
  const key = createHash('sha256').update(`${who.userId}\n${task.name}\n${input}`).digest('hex');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, data: hit.data as z.infer<S>, cached: true };

  const limit = await checkRateLimit(`ai:${who.userId}`, env.AI_DAILY_LIMIT ?? 60, 24 * 60 * 60);
  if (!limit.allowed) return { ok: false, reason: 'limit', message: 'That’s all the AI suggestions for today. They’re back tomorrow.' };

  const started = Date.now();
  try {
    const msg = await anthropic().beta.messages.parse({
      model: env.AI_MODEL ?? DEFAULT_MODEL,
      max_tokens: task.maxTokens ?? 4000,
      // The fixed rules and the task's instructions are the same on every call: cached.
      system: [{ type: 'text', text: `${RULES}\n\n${task.instructions}`, cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: input }],
      output_config: { effort: 'low', format: betaZodOutputFormat(task.schema) },
      // If the model declines, the request is re-run on a fallback model in the same call.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    });
    console.info(`[ai] ${task.name} ${msg.model} in=${msg.usage.input_tokens} out=${msg.usage.output_tokens} cached=${msg.usage.cache_read_input_tokens ?? 0} ${Date.now() - started}ms`);
    if (msg.stop_reason === 'refusal') return { ok: false, reason: 'refused', message: 'No suggestion for this one.' };
    if (msg.stop_reason === 'max_tokens') return { ok: false, reason: 'invalid', message: 'No suggestion for this one.' };
    // Checked again here: an answer that doesn't fit the schema is never used.
    const parsed = task.schema.safeParse(msg.parsed_output);
    if (!parsed.success) return { ok: false, reason: 'invalid', message: 'No suggestion for this one.' };
    remember(key, parsed.data);
    return { ok: true, data: parsed.data, cached: false };
  } catch (e) {
    console.warn(`[ai] ${task.name} failed: ${e instanceof Anthropic.APIError ? `${e.status} ${e.message}` : e instanceof Error ? e.message : 'unknown'}`);
    return { ok: false, reason: 'unavailable', message: 'AI suggestions aren’t available right now.' };
  }
}

/** For tests. */
export function resetAiService(): void { client = null; cache.clear(); }
