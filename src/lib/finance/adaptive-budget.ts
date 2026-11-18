/**
 * The adaptive budget: what's left for everyday spending once the month's fixed
 * costs and savings are taken care of, and a sensible split of it.
 *
 *   flexible = expected income − bills − debt payments − savings
 *
 * Savings is the larger of the monthly savings target and what goals already
 * commit: goal contributions are part of the target, never added on top of it.
 * (A $800 target with $600 going to goals is $800 saved, $200 of it not yet
 * assigned to a goal; goals worth $900 against a $800 target save $900.)
 *
 * The split follows the person's own spending where there's enough of it, blended
 * with typical shares so a category they haven't used yet still gets a little,
 * and falls back to typical shares for someone new. Amounts are whole dollars,
 * rounded to $5, and always add up to exactly the flexible total.
 */

export interface FlexCategory {
  id: string;
  name: string;
  slug: string | null;
  /** Average monthly spend over recent full months, in minor units (0 if none). */
  historyMinor: number;
}

export interface BudgetPlanInput {
  incomeMinor: number;
  billsMinor: number;
  debtMinor: number;
  /** What goals (and any saving transfers) commit each month. */
  goalsMinor: number;
  /** The monthly savings target, if set. */
  savingsTargetMinor: number | null;
  categories: FlexCategory[];
}

export interface BudgetPlan {
  incomeMinor: number;
  fixedMinor: number;
  billsMinor: number;
  debtMinor: number;
  savingsMinor: number;
  savingsTargetMinor: number | null;
  goalsMinor: number;
  /** Target money not yet given to a goal. */
  unassignedSavingsMinor: number;
  /** Goals committing more than the target. */
  goalsOverTargetMinor: number;
  /** What's left for everyday spending (never below zero). */
  flexibleMinor: number;
  /** How far fixed costs and savings exceed income (0 when they fit). */
  shortfallMinor: number;
  /** "history" when the split follows the person's spending, "typical" otherwise. */
  basis: 'history' | 'typical';
  suggestions: { categoryId: string; amountMinor: number }[];
}

/** Typical shares of everyday spending, by category. Anything else gets a small share. */
export const TYPICAL_SHARE: Record<string, number> = {
  food: 0.34,
  transportation: 0.16,
  shopping: 0.13,
  entertainment: 0.1,
  health: 0.08,
  education: 0.03,
  other: 0.1,
  miscellaneous: 0.1,
};
const OTHER_SHARE = 0.05;
/** Enough recent spending to trust its shape (in minor units, per month). */
const HISTORY_MIN = 10_000;
const STEP = 500; // $5

export function planBudget(input: BudgetPlanInput): BudgetPlan {
  const target = input.savingsTargetMinor !== null && input.savingsTargetMinor >= 0 ? input.savingsTargetMinor : null;
  const goals = Math.max(0, input.goalsMinor);
  const savings = Math.max(target ?? 0, goals);
  const fixed = Math.max(0, input.billsMinor) + Math.max(0, input.debtMinor);
  const left = input.incomeMinor - fixed - savings;
  const flexible = Math.max(0, left);
  const totalHistory = input.categories.reduce((t, c) => t + Math.max(0, c.historyMinor), 0);
  const basis: BudgetPlan['basis'] = totalHistory >= HISTORY_MIN ? 'history' : 'typical';
  return {
    incomeMinor: input.incomeMinor,
    fixedMinor: fixed,
    billsMinor: Math.max(0, input.billsMinor),
    debtMinor: Math.max(0, input.debtMinor),
    savingsMinor: savings,
    savingsTargetMinor: target,
    goalsMinor: goals,
    unassignedSavingsMinor: target !== null ? Math.max(0, target - goals) : 0,
    goalsOverTargetMinor: target !== null ? Math.max(0, goals - target) : 0,
    flexibleMinor: flexible,
    shortfallMinor: Math.max(0, -left),
    basis,
    suggestions: split(flexible, input.categories, basis === 'history' ? totalHistory : 0),
  };
}

/** Weights per category: their own spending blended with typical shares, or typical alone. */
export function weights(categories: FlexCategory[], totalHistory: number): Map<string, number> {
  const typical = new Map(categories.map((c) => [c.id, TYPICAL_SHARE[c.slug ?? ''] ?? OTHER_SHARE]));
  const tSum = [...typical.values()].reduce((t, x) => t + x, 0) || 1;
  const out = new Map<string, number>();
  for (const c of categories) {
    const t = typical.get(c.id)! / tSum;
    const h = totalHistory > 0 ? Math.max(0, c.historyMinor) / totalHistory : 0;
    out.set(c.id, totalHistory > 0 ? 0.75 * h + 0.25 * t : t);
  }
  return out;
}

/** Splits `total` by weight in $5 steps; the rounding remainder goes to the biggest share. */
export function split(total: number, categories: FlexCategory[], totalHistory: number): { categoryId: string; amountMinor: number }[] {
  if (!categories.length) return [];
  const w = weights(categories, totalHistory);
  const rows = categories.map((c) => ({ categoryId: c.id, amountMinor: Math.floor((total * w.get(c.id)!) / STEP) * STEP }));
  const rest = total - rows.reduce((t, r) => t + r.amountMinor, 0);
  const biggest = rows.reduce((a, b) => (b.amountMinor > a.amountMinor ? b : a), rows[0]!);
  biggest.amountMinor += rest;
  return rows;
}

/**
 * Keeps someone's own choices when the total changes (a new savings target):
 * each category keeps its share of the plan, scaled to the new total, in $5
 * steps, and the total comes out exact.
 */
export function rescale(lines: { categoryId: string; amountMinor: number }[], total: number): { categoryId: string; amountMinor: number }[] {
  const was = lines.reduce((t, l) => t + Math.max(0, l.amountMinor), 0);
  if (!lines.length) return [];
  if (was <= 0) return lines.map((l, i) => ({ categoryId: l.categoryId, amountMinor: i === 0 ? Math.max(0, total) : 0 }));
  const rows = lines.map((l) => ({ categoryId: l.categoryId, amountMinor: Math.floor((Math.max(0, total) * Math.max(0, l.amountMinor)) / was / STEP) * STEP }));
  const rest = Math.max(0, total) - rows.reduce((t, r) => t + r.amountMinor, 0);
  const biggest = rows.reduce((a, b) => (b.amountMinor > a.amountMinor ? b : a), rows[0]!);
  biggest.amountMinor += rest;
  return rows;
}
