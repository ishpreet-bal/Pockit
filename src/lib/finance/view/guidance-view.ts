/**
 * The verified picture guidance is built from, and what the person has done with
 * each card (seen it, dismissed it).
 *
 * Every figure comes from the same code Home and the Plan screen use (buildOverview,
 * card-view), so a card can never quote a number the rest of the app disagrees with.
 * Dismissals live in the insights table (row-level security: your workspace only),
 * keyed by the card and the figures it rested on: dismiss "You're $420 short" and it
 * stays gone; become $900 short and it comes back, because that's new.
 */
import { monthlyIn, startsLater } from '../goal-start';
import 'server-only';
import { and, eq, inArray, like } from 'drizzle-orm';
import { withUser } from '@/lib/db/client';
import { accounts as accountsTable, insights as insightsTable } from '@/lib/db/schema';
import { buildGuidance, type Confidence, type Insight, type Picture } from '@/lib/finance/guidance';
import { lineMonthly } from '@/lib/finance/plan';
import { isSubscriptionBrand } from '@/lib/finance/merchant-key';
import { addDays, endOfMonth } from '@/lib/finance/period';
import type { OverviewData } from './overview';
import { cardDetails, cardsDueFrom, loadCardRows } from './card-view';

const n = (v: bigint | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));

interface CardFigure { id: string; name: string; owedMinor: number | null; stillDueMinor: number | null; minimumMinor: number | null; dueDate: string | null; onItsWayMinor: number | null }

