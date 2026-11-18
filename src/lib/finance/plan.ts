/**
 * The monthly plan and the spending allowance built from it.
 *
 * Two different questions, kept apart on purpose:
 *
 *  - The PLAN is monthly and intentional: income − bills − debt payments −
 *    planned category spending − savings (split across goals) = money that is
 *    free for everything else. Changing a savings allocation changes this at once.
 *
 *  - The ALLOWANCE is "right now": the money actually in spending accounts, minus
 *    what is owed on cards, minus bills before payday, minus savings still to put
 *    aside this month, minus category budgets not yet spent. It is an estimate
 *    built from real balances, never presented as bank money.
 *
 * Pure: amounts are integer minor units (cents), dates are YYYY-MM-DD.
 */

const DAYS_PER_MONTH = 365.25 / 12;
const total = (xs: number[]) => xs.reduce((t, x) => t + x, 0);

export interface RecurringLine {
  name: string;
  categoryId?: string | null;
  amountMinor: number;
  /** Days between occurrences (7 weekly, 14 biweekly, ~30.4 monthly…). */
  intervalDays: number;
  /** The named cadence when there is one: a monthly bill is exactly one a month, whatever the gaps were. */
  cadence?: string;
  kind: 'income' | 'bill' | 'debt' | 'saving';
}

export interface BudgetLine {
  categoryId: string; name: string; planMinor: number; spentMinor: number;
  /** Monthly bills already counted in this category (rent in Housing): not counted twice. */
  coveredMinor?: number;
}

/** A budget's share of the plan once the bills in its category are taken out. */
const beyondBills = (b: BudgetLine) => Math.max(0, b.planMinor - Math.max(0, b.coveredMinor ?? 0));

export interface GoalLine {
  id: string;
  name: string;
  /** What the person set aside for this goal each month (0 = nothing planned). */
  monthlyMinor: number;
  /** Put toward the goal so far this calendar month. */
  contributedThisMonthMinor: number;
  paused: boolean;
}

/** An amount that repeats every `intervalDays`, as a monthly figure. */
export function perMonth(amountMinor: number, intervalDays: number): number {
  if (!(intervalDays > 0)) return amountMinor;
  return Math.round(Math.abs(amountMinor) * (DAYS_PER_MONTH / intervalDays));
}

const PER_MONTH: Record<string, { perMonth: number; days: number }> = {
  weekly: { perMonth: 52 / 12, days: 7 },
  biweekly: { perMonth: 26 / 12, days: 14 },
  semimonthly: { perMonth: 2, days: 15.2 },
  monthly: { perMonth: 1, days: DAYS_PER_MONTH },
  quarterly: { perMonth: 1 / 3, days: DAYS_PER_MONTH * 3 },
  annual: { perMonth: 1 / 12, days: 365.25 },
};

/**
 * A recurring amount as a monthly figure. A named cadence wins: $100 sent every
 * month is $100 a month even when the gaps between payments were 28 or 35 days
 * (which, divided out by the gap, used to show $87). "Every 2 months" still halves.
 */
export function lineMonthly(r: Pick<RecurringLine, 'amountMinor' | 'intervalDays' | 'cadence'>): number {
  const c = r.cadence ? PER_MONTH[r.cadence] : undefined;
  if (!c) return perMonth(r.amountMinor, r.intervalDays);
  const every = r.intervalDays > 0 ? Math.max(1, Math.round(r.intervalDays / c.days)) : 1;
  return Math.round((Math.abs(r.amountMinor) * c.perMonth) / every);
}

export interface MonthlyPlan {
  incomeMinor: number;
  billsMinor: number;
  debtMinor: number;
  budgetsMinor: number;
  /**
   * Savings for the month: the larger of the savings target and what goals and
   * saving schedules commit (goal contributions count toward the target).
   */
  savingsMinor: number;
  /** The target, when one is set. */
  savingsTargetMinor: number | null;
  /** Part of the target not yet given to a goal. */
  unassignedSavingsMinor: number;
  /** What's left for everything unplanned. Negative means the plan spends more than comes in. */
  freeMinor: number;
  income: { name: string; monthlyMinor: number }[];
  bills: { name: string; monthlyMinor: number; kind: 'bill' | 'debt' | 'saving' }[];
  goals: { id: string; name: string; monthlyMinor: number; paused: boolean }[];
}

