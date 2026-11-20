/**
 * Everything that repeats, one view for the app and the website.
 *
 * - Confirmed: set up or confirmed by the person (exact; paused ones listed too).
 * - Detected: three or more charges on a steady schedule, any account.
 * - Suggested: two charges a month or more apart at the same amount. Counted in
 *   what's coming up as an estimate, and marked as one, until confirmed or dismissed.
 * - Seen once: a well-known subscription (Claude, Netflix…) charged once so far. Not
 *   counted anywhere; it's a question until the person confirms it.
 * - Transfers and repayments that repeat are listed apart, never as bills.
 *
 * The overview adds up the same lines the forecast uses, so the two can't disagree.
 */
import 'server-only';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { accounts as accountsTable, debts, transactions as txTable } from '@/lib/db/schema';
import { displayAccountName } from '@/lib/bank/names';
import type { WorkspaceRepo } from '@/lib/data/repository';
import { cardsDue } from '@/lib/finance/cards';
import { dismissalName, subscriptionHints, upcomingOccurrences, type DetectedSeries } from '@/lib/finance/recurring';
import { allRecurring } from '@/lib/finance/recurring-all';
import { isSubscriptionBrand, recurringKey } from '@/lib/finance/merchant-key';
import { manualScheduleToSeries, nextOccurrence } from '@/lib/finance/schedule';
import { lineMonthly } from '@/lib/finance/plan';
import { addDays, todayIn } from '@/lib/finance/period';

const n = (v: bigint | number | null | undefined) => (v === null || v === undefined ? null : Number(v));
const abs = (v: bigint) => Math.abs(Number(v));
const isMove = (type: string) => type === 'transfer' || type === 'debt_payment' || type === 'investment';

