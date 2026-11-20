import 'server-only';
import { monthlyIn } from '../goal-start';
import { and, eq, gte, isNull, ne } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { accounts, goalContributions } from '@/lib/db/schema';
import { allowance, isCardPayment, lineMonthly, monthlyPlan, nextMonthPlan, type GoalLine, type NextOccurrence, type RecurringLine } from '@/lib/finance/plan';
import { upcomingOccurrences } from '@/lib/finance/recurring';
import { cardsDue, type CardDue } from '@/lib/finance/cards';
import type { buildOverview } from './overview';
import { displayAccountName } from '@/lib/bank/names';

type Overview = Awaited<ReturnType<typeof buildOverview>>;
export interface CardRow {
  id: string; name: string; mask: string | null; institution: string | null;
  paymentDueDate: string | null; paymentDueDay: number | null;
  statementBalanceMinor: bigint | null; minimumPaymentMinor: bigint | null;
  lastPaymentDate: string | null; lastStatementDate: string | null;
}

/** What the plan needs beyond the overview: this month's goal money, and the cards. */
export async function loadPlanInputs(userId: string, workspaceId: string, monthStart: string) {
  const [cardRows, contribRows] = await Promise.all([
    withUser(userId, (tx) => tx.select({
      id: accounts.id, name: accounts.name, mask: accounts.mask, institution: accounts.institution,
      paymentDueDate: accounts.paymentDueDate, paymentDueDay: accounts.paymentDueDay,
      statementBalanceMinor: accounts.statementBalanceMinor, minimumPaymentMinor: accounts.minimumPaymentMinor,
      lastPaymentDate: accounts.lastPaymentDate, lastStatementDate: accounts.lastStatementDate,
    }).from(accounts).where(and(eq(accounts.workspaceId, workspaceId), eq(accounts.type, 'credit_card'), eq(accounts.isActive, true), isNull(accounts.deletedAt))))
      .then((rows) => rows.map((r) => ({ ...r, name: displayAccountName(r.name, r.institution, r.mask) }))),
    withUser(userId, (tx) => tx.select({ goalId: goalContributions.goalId, amountMinor: goalContributions.amountMinor }).from(goalContributions)
      // Money you already had (a starting balance) isn't this month's saving.
      .where(and(eq(goalContributions.workspaceId, workspaceId), gte(goalContributions.occurredOn, monthStart), ne(goalContributions.source, 'opening')))),
  ]);
  return { cardRows: cardRows as CardRow[], contribRows };
}

export function cardsFrom(cardRows: CardRow[], today: string): CardDue[] {
  // The amount comes from the bank's statement; a due day typed in by hand has a date but no amount.
  const n = (v: bigint | null) => (v === null ? null : Number(v));
  return cardsDue(cardRows.map((r) => ({ ...r, balanceMinor: null, statementBalanceMinor: n(r.statementBalanceMinor), minimumPaymentMinor: n(r.minimumPaymentMinor) })), today);
}

/**
 * The monthly plan, Available to spend right now, and next month, from one overview.
 * The app's summary and Pock both use this, so Pock's "can I afford it" always
 * matches the number on Home.
 */
export function planView(d: Overview, contribRows: { goalId: string; amountMinor: bigint }[], cardRows: { id: string }[], cards: CardDue[]) {
  const contributed = new Map<string, number>();
  for (const r of contribRows) contributed.set(r.goalId, (contributed.get(r.goalId) ?? 0) + Number(r.amountMinor));
  // A goal that starts in a later month takes nothing until then.
  const linesFor = (month: string): GoalLine[] => d.goalRecords
    .filter((g) => g.status === 'active' || g.status === 'paused')
    .map((g) => ({
      id: g.id, name: g.name, paused: g.status === 'paused',
      monthlyMinor: monthlyIn(g.monthlyContributionMinor === null ? 0 : Number(g.monthlyContributionMinor), g.startsOn, month),
      contributedThisMonthMinor: contributed.get(g.id) ?? 0,
    }));
  const goalLines = linesFor(d.today.slice(0, 7));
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
  const budgetLines = (d.budgetStatus?.lines ?? []).filter((l) => l.categoryId).map((l) => ({ categoryId: l.categoryId!, name: l.label, planMinor: Number(l.targetMinor), spentMinor: Number(l.spentMinor), coveredMinor: covered.get(l.categoryId!) ?? 0 }));
  const plan = monthlyPlan({ recurring, budgets: budgetLines, goals: goalLines, savingsTargetMinor: d.savingsTargetMinor });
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
    month: nextStart.slice(0, 7), occurrences: nextOccurrences, budgets: budgetLines, goals: linesFor(nextStart.slice(0, 7)),
    cardPaymentsMinor: cards.filter((x) => x.dueDate >= nextStart && x.dueDate <= nextEnd).reduce((t, x) => t + (x.statementMinor ?? 0), 0),
  });

  return { contributed, goalLines, budgetLines, plan, allow, nextMonth, cardIds };
}