export function buildPicture(d: OverviewData, cards: CardFigure[], fromBank: ReadonlySet<string>): Picture {
  const today = d.today;
  const month = today.slice(0, 7);
  const isManual = (key?: string) => Boolean(key?.startsWith('manual:'));
  const pay = d.nextIncome ?? null;
  const horizon = pay ? pay.date : endOfMonth(today);
  const bills = d.position.soonCommitments.filter((c) => c.kind !== 'income' && c.date >= today && (pay ? c.date < horizon : c.date <= horizon));
  const seriesByKey = new Map(d.series.map((s) => [s.key, s]));

  // Income a month: pay set up by hand is confirmed; pay found in the bank is an estimate.
  const incomeLines = d.series.filter((s) => s.kind === 'income' && s.direction === 'inflow');
  const incomeMonthly = incomeLines.reduce((t, s) => t + lineMonthly({ amountMinor: Math.abs(Number(s.amountMinor)), intervalDays: s.intervalDays, cadence: s.cadence }), 0);
  const billLines = d.series.filter((s) => s.direction === 'outflow' && s.kind !== 'income' && s.type !== 'transfer' && s.type !== 'debt_payment' && s.type !== 'investment');

  // Subscriptions that are new (suggested, or first seen in two months) or changed price.
  const recent = addDays(today, -60);
  const changes: Picture['subscriptionChanges'] = [];
  for (const s of billLines) {
    if (isManual(s.key)) continue;
    const last = s.priceChanges[s.priceChanges.length - 1];
    if (last && last.date >= recent) changes.push({ name: s.name, change: last.toMinor > last.fromMinor ? 'up' : 'down', amountMinor: Number(last.toMinor), fromMinor: Number(last.fromMinor) });
    else if (s.kind === 'subscription' && (s.status === 'suggested' || s.firstSeenDate >= recent)) changes.push({ name: s.name, change: 'new', amountMinor: Number(s.amountMinor) });
  }

  const budgetLines = new Map((d.budgetStatus?.lines ?? []).filter((l) => l.categoryId).map((l) => [l.categoryId!, Number(l.targetMinor)]));
  const conf = (key?: string): Confidence => (isManual(key) ? 'confirmed' : 'estimated');

  return {
    today,
    currency: d.currency,
    accounts: d.position.cashParts.map((p) => ({
      id: p.accountId, name: p.name, minor: n(p.role === 'card' ? (p.bankMinor ?? p.minor) : p.minor), fromBank: fromBank.has(p.accountId),
      role: p.role === 'spending' ? 'spending' : p.role === 'card' ? 'card' : 'saving',
    })),
    history: d.series6.filter((m) => m.month < month && (m.income > 0n || m.expenses > 0n)).map((m) => ({ month: m.month, incomeMinor: n(m.income), spentMinor: n(m.expenses) })),
    firstActivity: d.firstActivity,
    availableMinor: n(d.available.amountMinor),
    nextPay: pay ? { date: pay.date, amountMinor: n(pay.amountMinor), confidence: pay.origin === 'entered' ? 'confirmed' : conf(pay.seriesKey) } : null,
    income: incomeMonthly > 0 ? { monthlyMinor: incomeMonthly, confidence: incomeLines.every((s) => isManual(s.key)) ? 'confirmed' : 'estimated' } : null,
    billsBeforePay: bills.map((b) => ({
      name: b.name, date: b.date, amountMinor: n(b.amountMinor),
      // Entered by you, or set up by you: confirmed. Projected from what the bank showed: estimated.
      confidence: b.origin === 'entered' ? 'confirmed' : b.seriesKey && seriesByKey.get(b.seriesKey)?.status === 'suggested' ? 'estimated' : conf(b.seriesKey),
    })),
    cards: cards.map((c) => ({ id: c.id, name: c.name, owedMinor: n(c.owedMinor), stillDueMinor: c.stillDueMinor, minimumMinor: c.minimumMinor, dueDate: c.dueDate, onItsWayMinor: n(c.onItsWayMinor) })),
    cardPaymentsNeedingMatch: d.position.cardPayments.filter((p) => p.state === 'needs-match').length,
    spentThisMonthMinor: n(d.spent),
    incomeThisMonthMinor: n(d.incomeReceived),
    categories: d.expenseCategories.map((c) => ({ id: c.id, name: c.name, flexible: c.flexible, spentMinor: n(c.amountMinor), averageMinor: c.averageMinor, budgetMinor: budgetLines.get(c.id) ?? null })),
    billsMonthlyMinor: billLines.reduce((t, s) => t + lineMonthly({ amountMinor: Math.abs(Number(s.amountMinor)), intervalDays: s.intervalDays, cadence: s.cadence }), 0),
    recurringCount: billLines.length,
    subscriptionChanges: changes,
    goals: d.goalRecords.filter((g) => g.status === 'active' || g.status === 'paused').map((g) => ({
      id: g.id, name: g.name, targetMinor: n(g.targetMinor as unknown as bigint), currentMinor: n(g.currentMinor as unknown as bigint),
      monthlyMinor: g.monthlyContributionMinor === null ? null : monthlyIn(n(g.monthlyContributionMinor as unknown as bigint), g.startsOn, d.today.slice(0, 7)), targetDate: g.targetDate, paused: g.status === 'paused',
      startsOn: startsLater(g.startsOn, d.today.slice(0, 7)) ? g.startsOn : null,
    })),
    savingsTargetMinor: d.savingsTargetMinor,
    transfersThisMonthMinor: n(d.transfersThisMonthMinor),
    recurring: billLines.map((s) => ({
      name: s.name, monthlyMinor: lineMonthly({ amountMinor: Math.abs(Number(s.amountMinor)), intervalDays: s.intervalDays, cadence: s.cadence }),
      subscription: s.kind === 'subscription' || isSubscriptionBrand(s.name), confidence: conf(s.key),
    })),
  };
}

export async function bankAccountIds(userId: string, workspaceId: string): Promise<Set<string>> {
  const rows = await withUser(userId, (tx) => tx.select({ id: accountsTable.id, provider: accountsTable.externalProvider }).from(accountsTable).where(eq(accountsTable.workspaceId, workspaceId)));
  return new Set(rows.filter((r) => r.provider).map((r) => r.id));
}

const KEY = (i: Pick<Insight, 'id'>) => `g:${i.id}`;