export function monthlyPlan(input: { recurring: RecurringLine[]; budgets: BudgetLine[]; goals: GoalLine[]; savingsTargetMinor?: number | null }): MonthlyPlan {
  const income = input.recurring.filter((r) => r.kind === 'income').map((r) => ({ name: r.name, monthlyMinor: lineMonthly(r) }));
  const bills = input.recurring.filter((r) => r.kind !== 'income').map((r) => ({ name: r.name, monthlyMinor: lineMonthly(r), kind: r.kind as 'bill' | 'debt' | 'saving' }));
  const goals = input.goals.map((g) => ({ id: g.id, name: g.name, monthlyMinor: g.paused ? 0 : Math.max(0, g.monthlyMinor), paused: g.paused }));
  const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
  const incomeMinor = sum(income.map((i) => i.monthlyMinor));
  const billsMinor = sum(bills.filter((b) => b.kind === 'bill').map((b) => b.monthlyMinor));
  const debtMinor = sum(bills.filter((b) => b.kind === 'debt').map((b) => b.monthlyMinor));
  const budgetsMinor = sum(input.budgets.map(beyondBills));
  const committed = sum(goals.map((g) => g.monthlyMinor)) + sum(bills.filter((b) => b.kind === 'saving').map((b) => b.monthlyMinor));
  const target = input.savingsTargetMinor ?? null;
  const savingsMinor = Math.max(committed, target ?? 0);
  return {
    incomeMinor, billsMinor, debtMinor, budgetsMinor, savingsMinor,
    savingsTargetMinor: target, unassignedSavingsMinor: target !== null ? Math.max(0, target - committed) : 0,
    freeMinor: incomeMinor - billsMinor - debtMinor - budgetsMinor - savingsMinor,
    income, bills, goals,
  };
}

export interface AllowanceLine {
  key: 'bank' | 'cards' | 'bills' | 'savings' | 'planned' | 'available';
  label: string;
  minor: number;
}

export interface Allowance {
  /** What's left after everything spoken for: an estimate, not a balance. */
  availableMinor: number;
  bankMinor: number;
  cardsMinor: number;
  billsMinor: number;
  savingsLeftMinor: number;
  plannedLeftMinor: number;
  lines: AllowanceLine[];
}

/**
 * Right now: spending money, less cards owed, bills before payday, savings still to
 * put aside this month, and category budgets not yet spent. Paused goals and goals
 * already funded this month take nothing.
 */
export function allowance(input: {
  bankMinor: number; cardsMinor: number; billsBeforePaydayMinor: number;
  goals: GoalLine[]; budgets: BudgetLine[]; payday: string | null;
}): Allowance {
  const savingsLeftMinor = input.goals.filter((g) => !g.paused)
    .reduce((t, g) => t + Math.max(0, g.monthlyMinor - Math.max(0, g.contributedThisMonthMinor)), 0);
  // Bills in a category are already taken off on their own line: a budget only keeps
  // what's beyond them (whichever is larger, the bills or what's been spent so far).
  const plannedLeftMinor = input.budgets.reduce((t, b) => t + Math.max(0, b.planMinor - Math.max(0, b.spentMinor, b.coveredMinor ?? 0)), 0);
  const billsMinor = Math.max(0, input.billsBeforePaydayMinor);
  const cardsMinor = Math.max(0, input.cardsMinor);
  const availableMinor = input.bankMinor - cardsMinor - billsMinor - savingsLeftMinor - plannedLeftMinor;
  return {
    availableMinor, bankMinor: input.bankMinor, cardsMinor, billsMinor, savingsLeftMinor, plannedLeftMinor,
    lines: [
      { key: 'bank', label: 'In your spending accounts', minor: input.bankMinor },
      { key: 'cards', label: 'Owed on credit cards', minor: -cardsMinor },
      { key: 'bills', label: input.payday ? 'Bills before payday' : 'Bills left this month', minor: -billsMinor },
      { key: 'savings', label: 'Savings still to put aside', minor: -savingsLeftMinor },
      { key: 'planned', label: 'Budgets not spent yet', minor: -plannedLeftMinor },
      { key: 'available', label: 'Available to spend', minor: availableMinor },
    ],
  };
}

/**
 * When a goal finishes at its monthly amount: the month it gets there, or null
 * when nothing is planned for it (or it's already there).
 */
export function projectedFinish(today: string, remainingMinor: number, monthlyMinor: number): string | null {
  if (remainingMinor <= 0 || monthlyMinor <= 0) return null;
  const months = Math.ceil(remainingMinor / monthlyMinor);
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 7);
}

