import { NextResponse } from 'next/server';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { requireAuthApi } from '@/lib/auth/api';
import { withUser } from '@/lib/db/client';
import { accounts, bankConnections, goalContributions, holdings, transactions, watchlistItems } from '@/lib/db/schema';
import { allowance, isCardPayment, lineMonthly, monthlyPlan, nextMonthPlan, projectedFinish, type GoalLine, type NextOccurrence, type RecurringLine } from '@/lib/finance/plan';
import { upcomingOccurrences } from '@/lib/finance/recurring';
import { inArray } from 'drizzle-orm';
import { gte } from 'drizzle-orm';
import { cardsDue } from '@/lib/finance/cards';
import { plaidConfigured } from '@/lib/bank/plaid';
import { WorkspaceRepo } from '@/lib/data/repository';
import { buildOverview } from '@/lib/finance/view/overview';
import { marketData, catalogEntry, type Quote } from '@/lib/market';
import { totalHoldings, valueHolding } from '@/lib/investing/valuation';
import { listShares } from '@/lib/data/cost-shares';

export const dynamic = 'force-dynamic';

const n = (v: bigint | number | null | undefined) => (v === null || v === undefined ? null : Number(v));

/**
 * Everything the iPhone app's four tabs show, in one request.
 *
 * Built on the same `buildOverview` the website uses, so a number on the phone and
 * the same number on the web can never disagree. Money is returned in minor units as
 * plain numbers (JSON has no bigint); every amount a person holds fits comfortably.
 *
 * Investments are priced from live quotes when the market-data quota allows and
 * fall back to the stored value otherwise — a slow or exhausted provider must not
 * blank the whole app.
 */