/** What the person has done with each card: seen (and at which figures), dismissed. */
export async function guidanceState(userId: string, workspaceId: string) {
  const rows = await withUser(userId, (tx) => tx.select({ key: insightsTable.dedupeKey, metrics: insightsTable.metrics, dismissedAt: insightsTable.dismissedAt, headline: insightsTable.headline })
    .from(insightsTable).where(and(eq(insightsTable.workspaceId, workspaceId), like(insightsTable.dedupeKey, 'g:%'))));
  return new Map(rows.map((r) => [r.key!, { seen: (r.metrics as { seen?: string } | null)?.seen ?? null, dismissed: (r.metrics as { dismissed?: string } | null)?.dismissed ?? null, title: r.headline, dismissedAt: r.dismissedAt }]));
}

/**
 * The cards to show, the ones dismissed (to revisit), and how many are new since last
 * looked at (Pock's dot). A dismissed card returns when its figures change.
 */
export function applyState(all: Insight[], state: Awaited<ReturnType<typeof guidanceState>>) {
  const visible: Insight[] = [];
  const dismissed: Insight[] = [];
  for (const i of all) {
    const s = state.get(KEY(i));
    if (s?.dismissed === i.fingerprint) dismissed.push(i);
    else visible.push(i);
  }
  // Only things worth a nudge light the dot; "you're on track" and the account summary don't.
  const unseen = visible.filter((i) => (i.tone === 'act' || i.tone === 'watch' || i.tone === 'idea') && state.get(KEY(i))?.seen !== i.fingerprint).length;
  return { visible, dismissed, unseen };
}

/** Record that the cards were seen, or one was dismissed or brought back. */
export async function recordGuidance(userId: string, workspaceId: string, action: 'seen' | 'dismiss' | 'restore', items: Pick<Insight, 'id' | 'fingerprint' | 'title' | 'kind'>[]) {
  if (!items.length) return;
  await withUser(userId, async (tx) => {
    const keys = items.map(KEY);
    const existing = await tx.select({ key: insightsTable.dedupeKey, metrics: insightsTable.metrics }).from(insightsTable)
      .where(and(eq(insightsTable.workspaceId, workspaceId), inArray(insightsTable.dedupeKey, keys)));
    const had = new Map(existing.map((r) => [r.key!, (r.metrics ?? {}) as Record<string, unknown>]));
    for (const i of items) {
      const key = KEY(i);
      const metrics = { ...(had.get(key) ?? {}) };
      if (action === 'seen') metrics.seen = i.fingerprint;
      if (action === 'dismiss') { metrics.dismissed = i.fingerprint; metrics.seen = i.fingerprint; }
      if (action === 'restore') delete metrics.dismissed;
      const dismissedAt = action === 'dismiss' ? new Date() : action === 'restore' ? null : undefined;
      if (had.has(key)) {
        await tx.update(insightsTable).set({ metrics, headline: i.title, ...(dismissedAt !== undefined ? { dismissedAt } : {}) })
          .where(and(eq(insightsTable.workspaceId, workspaceId), eq(insightsTable.dedupeKey, key)));
      } else {
        await tx.insert(insightsTable).values({ workspaceId, kind: `guidance:${i.kind}`, headline: i.title, dedupeKey: key, metrics, dismissedAt: dismissedAt ?? null });
      }
    }
  });
}


/**
 * Everything guidance needs, loaded once: the overview (or the one already built),
 * the cards' figures, which accounts come from a bank, and the person's choices.
 */
export async function loadGuidance(userId: string, workspaceId: string, d: OverviewData) {
  const cardRows = await loadCardRows(userId, workspaceId);
  const due = cardsDueFrom(cardRows, d.today);
  const [{ cardDetail }, fromBank, state] = await Promise.all([
    cardDetails(userId, workspaceId, d, cardRows, due, cardRows.map((r) => r.id)),
    bankAccountIds(userId, workspaceId),
    guidanceState(userId, workspaceId),
  ]);
  const picture = buildPicture(d, cardDetail, fromBank);
  const all = buildGuidance(picture);
  return { picture, all, ...applyState(all, state) };
}
