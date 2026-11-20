import 'server-only';
import { z } from 'zod';
import { askStructured, type AiOutcome } from './service';

/**
 * Suggest a category for purchases Pockit couldn't place. Suggestions only: each one
 * is shown with its reason, and nothing changes until the person accepts it. A
 * suggestion naming a category that isn't in the person's own list is dropped.
 */
const suggestions = z.object({
  suggestions: z.array(z.object({
    key: z.string(),
    /** One of the ids given, or null when nothing fits. */
    categoryId: z.string().nullable(),
    confidence: z.enum(['high', 'medium', 'low']),
    /** What the merchant is, in a few words: "Claude.ai, an AI software subscription". */
    what: z.string().max(80),
  })).max(60),
});
export type CategorySuggestions = z.infer<typeof suggestions>;

const INSTRUCTIONS = `Each item is a purchase from a bank statement. Choose the best category for it from the categories given, by id.
Prefer the most specific category that fits (a sub-category over its parent).
Use null when none fits or the text doesn't say what was bought. Never invent an id.
confidence: high when the merchant is clearly identifiable, medium when likely, low when guessing.
"what" says plainly what the merchant is.`;

export async function suggestCategories(
  who: { userId: string },
  items: { key: string; text: string; amount: number; date: string }[],
  categories: { id: string; name: string; parent: string | null }[],
): Promise<AiOutcome<CategorySuggestions>> {
  const r = await askStructured(who, {
    name: 'categorize',
    instructions: INSTRUCTIONS,
    input: { categories, items: items.slice(0, 60) },
    schema: suggestions,
    maxTokens: 6000,
  });
  if (!r.ok) return r;
  const known = new Set(categories.map((c) => c.id));
  const keys = new Set(items.map((i) => i.key));
  return { ...r, data: { suggestions: r.data.suggestions.filter((s) => keys.has(s.key) && (s.categoryId === null || known.has(s.categoryId))) } };
}