export async function GET() {
  const ctx = await requireAuthApi();
  if ('response' in ctx) return ctx.response;
  const { user, workspace } = ctx;

  const repo = new WorkspaceRepo(user.id, workspace.id, workspace.baseCurrency);
  const d = await buildOverview(repo, user.timezone, user.locale);

  const monthStart = `${d.today.slice(0, 7)}-01`;
  const [held, watched, banks, shares, cardRows, contribRows] = await Promise.all([
    withUser(user.id, (tx) => tx.select().from(holdings).where(eq(holdings.workspaceId, workspace.id))),
    withUser(user.id, (tx) => tx.select({ symbol: watchlistItems.symbol, name: watchlistItems.name }).from(watchlistItems).where(eq(watchlistItems.workspaceId, workspace.id))),
    withUser(user.id, (tx) => tx.select({ id: bankConnections.id }).from(bankConnections).where(eq(bankConnections.workspaceId, workspace.id)).limit(1)),
    listShares({ userId: user.id, workspaceId: workspace.id }),
    withUser(user.id, (tx) => tx.select({
      id: accounts.id, name: accounts.name, mask: accounts.mask, institution: accounts.institution,
      paymentDueDate: accounts.paymentDueDate, paymentDueDay: accounts.paymentDueDay,
      statementBalanceMinor: accounts.statementBalanceMinor, minimumPaymentMinor: accounts.minimumPaymentMinor,
      lastPaymentDate: accounts.lastPaymentDate, lastStatementDate: accounts.lastStatementDate,
    }).from(accounts).where(and(eq(accounts.workspaceId, workspace.id), eq(accounts.type, 'credit_card'), eq(accounts.isActive, true), isNull(accounts.deletedAt)))),
    withUser(user.id, (tx) => tx.select({ goalId: goalContributions.goalId, amountMinor: goalContributions.amountMinor }).from(goalContributions)
      // Money you already had (a starting balance) isn't this month's saving.
      .where(and(eq(goalContributions.workspaceId, workspace.id), gte(goalContributions.occurredOn, monthStart), ne(goalContributions.source, 'opening')))),
  ]);
  // The amount comes from the bank's statement; a due day typed in by hand has a date but no amount.
  const cards = cardsDue(cardRows.map((r) => ({
    ...r, balanceMinor: null,
    statementBalanceMinor: n(r.statementBalanceMinor), minimumPaymentMinor: n(r.minimumPaymentMinor),
  })), d.today);
  const owing = shares.filter((s) => s.owedMinor > 0);

  const following = [...new Map(watched.map((w) => [w.symbol.toUpperCase(), w])).values()];
  const symbols = [...new Set([...held.map((h) => h.symbol), ...following.map((w) => w.symbol)].filter((s): s is string => Boolean(s)).map((s) => s.toUpperCase()))];
  let quotes = new Map<string, Quote>();
  if (symbols.length > 0) {
    try {
      quotes = await marketData().quotes(symbols);
    } catch { /* stored values below */ }
  }

  const positions = held.map((row) => {
    const valued = valueHolding(row, row.symbol ? quotes.get(row.symbol.toUpperCase()) : undefined);
    return {
      ...valued, valueMinor: Number(valued.valueMinor), costMinor: Number(valued.costMinor), gainMinor: Number(valued.gainMinor),
    };
  });
  const totals = totalHoldings(held.map((row) => valueHolding(row, row.symbol ? quotes.get(row.symbol.toUpperCase()) : undefined)));
  const baseTotal = totals.find((t) => t.currency === workspace.baseCurrency);

  const budget = d.budgetStatus;

  /* ---- the monthly plan and the allowance built on it (src/lib/finance/plan.ts) ---- */
  const contributed = new Map<string, number>();
  for (const r of contribRows) contributed.set(r.goalId, (contributed.get(r.goalId) ?? 0) + Number(r.amountMinor));
  const goalLines: GoalLine[] = d.goalRecords
    .filter((g) => g.status === 'active' || g.status === 'paused')
    .map((g) => ({
      id: g.id, name: g.name, paused: g.status === 'paused',
      monthlyMinor: g.monthlyContributionMinor === null ? 0 : Number(g.monthlyContributionMinor),
      contributedThisMonthMinor: contributed.get(g.id) ?? 0,
    }));
  // A saving transfer shows up twice (out of chequing, into the TFSA): one line per name and kind.
  const seen = new Map<string, (typeof d.series)[number]>();
  for (const x of d.series.filter((y) => y.type !== 'transfer')) {
    const key = `${x.name.toLowerCase()}|${x.kind}|${x.type}`;
    const prev = seen.get(key);
    if (!prev || x.intervalDays > prev.intervalDays) seen.set(key, x);
  }
  // Paying a credit card isn't new spending: the purchases on it already count.
  const cardIds = new Set(cardRows.map((r) => r.id));
  const notCardPayment = (x: { name: string; type: string; accountId: string | null }) => !(x.type === 'debt_payment' && (isCardPayment(x.name) || (x.accountId !== null && cardIds.has(x.accountId))));
  const planSeries = [...seen.values()].filter(notCardPayment);
  const recurring: RecurringLine[] = planSeries
    .map((x) => ({
      name: x.name, categoryId: x.categoryId, amountMinor: Math.abs(Number(x.amountMinor)), intervalDays: x.intervalDays, cadence: x.cadence,
      kind: x.kind === 'income' ? 'income' : x.type === 'debt_payment' ? 'debt' : x.type === 'investment' ? 'saving' : 'bill',
    }));
  // Bills per category (and its parent), so a budget holding the rent isn't counted on top of the rent.
  const parentOf = new Map(d.categories.map((cat) => [cat.id, cat.parentId]));
  const covered = new Map<string, number>();
  for (const r of recurring.filter((x) => x.kind === 'bill' && x.categoryId)) {
    const m = lineMonthly(r);
    for (const id of [r.categoryId!, parentOf.get(r.categoryId!) ?? null]) if (id) covered.set(id, (covered.get(id) ?? 0) + m);
  }
  const budgetLines = (budget?.lines ?? []).filter((l) => l.categoryId).map((l) => ({ categoryId: l.categoryId!, name: l.label, planMinor: Number(l.targetMinor), spentMinor: Number(l.spentMinor), coveredMinor: covered.get(l.categoryId!) ?? 0 }));
  const plan = monthlyPlan({ recurring, budgets: budgetLines, goals: goalLines });
  const spendingMoney = d.position.cashParts.filter((p) => p.role === 'spending').reduce((t, p) => t + Number(p.minor), 0);
  const allow = allowance({
    bankMinor: spendingMoney, cardsMinor: Number(d.position.cardsOwedMinor),
    billsBeforePaydayMinor: Number(d.position.nextPayday ? d.position.dueBeforePaydayMinor : d.position.committedMinor),
    goals: goalLines, budgets: budgetLines, payday: d.position.nextPayday ?? null,
  });
  // Next calendar month, from what's actually scheduled in it.
  const t0 = new Date(`${d.today.slice(0, 7)}-01T12:00:00Z`);
  const nextStart = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);
  const nextEnd = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth() + 2, 0)).toISOString().slice(0, 10);
  const kindOf = (x: { type: string; direction: string }): NextOccurrence['kind'] | null =>
    // A saving transfer is one line whichever side of it was kept.
    x.type === 'investment' ? 'saving' : x.direction === 'inflow' ? (x.type === 'income' ? 'income' : null) : x.type === 'debt_payment' ? 'debt' : x.type === 'transfer' ? null : 'bill';
  const manualKeys = new Set(planSeries.filter((x) => x.key.startsWith('manual:')).map((x) => x.key));
  const nextOccurrences: NextOccurrence[] = upcomingOccurrences(planSeries, nextStart, nextEnd)
    .filter((o) => o.date >= nextStart && o.date <= nextEnd)
    .flatMap((o) => { const k = kindOf(o); return k ? [{ name: o.name, date: o.date, amountMinor: Math.abs(Number(o.amountMinor)), kind: k, source: manualKeys.has(o.seriesKey) ? 'you' as const : 'bank' as const }] : []; });
  const nextMonth = nextMonthPlan({
    month: nextStart.slice(0, 7), occurrences: nextOccurrences, budgets: budgetLines, goals: goalLines,
    cardPaymentsMinor: cards.filter((x) => x.dueDate >= nextStart && x.dueDate <= nextEnd).reduce((t, x) => t + (x.statementMinor ?? 0), 0),
  });

  // Each card: what the bank says is owed, the statement, and the actual purchases since it.
  const statementFrom = new Map(cardRows.filter((r) => r.lastStatementDate).map((r) => [r.id, r.lastStatementDate!]));
  const cardTxns = cardRows.length ? await withUser(user.id, (tx) => tx.select({ accountId: transactions.accountId, date: transactions.postedDate, amountMinor: transactions.baseAmountMinor, type: transactions.type, name: transactions.description })
    .from(transactions).where(and(eq(transactions.workspaceId, workspace.id), inArray(transactions.accountId, [...cardIds]), isNull(transactions.deletedAt), gte(transactions.postedDate, new Date(t0.getTime() - 62 * 86_400_000).toISOString().slice(0, 10))))) : [];
  const cardDetail = cardRows.map((r) => {
    const from = statementFrom.get(r.id) ?? null;
    // Purchases (and refunds) after the statement closed. Payments and transfers aren't spending.
    const since = from ? cardTxns.filter((t) => t.accountId === r.id && t.date > from && (t.type === 'expense' || t.type === 'refund')) : [];
    const due = cards.find((x) => x.id === r.id);
    return {
      id: r.id, name: r.name,
      balanceMinor: n(d.position.cashParts.find((p) => p.accountId === r.id)?.minor ?? 0n),
      statementMinor: due && !due.paid ? due.statementMinor : null, dueDate: due?.dueDate ?? null,
      statementDate: from,
      sinceStatementMinor: from ? since.reduce((t, x) => t + Number(x.amountMinor), 0) : null,
      sinceStatementCount: since.length,
    };
  });

  // The next five weeks, day by day: pay, bills and the goal money set aside each month.
  const calendarEnd = new Date(new Date(`${d.today}T12:00:00Z`).getTime() + 35 * 86_400_000).toISOString().slice(0, 10);
  const calendar = [
    ...d.position.soonCommitments.filter((c) => c.date <= calendarEnd).map((c) => ({ date: c.date, name: c.name, amountMinor: Number(c.amountMinor), kind: c.kind })),
    // One line for the goal money still to set aside this month, not one per goal.
    ...(allow.savingsLeftMinor > 0 ? [{
      date: d.today, amountMinor: allow.savingsLeftMinor, kind: 'goal' as const,
      name: (() => { const n = goalLines.filter((g) => !g.paused && g.monthlyMinor > g.contributedThisMonthMinor).length; return n === 1 ? goalLines.find((g) => !g.paused && g.monthlyMinor > g.contributedThisMonthMinor)!.name : `${n} goals`; })(),
    }] : []),
  ].sort((x, y) => x.date.localeCompare(y.date));

  const byCategory = new Map(budget?.lines.filter((l) => l.categoryId).map((l) => [l.categoryId!, n(l.targetMinor)]) ?? []);

  return NextResponse.json({
    currency: d.currency,
    today: d.today,
    hasData: d.hasTransactions || d.hasRecurring,
    /** With no money recorded in any account, "safe to spend" has nothing to start from. */
    hasBalance: d.position.cashNowMinor !== 0n,
    bank: { available: plaidConfigured(), connected: banks.length > 0 },
    space: { name: workspace.name, shared: workspace.kind === 'household' },
    /** Split expenses still waiting on money. Not counted as cash until it arrives. */
    owed: { minor: owing.reduce((s, x) => s + x.owedMinor, 0), count: owing.length },

    /** The monthly plan: income − bills − debt − budgets − savings = free. Edited on the Plan screen. */
    plan: { ...plan, goals: plan.goals },
    /** Next calendar month from what's scheduled in it, every line with what's in it. */
    nextMonth,
    /** Per card: owed at the bank, the statement, and purchases since it (tap to see them). */
    cardDetail,
    /** Right now, line by line. An estimate from real balances, never shown as bank money. */
    allowance: { ...allow, payday: d.position.nextPayday ?? null },
    /** Money in and out this month and last. */
    month: {
      incomeMinor: n(d.monthTotals.income), spentMinor: n(d.monthTotals.expenses), // Put into goals plus money moved to savings and investments (a TFSA transfer).
      savedMinor: [...contributed.values()].reduce((t, x) => t + x, 0) + Number(d.monthTotals.investments),
      prevIncomeMinor: n(d.prevMonthTotals.income), prevSpentMinor: n(d.prevMonthTotals.expenses),
    },
    calendar,
    insights: d.insights.map((i) => ({ key: i.dedupeKey, headline: i.headline, detail: i.detail, severity: i.severity })),
    history: d.series6.map((m) => ({ month: m.month, incomeMinor: n(m.income), spentMinor: n(m.expenses) })),

    home: {
      safeToSpendMinor: n(d.available.amountMinor),
      explanation: d.available.explanation,
      short: d.available.tone === 'attention',
      daysLeft: d.position.daysLeftInPeriod,
      nextIncome: d.nextIncome ? { name: d.nextIncome.name, date: d.nextIncome.date, amountMinor: n(d.nextIncome.amountMinor) } : null,
      upcoming: d.position.soonCommitments.filter((u) => u.kind !== 'income').slice(0, 8).map((u) => ({ name: u.name, date: u.date, amountMinor: n(u.amountMinor) })),
      /** Credit card payments coming up. Reminders only: card balances already count against safe to spend. */
      cards,
      /** Every account in the safe-to-spend sum, and what's set aside, so the number can be checked and changed. */
      parts: d.position.cashParts.map((p) => ({ id: p.accountId, name: p.name, type: p.type, minor: n(p.minor), role: p.role })),
      dueBeforePaydayMinor: n(d.position.nextPayday ? d.position.dueBeforePaydayMinor : d.position.committedMinor),
      /** Monthly net cash flow for the small chart: positive months saved, negative spent more than came in. */
      trend: d.series6.map((m) => ({ month: m.month, netMinor: n(m.net) })),
    },

    spending: {
      spentMinor: n(d.spent),
      spentDeltaMinor: n(d.spentDeltaMinor),
      periodStart: d.period.start,
      periodEnd: d.period.end,
      daily: d.dailySpend.map((x) => ({ date: x.date, amountMinor: n(x.amountMinor) })),
      budgetMinor: budget ? n(budget.totalTargetMinor) : null,
      categories: d.topCategories.slice(0, 4).map((c) => ({
        id: c.id, name: c.name, icon: c.icon, amountMinor: n(c.amountMinor), budgetMinor: byCategory.get(c.id) ?? null,
      })),
      recent: d.recent.slice(0, 6).map((t) => ({
        // Signed for display: money in is positive, money out negative.
        id: t.id, name: t.description, date: t.date, amountMinor: t.type === 'income' ? Math.abs(n(t.amountMinor)!) : -Math.abs(n(t.amountMinor)!), icon: t.categoryIcon, category: t.categoryName,
      })),
    },

    goals: d.allGoals.map(({ goal, math }) => ({
      id: goal.id,
      name: goal.name,
      currentMinor: n(goal.currentMinor),
      targetMinor: n(goal.targetMinor),
      targetDate: goal.targetDate,
      monthlyMinor: n(goal.monthlyContributionMinor ?? math.requiredMonthlyMinor),
      /** What's actually planned each month (null: nothing set yet). */
      plannedMinor: goal.monthlyContributionMinor === null ? null : n(goal.monthlyContributionMinor),
      paused: d.goalRecords.find((r) => r.id === goal.id)?.status === 'paused',
      contributedThisMonthMinor: contributed.get(goal.id) ?? 0,
      projected: projectedFinish(d.today, Number(goal.targetMinor - goal.currentMinor), Number(goal.monthlyContributionMinor ?? 0n)),
      // A goal picked in setup has no amount yet; that is "not started", not "done".
      achieved: goal.targetMinor > 0n && math.isAchieved,
      // Plain status: ahead/on pace, behind by more than a month, or no date to judge by.
      // One rule everywhere: behind when the monthly amount finishes after the date you picked.
      neededMinor: math.requiredMonthlyMinor === null ? null : n(math.requiredMonthlyMinor),
      status: (() => {
        if (goal.targetMinor === 0n) return 'open';
        if (math.isAchieved) return 'done';
        if (!goal.targetDate) return 'open';
        const finish = projectedFinish(d.today, Number(goal.targetMinor - goal.currentMinor), Number(goal.monthlyContributionMinor ?? 0n));
        return !finish || finish > goal.targetDate.slice(0, 7) ? 'behind' : 'on_track';
      })(),
    })),

    invest: {
      totalValueMinor: Number(baseTotal?.valueMinor ?? 0n),
      gainMinor: Number(baseTotal?.gainMinor ?? 0n),
      gainPct: baseTotal?.gainPct ?? null,
      totals: totals.map((t) => ({ ...t, valueMinor: Number(t.valueMinor), costMinor: Number(t.costMinor), gainMinor: Number(t.gainMinor) })),
      holdings: positions.sort((a, b) => b.valueMinor - a.valueMinor),
      watchlist: following.map((w) => {
        const q = quotes.get(w.symbol.toUpperCase());
        return { symbol: w.symbol, name: catalogEntry(w.symbol)?.name ?? w.name ?? w.symbol, currency: q?.currency ?? catalogEntry(w.symbol)?.currency ?? null, priceMinor: n(q?.priceMinor), changePct: q?.changeBps == null ? null : q.changeBps / 100, simulated: q?.simulated ?? false, source: q?.source ?? null, asOf: q?.asOf ?? null };
      }),
    },
  });
}