export async function buildRecurringView(repo: WorkspaceRepo, userId: string, workspaceId: string, timezone: string) {
  const today = todayIn(timezone);
  const [accts, categories, txns, manual, dismissed, cardRows, debtRows] = await Promise.all([
    repo.listAccounts(), repo.listCategories(), repo.listTransactions(), repo.listManualSchedules(), repo.listDismissedRecurring(),
    withUser(userId, (tx) => tx.select({
      id: accountsTable.id, name: accountsTable.name, mask: accountsTable.mask, institution: accountsTable.institution,
      paymentDueDate: accountsTable.paymentDueDate, paymentDueDay: accountsTable.paymentDueDay,
      statementBalanceMinor: accountsTable.statementBalanceMinor, minimumPaymentMinor: accountsTable.minimumPaymentMinor,
      lastPaymentDate: accountsTable.lastPaymentDate, lastStatementDate: accountsTable.lastStatementDate,
    }).from(accountsTable).where(and(eq(accountsTable.workspaceId, workspaceId), eq(accountsTable.type, 'credit_card'), eq(accountsTable.isActive, true), isNull(accountsTable.deletedAt)))),
    withUser(userId, (tx) => tx.select().from(debts).where(and(eq(debts.workspaceId, workspaceId), eq(debts.isActive, true)))),
  ]);
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const acctName = new Map(accts.map((a) => [a.id, a.name]));
  const { series, found, detected } = allRecurring({ txns, accounts: accts, categories, manual, dismissed, today });
  // Seen once: never something already listed, set up, said to have ended, or dismissed.
  const said = new Set([...dismissed.map(dismissalName), ...manual.map((m) => m.name)].map((x) => recurringKey(x)));
  const hints = subscriptionHints(txns, today, [...series, ...detected]).filter((h) => !said.has(h.key.slice(5)) && !series.some((s) => s.name === h.name));

  // Where each line came from: the charges it was found in, with the bank's own
  // wording, so "Membership Fee Installment from Amex" can be checked at a glance.
  const recentIds = [...new Set(found.flatMap((s) => s.transactionIds.slice(-6)))];
  const originals = new Map((recentIds.length ? await withUser(userId, (tx) => tx.select({ id: txTable.id, original: txTable.originalDescription, description: txTable.description })
    .from(txTable).where(and(eq(txTable.workspaceId, workspaceId), inArray(txTable.id, recentIds)))) : []).map((r) => [r.id, r.original ?? r.description]));
  const txnById = new Map(txns.map((t) => [t.id, t]));
  const chargesOf = (s: DetectedSeries) => s.transactionIds.slice(-6).reverse().map((id) => txnById.get(id)).filter((t) => t !== undefined).map((t) => ({
    date: t.postedDate, amountMinor: abs(t.baseAmountMinor), bankText: originals.get(t.id) ?? t.description, account: acctName.get(t.accountId) ?? null,
  }));

  const recentCut = addDays(today, -60);
  const foundRow = (s: DetectedSeries) => {
    const change = s.priceChanges[s.priceChanges.length - 1] ?? null;
    return {
      key: s.key, name: s.name, amountMinor: abs(s.amountMinor),
      minMinor: s.minAmountMinor !== undefined ? abs(s.minAmountMinor) : null,
      maxMinor: s.maxAmountMinor !== undefined ? abs(s.maxAmountMinor) : null,
      cadence: s.cadence, next: s.nextExpectedDate, lastSeen: s.lastSeenDate, kind: s.kind, type: s.type, times: s.occurrenceCount,
      status: s.status ?? 'detected', isNew: s.status === 'suggested' || s.firstSeenDate >= recentCut,
      category: s.categoryId ? catName.get(s.categoryId) ?? null : null, categoryId: s.categoryId,
      account: s.accountId ? acctName.get(s.accountId) ?? null : null, accountId: s.accountId,
      accounts: (s.accountIds ?? (s.accountId ? [s.accountId] : [])).map((id) => acctName.get(id) ?? '').filter(Boolean),
      priceChange: change && change.date >= addDays(today, -90) ? { date: change.date, fromMinor: abs(change.fromMinor), toMinor: abs(change.toMinor) } : null,
      monthlyMinor: lineMonthly({ amountMinor: abs(s.amountMinor), intervalDays: s.intervalDays, cadence: s.cadence }),
      direction: s.direction,
      /** The latest charges it was found in, newest first, with the bank's own wording. */
      charges: chargesOf(s),
    };
  };
  const foundRows = found.map(foundRow);
  const bills = foundRows.filter((f) => !isMove(f.type));
  const moves = foundRows.filter((f) => isMove(f.type) && f.direction === 'outflow');

  const yours = manual.map((m) => {
    const asSeries = manualScheduleToSeries(m, today);
    return {
      id: m.id, name: m.name, amountMinor: abs(m.amountMinor), cadence: m.cadence, interval: m.interval, dayOfMonth: m.dayOfMonth ?? null,
      direction: m.direction, type: m.type, next: m.isActive ? nextOccurrence(m, today) : null, paused: !m.isActive,
      category: m.categoryId ? catName.get(m.categoryId) ?? null : null, categoryId: m.categoryId,
      account: m.accountId ? acctName.get(m.accountId) ?? null : null, accountId: m.accountId,
      monthlyMinor: lineMonthly({ amountMinor: abs(m.amountMinor), intervalDays: asSeries.intervalDays, cadence: m.cadence }),
      subscription: isSubscriptionBrand(m.name),
    };
  });

  // The overview: what goes out on a schedule (bills and subscriptions, not money
  // moved between your own accounts), from the same lines the forecast uses.
  const outLines = [
    ...yours.filter((y) => !y.paused && y.direction === 'outflow' && !isMove(y.type)).map((y) => ({ monthly: y.monthlyMinor, sub: y.subscription, estimate: false })),
    ...bills.filter((f) => f.direction === 'outflow' && f.kind !== 'income').map((f) => ({ monthly: f.monthlyMinor, sub: f.kind === 'subscription' || isSubscriptionBrand(f.name), estimate: f.status === 'suggested' })),
  ];
  const monthly = outLines.reduce((t, l) => t + l.monthly, 0);
  const subsMonthly = outLines.filter((l) => l.sub).reduce((t, l) => t + l.monthly, 0);
  const horizon = addDays(today, 30);
  const upcoming = upcomingOccurrences(series.filter((s) => s.direction === 'outflow' && !isMove(s.type)), today, horizon);
  const debtMinimums = debtRows.reduce((t, d) => t + (n(d.minPaymentMinor) ?? 0), 0);

  return {
    today,
    overview: {
      monthlyMinor: monthly,
      annualMinor: monthly * 12,
      subscriptionsMonthlyMinor: subsMonthly,
      subscriptionsAnnualMinor: subsMonthly * 12,
      next30Minor: upcoming.reduce((t, o) => t + abs(o.amountMinor), 0),
      next30Count: upcoming.length,
      newCount: bills.filter((f) => f.isNew).length + hints.length,
      changedCount: bills.filter((f) => f.priceChange).length,
      estimatedCount: outLines.filter((l) => l.estimate).length,
      /** Bills, subscriptions and debt minimums: what's committed each month. */
      obligationsMonthlyMinor: monthly + debtMinimums,
    },
    yours,
    found: bills,
    moves,
    hints: hints.map((h) => ({
      key: h.key, name: h.name, amountMinor: abs(h.amountMinor), date: h.date, nextIfMonthly: h.nextIfMonthly,
      account: acctName.get(h.accountId) ?? null, accountId: h.accountId, categoryId: h.categoryId,
    })),
    notRecurring: dismissed.map((d) => ({ name: dismissalName(d), endedOn: typeof d === 'string' ? null : d.endedOn })),
    cards: cardsDue(cardRows.map((r) => ({ ...r, name: displayAccountName(r.name, r.institution, r.mask), balanceMinor: null, statementBalanceMinor: n(r.statementBalanceMinor), minimumPaymentMinor: n(r.minimumPaymentMinor) })), today),
    debts: debtRows.map((d) => ({ id: d.id, name: d.name, balanceMinor: Number(d.balanceMinor), minPaymentMinor: n(d.minPaymentMinor), paymentDay: d.paymentDay })),
  };
}

export type RecurringView = Awaited<ReturnType<typeof buildRecurringView>>;
