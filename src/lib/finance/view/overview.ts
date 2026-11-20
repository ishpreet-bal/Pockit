import 'server-only';
import { mathDay } from '../goal-start';
import { sumMinor, absMinor } from '@/lib/money';
import { WorkspaceRepo } from '@/lib/data/repository';
import { spendingByCategory, rollUpCategories, monthlySeries, periodTotals, countsAsSpending, spendingAmount } from '@/lib/finance/ledger';
import { todayIn, startOfMonth, endOfMonth, addMonths, addDays, previousPeriod } from '@/lib/finance/period';
import { upcomingOccurrences } from '@/lib/finance/recurring';
import { allRecurring } from '@/lib/finance/recurring-all';
import { readSavingsPlan, savingsForMonth } from '@/lib/finance/savings-plan';
import { occurrencesBetween } from '@/lib/finance/schedule';
import { reconcileIncome, type Deposit, type ExpectedPay } from '@/lib/finance/income';
import { computePosition, explainAvailable, explainLeftThisPeriod, isScheduled } from '@/lib/finance/position';
import { computeGoalMath, type GoalInput } from '@/lib/finance/goals';
import { evaluateBudget, type BudgetInput } from '@/lib/finance/budget';
import { computeInsights } from '@/lib/finance/patterns';
import type { DateRange } from '@/lib/finance/types';

/**
 * Everything the Overview needs, in one pass.
 *
 * The dashboard answers four questions and nothing else:
 *   1. How much do I have available?
 *   2. Where has my money gone?
 *   3. What is coming?
 *   4. Am I on track?
 *
 * An earlier version showed fifteen cards at once. Depth still exists, but it lives on
 * the pages that specialise in it rather than competing for attention here.
 */
/**
 * Which filter pill a transaction belongs under on the dashboard.
 *
 * "Bills" means the things that arrive whether or not you decide anything this month,
 * which is what people mean by the word — not, as the ledger would have it, whichever
 * rows happen to be linked to a recurring series. Everything else you chose to spend.
 */
const BILL_CATEGORIES = new Set(['Housing', 'Bills', 'Subscriptions', 'Debt payments', 'Insurance']);

function bucketOf(type: string, categoryName: string | null): 'income' | 'bill' | 'discretionary' {
  if (type === 'income' || type === 'refund') return 'income';
  if (categoryName && BILL_CATEGORIES.has(categoryName)) return 'bill';
  return 'discretionary';
}