/* ------------------------------------------------------------------ */
/* Next month, from what's actually scheduled                          */
/* ------------------------------------------------------------------ */

/** A dated money movement expected next month (from a schedule you set, or your bank history). */
export interface NextOccurrence {
  name: string; date: string; amountMinor: number;
  kind: 'income' | 'bill' | 'debt' | 'saving';
  /** 'you' when you set it up, 'bank' when Pockit found the pattern in your transactions. */
  source: 'you' | 'bank';
}
export interface NextMonthLine {
  key: 'income' | 'bills' | 'debt' | 'budgets' | 'savings';
  label: string;
  minor: number;
  items: { name: string; minor: number; date?: string; note?: string }[];
}
export interface NextMonthPlan {
  month: string;
  lines: NextMonthLine[];
  freeMinor: number;
  /** Card payments due next month. Not taken off again: they're paid with money you
   *  already have, and Available to spend has already set that money aside. */
  cardPaymentsMinor: number;
  /** What Pockit doesn't know yet, so the figure isn't presented as more certain than it is. */
  missing: ('payday' | 'budgets')[];
}

/**
 * Next calendar month, built only from things that are actually scheduled or planned:
 * paydays that fall in that month (not a monthly average), the bills that fall in it,
 * your category budgets, and your savings plan. Card purchases already made are NOT
 * subtracted again — their money is already set aside in Available to spend.
 */
export function nextMonthPlan(input: {
  month: string;
  occurrences: readonly NextOccurrence[];
  budgets: readonly BudgetLine[];
  goals: readonly GoalLine[];
  cardPaymentsMinor: number;
}): NextMonthPlan {
  const of = (k: NextOccurrence['kind']) => input.occurrences.filter((o) => o.kind === k).sort((a, b) => a.date.localeCompare(b.date));
  const asItems = (list: NextOccurrence[]) => list.map((o) => ({ name: o.name, minor: o.amountMinor, date: o.date, note: o.source === 'bank' ? 'From your bank history' : 'You set this up' }));
  const income = of('income'), bills = of('bill'), debt = of('debt'), saving = of('saving');
  const budgetItems = input.budgets.filter((b) => beyondBills(b) > 0)
    .map((b) => ({ name: b.name, minor: beyondBills(b), note: (b.coveredMinor ?? 0) > 0 ? `Your budget, less ${Math.round((b.coveredMinor ?? 0) / 100)} in bills already counted` : 'Your budget' }));
  const goalItems = input.goals.filter((g) => !g.paused && g.monthlyMinor > 0).map((g) => ({ name: g.name, minor: g.monthlyMinor, note: 'Monthly amount for this goal' }));
  const lines: NextMonthLine[] = [
    { key: 'income', label: 'Pay arriving', minor: total(income.map((o) => o.amountMinor)), items: asItems(income) },
    { key: 'bills', label: 'Bills and subscriptions', minor: total(bills.map((o) => o.amountMinor)), items: asItems(bills) },
    { key: 'debt', label: 'Loan payments', minor: total(debt.map((o) => o.amountMinor)), items: asItems(debt) },
    { key: 'budgets', label: 'Planned spending', minor: total(budgetItems.map((b) => b.minor)), items: budgetItems },
    { key: 'savings', label: 'Savings and goals', minor: total(goalItems.map((g) => g.minor)) + total(saving.map((o) => o.amountMinor)), items: [...goalItems, ...asItems(saving)] },
  ];
  const [inc, ...out] = lines;
  const freeMinor = inc!.minor - total(out.map((l) => l.minor));
  const missing: NextMonthPlan['missing'] = [];
  if (!income.length) missing.push('payday');
  if (!budgetItems.length) missing.push('budgets');
  return { month: input.month, lines: lines.filter((l) => l.key === 'income' || l.minor > 0), freeMinor, cardPaymentsMinor: Math.max(0, input.cardPaymentsMinor), missing };
}

/** A credit card payment, by its wording: paying the card isn't new spending. */
export function isCardPayment(name: string): boolean {
  return /\b(visa|mastercard|master card|amex|american express|mbna|credit card|card payment|cc payment|capital one|triangle)\b/i.test(name)
    && /\b(payment|pymt|pmt|bill pay|paiement)\b/i.test(name)
    || /^(payment\s*-?\s*thank you|payment received)/i.test(name);
}
