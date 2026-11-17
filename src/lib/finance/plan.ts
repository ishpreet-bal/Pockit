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
  /** Savings and goal contributions together: the goals, plus any saving schedule. */
  savingsMinor: number;
  /** What's left for everything unplanned. Negative means the plan spends more than comes in. */
  freeMinor: number;
  income: { name: string; monthlyMinor: number }[];
  bills: { name: string; monthlyMinor: number; kind: 'bill' | 'debt' | 'saving' }[];
  goals: { id: string; name: string; monthlyMinor: number; paused: boolean }[];
}

export function monthlyPlan(input: { recurring: RecurringLine[]; budgets: BudgetLine[]; goals: GoalLine[] }): MonthlyPlan {
  const income = input.recurring.filter((r) => r.kind === 'income').map((r) => ({ name: r.name, monthlyMinor: lineMonthly(r) }));
  const bills = input.recurring.filter((r) => r.kind !== 'income').map((r) => ({ name: r.name, monthlyMinor: lineMonthly(r), kind: r.kind as 'bill' | 'debt' | 'saving' }));
  const goals = input.goals.map((g) => ({ id: g.id, name: g.name, monthlyMinor: g.paused ? 0 : Math.max(0, g.monthlyMinor), paused: g.paused }));
  const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
  const incomeMinor = sum(income.map((i) => i.monthlyMinor));
  const billsMinor = sum(bills.filter((b) => b.kind === 'bill').map((b) => b.monthlyMinor));
  const debtMinor = sum(bills.filter((b) => b.kind === 'debt').map((b) => b.monthlyMinor));
  const budgetsMinor = sum(input.budgets.map(beyondBills));
  const savingsMinor = sum(goals.map((g) => g.monthlyMinor)) + sum(bills.filter((b) => b.kind === 'saving').map((b) => b.monthlyMinor));
  return {
    incomeMinor, billsMinor, debtMinor, budgetsMinor, savingsMinor,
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