export async function buildOverview(repo: WorkspaceRepo, timezone: string, locale: string) {
  const today = todayIn(timezone);
  const period: DateRange = { start: startOfMonth(today), end: endOfMonth(today) };
  const historyStart = startOfMonth(addMonths(today, -5));

  const [accounts, categories, allTxns, goalRows, budgetBundle, manual, dismissed] = await Promise.all([
    repo.listAccounts(),
    repo.listCategories(),
    repo.listTransactions(),
    repo.listGoals(),
    repo.getActiveBudget(),
    repo.listManualSchedules(),
    repo.listDismissedRecurring(),
  ]);

  // Manual schedules and detected ones are merged into a single list, so no downstream
  // calculation can treat "what the user told us" differently from "what we noticed".
  const { series } = allRecurring({ txns: allTxns, accounts, categories, manual, dismissed, today });


  // Money in this month: real deposits reconciled with expected paydays, so a
  // payday whose deposit has landed is counted once (see finance/income.ts).
  const incomeMonth = (() => {
    const monthEnd = endOfMonth(today);
    const merged = new Set(series.map((x) => x.key));
    const expected: ExpectedPay[] = [];
    for (const m of manual.filter((x) => x.isActive && x.direction === 'inflow' && x.type === 'income' && merged.has(`manual:${x.id}`))) {
      for (const date of occurrencesBetween(m, period.start, monthEnd)) expected.push({ seriesKey: `manual:${m.id}`, name: m.name, date, amountMinor: Math.abs(Number(m.amountMinor)) });
    }
    for (const o of upcomingOccurrences(series.filter((x) => !x.key.startsWith('manual:') && x.kind === 'income' && x.direction === 'inflow'), period.start, monthEnd)) {
      expected.push({ seriesKey: o.seriesKey, name: o.name, date: o.date, amountMinor: Math.abs(Number(o.amountMinor)) });
    }
    const seriesOf = new Map<string, string>();
    for (const x of series) for (const id of x.transactionIds) seriesOf.set(id, x.key);
    const slugOf = new Map(categories.map((c) => [c.id, c.slug]));
    const bankIds = new Set(accounts.filter((a) => a.normalBalance === 'debit').map((a) => a.id));
    const deposits: Deposit[] = allTxns
      // Money into bank accounts only: a payment onto a credit card isn't money coming in.
      .filter((t) => t.postedDate >= period.start && t.postedDate <= today && Number(t.baseAmountMinor) > 0 && bankIds.has(t.accountId))
      .map((t) => ({ id: t.id, date: t.postedDate, amountMinor: Number(t.baseAmountMinor), name: t.merchantName ?? t.description, type: t.type, categorySlug: t.categoryId ? slugOf.get(t.categoryId) ?? null : null, seriesKey: seriesOf.get(t.id) ?? null }));
    return reconcileIncome({ today, expected, deposits });
  })();

  const position = computePosition({
    txns: allTxns, accounts, categories, series, today,
    currency: repo.baseCurrency, period,
  });

  const available = explainAvailable(position);
  const leftThisPeriod = explainLeftThisPeriod(position);

  /* ---- where the money went ---- */
  const postedThisPeriod = allTxns.filter(
    (t) => t.postedDate >= period.start && t.postedDate <= period.end && !isScheduled(t, today),
  );
  const leafSpend = spendingByCategory(postedThisPeriod);
  // Average monthly spend per top-level category over the last three full months
  // (only months that have any spending count, so someone new isn't averaged down).
  const averages = (() => {
    const range: DateRange = { start: startOfMonth(addMonths(today, -3)), end: addDays(startOfMonth(today), -1) };
    const past = allTxns.filter((t) => t.postedDate >= range.start && t.postedDate <= range.end && countsAsSpending(t));
    const months = new Set(past.map((t) => t.postedDate.slice(0, 7))).size;
    const out = new Map<string, number>();
    if (!months) return out;
    for (const [id, minor] of rollUpCategories(spendingByCategory(past), categories)) out.set(id, Math.round(Number(minor) / months));
    return out;
  })();

  const rolled = rollUpCategories(leafSpend, categories);
  const categoryById = new Map(categories.map((c) => [c.id, c]));

  const topCategories = categories
    .filter((c) => c.parentId === null && c.kind === 'expense')
    .map((c) => ({ category: c, amountMinor: rolled.get(c.id) ?? 0n }))
    .filter((c) => c.amountMinor > 0n)
    .sort((a, b) => (b.amountMinor > a.amountMinor ? 1 : -1))
    .slice(0, 6);

  const spendTotal = sumMinor(topCategories.map((c) => c.amountMinor));

  /* ---- comparison with last month, only when there is one ---- */
  const prev = previousPeriod(period);
  const prevTxns = allTxns.filter(
    (t) => t.postedDate >= prev.start && t.postedDate <= prev.end && !isScheduled(t, today),
  );
  const prevTotals = periodTotals(prevTxns);
  const hasPriorMonth = prevTxns.length > 0;

  /* ---- what is coming ---- */
  // Two windows live on this page and they must never share a label.
  //
  //  - "Still to pay" is THIS MONTH, because that is the figure the headline
  //    subtracts. Showing a 30-day number beside a sentence that says "this month"
  //    put two different totals under one phrase.
  //  - "Coming up" looks 30 days ahead on purpose: a bill due on the 1st matters on
  //    the 28th, and a month boundary is not a reason to hide it.
  const dueThisPeriod = position.commitments.filter((c) => c.kind !== 'income');
  const allUpcoming = position.soonCommitments.filter((c) => c.kind !== 'income');
  const upcoming = allUpcoming.slice(0, 5);
  const nextIncome = position.soonCommitments.find((c) => c.kind === 'income');

  /* ---- goals ---- */
  const goals: GoalInput[] = goalRows.map((g) => ({
    id: g.id,
    name: g.name,
    targetMinor: BigInt(g.targetMinor as unknown as string),
    currentMinor: BigInt(g.currentMinor as unknown as string),
    targetDate: g.targetDate,
    priority: g.priority,
    monthlyContributionMinor: g.monthlyContributionMinor === null ? null : BigInt(g.monthlyContributionMinor as unknown as string),
  }));
  // A goal that starts later needs its monthly amount from its start, not from today.
  const startOf = new Map(goalRows.map((g) => [g.id, g.startsOn]));
  const goalStatus = goals
    .filter((g) => g.currentMinor < g.targetMinor)
    .sort((a, b) => a.priority - b.priority)
    .slice(0, 2)
    .map((g) => ({ goal: g, math: computeGoalMath(g, mathDay(today, startOf.get(g.id))) }));

  /* ---- budget ---- */
  let budgetStatus = null;
  if (budgetBundle) {
    const budget: BudgetInput = {
      id: budgetBundle.budget.id,
      name: budgetBundle.budget.name,
      method: budgetBundle.budget.method,
      period: budgetBundle.budget.period,
      periodStart: budgetBundle.budget.periodStart,
      periodDays: budgetBundle.budget.periodDays,
      expectedIncomeMinor: budgetBundle.budget.expectedIncomeMinor === null ? null : BigInt(budgetBundle.budget.expectedIncomeMinor as unknown as string),
      rollover: budgetBundle.budget.rollover,
      allocations: budgetBundle.allocations.map((a) => ({
        id: a.id, categoryId: a.categoryId, bucket: a.bucket, label: a.label,
        amountMinor: a.amountMinor === null ? null : BigInt(a.amountMinor as unknown as string),
        percentBps: a.percentBps,
      })),
    };
    // A calendar-month budget lines up with the page's month; a payday budget runs
    // on its own dates. Either way, the history lets a rollover budget carry leftovers.
    const posted = allTxns.filter((t) => !isScheduled(t, today));
    const calendar = budget.period === 'monthly' && budget.periodStart.slice(8, 10) === '01';
    budgetStatus = calendar
      ? evaluateBudget(budget, postedThisPeriod, categories, today, period, posted)
      : evaluateBudget(budget, posted, categories, today, undefined, posted);
  }

  /* ---- insights: only when they are actionable, never filler ---- */
  const insights = hasPriorMonth
    ? computeInsights({
        currency: repo.baseCurrency,
        current: period,
        txns: allTxns.filter((t) => !isScheduled(t, today)),
        historyTxns: allTxns.filter((t) => t.postedDate < period.start && !isScheduled(t, today)),
        historyRange: { start: historyStart, end: period.start },
        categories,
        asOf: today,
      }).slice(0, 3)
    : [];

  const series6 = monthlySeries(allTxns.filter((t) => !isScheduled(t, today)), { start: historyStart, end: today });

  return {
    today, period, locale,
    currency: repo.baseCurrency,
    position, available, leftThisPeriod,

    spent: position.spentMinor,
    spentDeltaMinor: hasPriorMonth ? position.spentMinor - prevTotals.expenses : null,
    incomeReceived: position.incomeReceivedMinor,
    incomeExpected: position.incomeExpectedMinor,

    topCategories: topCategories.map((c) => ({
      id: c.category.id,
      name: c.category.name,
      icon: c.category.icon,
      amountMinor: c.amountMinor,
      shareOfSpend: spendTotal > 0n ? Number((c.amountMinor * 100n) / spendTotal) : 0,
    })),
    spendTotal,
    /** What went out on each day of this period, for the app's spending calendar. */
    dailySpend: (() => {
      const byDay = new Map<string, bigint>();
      for (const t of postedThisPeriod) if (countsAsSpending(t)) byDay.set(t.postedDate, (byDay.get(t.postedDate) ?? 0n) + spendingAmount(t));
      return [...byDay].map(([date, amountMinor]) => ({ date, amountMinor })).sort((a, b) => a.date.localeCompare(b.date));
    })(),
    /** Every top-level expense category with this month's spend, including $0 — what a budget is planned over. */
    expenseCategories: categories
      .filter((c) => c.parentId === null && c.kind === 'expense')
      .map((c) => ({
        id: c.id, name: c.name, icon: c.icon, slug: c.slug, amountMinor: rolled.get(c.id) ?? 0n,
        // Fixed categories (housing, bills, subscriptions, debt) are paid by bills;
        // variable ones are what an everyday budget is spread over.
        flexible: c.classification === 'variable',
        averageMinor: averages.get(c.id) ?? 0,
      })),
    /** Money in this month, reconciled: received, still expected, extra, refunds. */
    incomeMonth,
    /** The monthly savings target, kept with the budget. Null when not set. */
    savingsTargetMinor: savingsTarget(budgetBundle?.budget.setupAnswers, today),
    /** When saving starts, a different amount one month, or paused; and the usual amount. */
    savingsPlan: readSavingsPlan(budgetBundle?.budget.setupAnswers),
    savingsBaseMinor: savingsTarget(budgetBundle?.budget.setupAnswers),

    upcoming,
    /** This month's remaining bills — the figure the headline subtracts. */
    dueThisPeriodTotal: sumMinor(dueThisPeriod.map((u) => u.amountMinor)),
    dueThisPeriodCount: dueThisPeriod.length,
    /** The next 30 days, which is what the "Coming up" list shows. */
    upcomingTotal: sumMinor(allUpcoming.map((u) => u.amountMinor)),
    commitmentCount: allUpcoming.length,
    upcomingShown: upcoming.length,
    lookaheadDays: position.lookaheadDays,
    nextIncome,

    goalStatus,
    /** Every goal, active first by priority, finished ones last — for the app's Goals tab. */
    allGoals: [...goals]
      .sort((a, b) => Number(a.currentMinor >= a.targetMinor) - Number(b.currentMinor >= b.targetMinor) || a.priority - b.priority)
      .map((g) => ({ goal: g, math: computeGoalMath(g, mathDay(today, startOf.get(g.id))) })),
    budgetStatus,
    insights,
    series6,
    /** Every recurring line, manual and detected: the plan turns these into monthly amounts. */
    series,
    /** Money in and out this month (transfers and card payments excluded). */
    monthTotals: periodTotals(postedThisPeriod),
    prevMonthTotals: prevTotals,
    /** Last month up to the same day as today: what "so far" compares with fairly. */
    prevMonthSoFarTotals: periodTotals(prevTxns.filter((t) => t.postedDate <= addDays(prev.start, Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${period.start}T12:00:00Z`)) / 86_400_000)))),
    /** The goals as stored (status, monthly contribution), for the plan. */
    goalRecords: goalRows,
    categories,

    /** The first day anything happened in Pockit (a transaction), for "first month" guidance. */
    firstActivity: allTxns.reduce<string | null>((m, t) => (m === null || t.postedDate < m ? t.postedDate : m), null),
    /**
     * Money moved between your own accounts (and onto cards) this month: counted once,
     * as a move, never as spending or income. The leaving side only, so a move isn't doubled.
     */
    transfersThisMonthMinor: (() => {
      const debit = new Set(accounts.filter((a) => a.normalBalance === 'debit').map((a) => a.id));
      return postedThisPeriod.filter((t) => (t.type === 'transfer' || t.type === 'debt_payment') && debit.has(t.accountId) && t.baseAmountMinor < 0n)
        .reduce((sum, t) => sum - t.baseAmountMinor, 0n);
    })(),

    /* ---- how much the app actually knows, so it can behave accordingly ---- */
    hasTransactions: allTxns.length > 0,
    hasAccounts: accounts.length > 0,
    hasRecurring: series.length > 0,
    hasBudget: Boolean(budgetBundle),
    hasGoals: goals.length > 0,
    hasPriorMonth,

    // Transfers are excluded: moving money between your own accounts is neither
    // income nor spending, and both legs appearing makes it look like activity twice.
    // Twelve, not five: the dashboard list is searchable and filterable, and a list
    // of five is too short for either control to be worth showing.
    recent: postedThisPeriod
      .filter((t) => t.type !== 'transfer' && t.type !== 'debt_payment')
      .slice(0, 12).map((t) => {
        const categoryName = t.categoryId ? categoryById.get(t.categoryId)?.name ?? null : null;
        return {
          id: t.id,
          date: t.postedDate,
          description: t.merchantName ?? t.description,
          amountMinor: t.baseAmountMinor,
          type: t.type,
          categoryName,
          categoryIcon: t.categoryId ? categoryById.get(t.categoryId)?.icon ?? null : null,
          bucket: bucketOf(t.type, categoryName),
        };
      }),
    absMinor,
  };
}

export type OverviewData = Awaited<ReturnType<typeof buildOverview>>;

/**
 * The savings target stored with the budget ({ savingsTargetMinor }), if it's a
 * sensible number. With `today`, the plan's timing applies (savings-plan.ts): paused,
 * not started yet, or a different amount this month.
 */
export function savingsTarget(answers: unknown, today?: string): number | null {
  const v = (answers as { savingsTargetMinor?: unknown } | null | undefined)?.savingsTargetMinor;
  const base = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  return today ? savingsForMonth(base, readSavingsPlan(answers), today) : base;
}
