import 'server-only';
import { z } from 'zod';
import { askStructured, type AiOutcome } from './service';

/**
 * "Is this really recurring, and what is it?" for lines Pockit found in a bank
 * history. The answer is a note shown beside the line; the person still decides
 * (Confirm, Not recurring, It ended). Pockit's own detection, its totals and the
 * records are never changed by it.
 */
export const recurringVerdicts = z.object({
  verdicts: z.array(z.object({
    key: z.string(),
    kind: z.enum(['subscription', 'bill', 'card_fee', 'instalment', 'transfer', 'not_recurring', 'unsure']),
    /** What it most likely is, in a few words: "Amex Cobalt monthly card fee". */
    what: z.string().max(80),
    reason: z.string().max(160),
  })).max(40),
});
export type RecurringVerdicts = z.infer<typeof recurringVerdicts>;

export interface RecurringItem {
  key: string;
  name: string;
  /** Latest charges, as the bank wrote them. Amounts in dollars, money out positive. */
  charges: { date: string; amount: number; bankText: string }[];
}

const INSTRUCTIONS = `For each item, say whether it is a recurring charge and what it is.
kinds:
- subscription: a service billed on a schedule (streaming, software, memberships).
- bill: a utility, phone, insurance, rent or loan payment billed on a schedule.
- card_fee: a credit card's own fee (monthly or annual card fee, instalment plan fee).
- instalment: a repayment of an earlier purchase split into parts (it is not new spending).
- transfer: money moved between the person's own accounts or to a card.
- not_recurring: the charges are unrelated one-off purchases at the same shop.
- unsure: the data does not say.
"what" names it plainly (the service or company and what it is). "reason" says which part of the data shows it.
Return one verdict per item key, in the same order.`;

export async function checkRecurring(who: { userId: string }, items: RecurringItem[]): Promise<AiOutcome<RecurringVerdicts>> {
  return askStructured(who, {
    name: 'recurring-check',
    instructions: INSTRUCTIONS,
    input: { items: items.slice(0, 40) },
    schema: recurringVerdicts,
  });
}
