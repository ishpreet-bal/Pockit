/**
 * Recurring expense and subscription detection (spec §12).
 *
 * Deterministic: group transactions by normalised merchant, look for a stable cadence
 * and a stable amount, and score the confidence. Nothing here calls a model — a
 * subscription dashboard that silently changes its mind between page loads is worse
 * than no dashboard.
 */
import { absMinor, sumMinor, mulRatio } from '@/lib/money';
import type { IsoDate, LedgerTxn, TxnType } from './types';
import { addDays, addMonths, diffDays } from './period';
import { normalizeMerchant } from './duplicates';
import { isSubscriptionBrand, recurringKey, recurringName } from './merchant-key';

export type Cadence = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'quarterly' | 'annual' | 'custom';

const CADENCE_DAYS: Record<Exclude<Cadence, 'custom'>, number> = {
  weekly: 7, biweekly: 14, semimonthly: 15, monthly: 30.44, quarterly: 91.31, annual: 365.25,
};

/** Tolerance in days for matching an observed gap to a cadence. */
const CADENCE_TOLERANCE: Record<Exclude<Cadence, 'custom'>, number> = {
  weekly: 2, biweekly: 3, semimonthly: 3, monthly: 5, quarterly: 10, annual: 20,
};

export interface DetectedSeries {
  key: string;
  name: string;
  merchantName: string;
  categoryId: string | null;
  accountId: string | null;
  /** Every account it was charged to (a new card takes over the same subscription). */
  accountIds?: string[];
  type: TxnType;
  cadence: Cadence;
  intervalDays: number;
  /** Median amount — robust against one unusual month. */
  amountMinor: bigint;
  /** The range seen, for a charge that varies (a bill, or a service billed in US dollars). */
  minAmountMinor?: bigint;
  maxAmountMinor?: bigint;
  /**
   * detected: three or more on a steady schedule. suggested: two so far, same amount,
   * a month or more apart; counted as an estimate until confirmed. Set up by hand
   * (confirmed) has no status here: it's a manual schedule.
   */
  status?: 'detected' | 'suggested';
  amountVarianceBps: number;
  firstSeenDate: IsoDate;
  lastSeenDate: IsoDate;
  nextExpectedDate: IsoDate;
  occurrenceCount: number;
  /** 0-100. */
  confidence: number;
  /** Amount increases over time, for the "your subscription went up" signal. */
  priceChanges: { date: IsoDate; fromMinor: bigint; toMinor: bigint }[];
  transactionIds: string[];
  kind: 'subscription' | 'bill' | 'income' | 'transfer' | 'other';
  /**
   * Whether this series takes money OUT of the account it posts to, or puts money in.
   *
   * Both legs of a transfer are detected as separate series with the same amount, so
   * without this a savings transfer appears twice in "coming up" and an investment
   * contribution is counted as an expense on both sides of the forecast.
   */
  direction: 'outflow' | 'inflow';
}

const MIN_OCCURRENCES = 3;

/**
 * Everyday spending: often frequent, never a bill. McDonald's three times a week is a
 * habit, not something "due" on Thursday; treating it as a bill both invents upcoming
 * charges and takes them out of what's safe to spend. These categories are only a
 * bill when the amount is essentially fixed and it comes monthly or slower (a gym, a
 * meal kit), never on a weekly rhythm.
 */
const HABIT_SLUGS = new Set([
  'food', 'groceries', 'restaurants', 'fast-food', 'coffee',
  'transportation', 'gas', 'public-transit', 'parking',
  'shopping', 'clothing', 'electronics', 'household', 'personal-care', 'pharmacy',
  'entertainment', 'events', 'hobbies', 'gifts-giving', 'travel', 'miscellaneous',
]);
/** Bills whose amount genuinely moves month to month (hydro in January vs June). */
const VARIABLE_BILL_SLUGS = new Set([
  'bills', 'utilities', 'phone', 'internet', 'insurance', 'car-insurance', 'housing', 'rent', 'debt-payments', 'education',
]);

/** Kinds of movement that never share a series: money in, money moved, money spent. */
function typeClass(t: TxnType): string {
  if (t === 'income') return 'in';
  if (t === 'transfer' || t === 'debt_payment' || t === 'investment') return 'move';
  return 'out';
}

/**
 * Find recurring series in a transaction history, across every account.
 *
 * - Merchants are matched however the bank words them (merchant-key.ts): processors,
 *   references, domains and places are ignored, and well-known services are known by
 *   any of their names ("CLAUDE.AI SUBSCRIPTION" and "ANTHROPIC*" are one).
 * - One merchant billed from two accounts one after the other (a new card) is one
 *   series; billed from two accounts at the same time, it's two.
 * - One merchant with two fixed amounts (iCloud and Apple Music both "APPLE.COM/BILL")
 *   is split by amount.
 * - Three charges on a steady schedule is "detected". Two, a month or more apart at
 *   the same amount, is "suggested": shown as such, counted in what's coming up as an
 *   estimate, and the person can confirm or dismiss it.
 */
export function detectRecurring(
  txns: readonly LedgerTxn[],
  today: IsoDate,
  minOccurrences: number = MIN_OCCURRENCES,
  /** Account normal balances, so the stored sign can be read as in or out. */
  accountNormalBalance: ReadonlyMap<string, 'debit' | 'credit'> = new Map(),
  /** Category slugs by id, so everyday spending is never taken for a bill. */
  categorySlug: ReadonlyMap<string, string> = new Map(),
): DetectedSeries[] {
  const groups = new Map<string, LedgerTxn[]>();
  for (const t of txns) {
    if (t.type === 'refund') continue;
    const merchant = recurringKey(t.merchantName, t.description);
    if (!merchant) continue;
    const key = `${merchant}|${typeClass(t.type)}`;
    const list = groups.get(key);
    if (list) list.push(t);
    else groups.set(key, [t]);
  }

  const ctx = { today, minOccurrences, accountNormalBalance, categorySlug };
  const out: DetectedSeries[] = [];
  for (const [key, group] of groups) {
    for (const [subKey, part] of splitByAccount(key, group)) {
      const whole = evaluate(subKey, part, ctx);
      if (whole) { out.push(whole); continue; }
      // Two fixed amounts under one name: try each amount on its own.
      let found = false;
      for (const [amountKey, cluster] of clusterByAmount(subKey, part)) {
        const s = evaluate(amountKey, cluster, ctx);
        if (s) { out.push(s); found = true; }
      }
      // A known service with extras on the side: Claude's monthly plan plus a usage
      // top-up, a plan's charge plus an add-on. The extras broke both checks above, and
      // with more than one charge it wasn't offered as "Looks like a subscription"
      // either, so the subscription vanished. The steady charge (within the drift a
      // US-dollar price gets from the exchange rate) is the subscription.
      if (!found && part.length >= 3 && isSubscriptionBrand(part[part.length - 1]!.merchantName, part[part.length - 1]!.description)) {
        const steady = clusterByAmount(subKey, part, { toleranceBps: 800, requireCoverage: false })
          .map(([k, c]) => evaluate(k, c, ctx)).filter((s): s is DetectedSeries => s !== null)
          .sort((a, b) => b.occurrenceCount - a.occurrenceCount)[0];
        if (steady) out.push(steady);
      }
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence || Number(b.amountMinor - a.amountMinor));
}

/** The same merchant on two accounts AT THE SAME TIME is two series; one after the other is one. */
function splitByAccount(key: string, group: LedgerTxn[]): [string, LedgerTxn[]][] {
  const byAccount = new Map<string, LedgerTxn[]>();
  for (const t of group) byAccount.set(t.accountId, [...(byAccount.get(t.accountId) ?? []), t]);
  if (byAccount.size < 2) return [[key, group]];
  const spans = [...byAccount.values()].filter((l) => l.length >= 2).map((l) => {
    const d = l.map((t) => t.postedDate).sort();
    return [d[0]!, d[d.length - 1]!] as const;
  });
  const overlap = spans.some((a, i) => spans.some((b, j) => i < j && diffDays(a[0], b[1]) > 10 && diffDays(b[0], a[1]) > 10));
  return overlap ? [...byAccount].map(([acct, l]) => [`${key}|${acct}`, l]) : [[key, group]];
}

/** Charges within 3% of each other, grouped (iCloud and Apple Music under one name). */
function clusterByAmount(key: string, group: LedgerTxn[], opts: { toleranceBps?: number; requireCoverage?: boolean } = {}): [string, LedgerTxn[]][] {
  const tolerance = BigInt(opts.toleranceBps ?? 300);
  const requireCoverage = opts.requireCoverage ?? true;
  const sorted = [...group].sort((a, b) => (absMinor(a.baseAmountMinor) < absMinor(b.baseAmountMinor) ? -1 : 1));
  const clusters: LedgerTxn[][] = [];
  for (const t of sorted) {
    const last = clusters[clusters.length - 1];
    const ref = last ? absMinor(last[0]!.baseAmountMinor) : 0n;
    const a = absMinor(t.baseAmountMinor);
    if (last && ref > 0n && mulRatio(a - ref, 10_000n, ref) <= tolerance) last.push(t);
    else clusters.push([t]);
  }
  // Only a clean split: a few fixed prices that account for nearly every charge, each
  // seen three times or more. A habit's prices scatter, so it never qualifies.
  if (!requireCoverage) return clusters.filter((c) => c.length >= 2).map((c) => [`${key}|${absMinor(c[0]!.baseAmountMinor)}`, c]);
  const real = clusters.filter((c) => c.length >= 3);
  const covered = real.reduce((n, c) => n + c.length, 0);
  if (clusters.length < 2 || real.length > 3 || covered < group.length * 0.85) return [];
  return real.map((c) => [`${key}|${absMinor(c[0]!.baseAmountMinor)}`, c]);
}

function evaluate(
  key: string,
  group: LedgerTxn[],
  ctx: { today: IsoDate; minOccurrences: number; accountNormalBalance: ReadonlyMap<string, 'debit' | 'credit'>; categorySlug: ReadonlyMap<string, string> },
): DetectedSeries | null {
  const { today } = ctx;
  const sorted = [...group].sort((a, b) => a.postedDate.localeCompare(b.postedDate));
  const two = sorted.length === 2 && ctx.minOccurrences > 2;
  if (sorted.length < Math.min(ctx.minOccurrences, 2) || (!two && sorted.length < ctx.minOccurrences)) return null;

  const gaps: number[] = [];
  for (let i = 1; i < sorted.length; i++) gaps.push(diffDays(sorted[i - 1]!.postedDate, sorted[i]!.postedDate));
  // Same-day repeats are not a cadence (two coffees on one morning).
  if (gaps.every((g) => g === 0)) return null;

  const medianGap = median(gaps.filter((g) => g > 0));
  if (!medianGap || medianGap < 5 || medianGap > 400) return null;
  const { cadence, intervalDays } = classifyCadence(medianGap);

  const amounts = sorted.map((t) => absMinor(t.baseAmountMinor));
  const medianAmount = medianBig(amounts);
  if (medianAmount === 0n) return null;
  const direction = resolveDirection(sorted, ctx.accountNormalBalance);

  // Amount stability: a subscription's amount barely moves; groceries vary wildly.
  const deviations = amounts.map((a) => Number(mulRatio(a > medianAmount ? a - medianAmount : medianAmount - a, 10_000n, medianAmount)));
  const meanDeviationBps = Math.round(deviations.reduce((s, d) => s + d, 0) / deviations.length);

  const tolerance = cadence === 'custom' ? Math.max(3, medianGap * 0.2) : CADENCE_TOLERANCE[cadence];
  const onSchedule = gaps.filter((g) => Math.abs(g - medianGap) <= tolerance).length;
  const cadenceStability = gaps.length > 0 ? onSchedule / gaps.length : 0;

  const last = sorted[sorted.length - 1]!;
  // Stopped: no charge for over two intervals means it ended (a cancelled
  // subscription, a summer of weekly lessons). It isn't coming up any more.
  if (diffDays(last.postedDate, today) > intervalDays * 2 + tolerance) return null;

  // A known service (Claude, Netflix…) billed in US dollars moves a little with the
  // exchange rate; it's still the same subscription, and never an everyday habit.
  const brand = isSubscriptionBrand(last.merchantName, last.description);
  const slug = last.categoryId ? ctx.categorySlug.get(last.categoryId) ?? null : null;
  const slowEnough = intervalDays >= 25;

  if (two) {
    // Two charges is a suggestion, and only a careful one: a named cadence, monthly
    // or slower for spending (a pay cheque can be every two weeks), the same amount.
    if (cadence === 'custom') return null;
    if (direction === 'inflow' && last.type === 'income') {
      if (meanDeviationBps > 3000) return null;
    } else if (typeClass(last.type) === 'move') {
      if (!slowEnough || meanDeviationBps > 100) return null;
    } else {
      if (!slowEnough) return null;
      if (meanDeviationBps > (brand ? 600 : slug && VARIABLE_BILL_SLUGS.has(slug) ? 1500 : 300)) return null;
    }
  } else {
    const confidence = scoreConfidence({ occurrences: sorted.length, cadenceStability, meanDeviationBps, cadence });
    if (confidence < 40) return null;
    if (direction === 'outflow' && last.type !== 'transfer' && last.type !== 'debt_payment') {
      if (slug && HABIT_SLUGS.has(slug) && !brand) {
        // Only a truly fixed charge, monthly or slower, counts.
        if (!(slowEnough && meanDeviationBps <= 300 && cadenceStability >= 0.75)) return null;
      } else {
        const allowed = brand ? 1000 : slug && VARIABLE_BILL_SLUGS.has(slug) ? 3500 : 1000;
        if (meanDeviationBps > allowed || cadenceStability < 0.7) return null;
        // Weekly "bills" are almost always habits with no category yet.
        if (!slowEnough && meanDeviationBps > 300) return null;
      }
    } else if (direction === 'inflow' && last.type === 'income') {
      // Paycheques vary with hours and overtime, but they arrive on a schedule.
      if (cadenceStability < 0.6 || meanDeviationBps > 3000) return null;
    }
  }

  const confidence = two ? (brand ? 60 : 45) : scoreConfidence({ occurrences: sorted.length, cadenceStability, meanDeviationBps, cadence });
  return {
    key,
    name: recurringName(last.merchantName, last.description),
    merchantName: last.merchantName ?? last.description,
    categoryId: last.categoryId,
    accountId: last.accountId,
    accountIds: [...new Set(sorted.map((t) => t.accountId))],
    type: last.type,
    cadence,
    intervalDays,
    amountMinor: medianAmount,
    minAmountMinor: amounts.reduce((m, a) => (a < m ? a : m)),
    maxAmountMinor: amounts.reduce((m, a) => (a > m ? a : m)),
    amountVarianceBps: meanDeviationBps,
    firstSeenDate: sorted[0]!.postedDate,
    lastSeenDate: last.postedDate,
    nextExpectedDate: nextExpected(last.postedDate, cadence, intervalDays, today),
    occurrenceCount: sorted.length,
    confidence,
    status: two ? 'suggested' : 'detected',
    priceChanges: findPriceChanges(sorted),
    transactionIds: sorted.map((t) => t.id),
    kind: classifyKind(last, meanDeviationBps),
    direction,
  };
}

/**
 * Subscriptions seen once so far: a well-known service (Claude, Netflix, Spotify…)
 * charged in the last five weeks with no series yet. Not counted in anything: it's a
 * question ("Is this monthly?") until the person confirms it.
 */
export interface SubscriptionHint {
  key: string; name: string; amountMinor: bigint; date: IsoDate; accountId: string;
  categoryId: string | null; transactionId: string; nextIfMonthly: IsoDate;
}
export function subscriptionHints(txns: readonly LedgerTxn[], today: IsoDate, known: readonly DetectedSeries[]): SubscriptionHint[] {
  const taken = new Set(known.map((s) => s.key.split('|')[0]));
  const latest = new Map<string, LedgerTxn>();
  for (const t of txns) {
    if (typeClass(t.type) !== 'out' || t.type === 'refund') continue;
    if (t.postedDate > today || diffDays(t.postedDate, today) > 35) continue;
    if (!isSubscriptionBrand(t.merchantName, t.description)) continue;
    const key = recurringKey(t.merchantName, t.description);
    if (taken.has(key)) continue;
    const prev = latest.get(key);
    if (!prev || prev.postedDate < t.postedDate) latest.set(key, t);
  }
  // A brand seen more than once in the window but not as a series is irregular: not asked.
  const counts = new Map<string, number>();
  for (const t of txns) {
    if (typeClass(t.type) !== 'out' || diffDays(t.postedDate, today) > 35 || t.postedDate > today) continue;
    const k = recurringKey(t.merchantName, t.description);
    if (latest.has(k)) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...latest].filter(([k]) => (counts.get(k) ?? 0) === 1).map(([key, t]) => ({
    key: `hint:${key}`, name: recurringName(t.merchantName, t.description), amountMinor: absMinor(t.baseAmountMinor), date: t.postedDate,
    accountId: t.accountId, categoryId: t.categoryId, transactionId: t.id, nextIfMonthly: nextExpected(t.postedDate, 'monthly', 30, today),
  }));
}

function classifyCadence(medianGap: number): { cadence: Cadence; intervalDays: number } {
  let best: Cadence = 'custom';
  let bestDiff = Infinity;
  for (const [name, days] of Object.entries(CADENCE_DAYS) as [Exclude<Cadence, 'custom'>, number][]) {
    const diff = Math.abs(medianGap - days);
    if (diff <= CADENCE_TOLERANCE[name] && diff < bestDiff) {
      best = name;
      bestDiff = diff;
    }
  }
  return { cadence: best, intervalDays: Math.round(medianGap) };
}

function scoreConfidence(input: {
  occurrences: number;
  cadenceStability: number;
  meanDeviationBps: number;
  cadence: Cadence;
}): number {
  // More occurrences is stronger evidence, with diminishing returns.
  const occurrenceScore = Math.min(35, (input.occurrences - 2) * 9);
  const cadenceScore = input.cadenceStability * 35;
  // 0 bps deviation → full marks; 2000 bps (20%) → nothing.
  const amountScore = Math.max(0, 1 - input.meanDeviationBps / 2000) * 25;
  const namedCadenceBonus = input.cadence === 'custom' ? 0 : 5;
  return Math.round(Math.max(0, Math.min(100, occurrenceScore + cadenceScore + amountScore + namedCadenceBonus)));
}

/**
 * Money out or money in, from the stored sign in the account's own direction.
 *
 * On an asset account a negative amount means money left. On a liability account the
 * convention inverts: a positive amount is a purchase (money spent) and a negative one
 * is a payment reducing the balance.
 */
function resolveDirection(
  sorted: readonly LedgerTxn[],
  accountNormalBalance: ReadonlyMap<string, 'debit' | 'credit'>,
): 'outflow' | 'inflow' {
  const first = sorted[0]!;
  if (first.type === 'income' || first.type === 'refund') return 'inflow';
  if (first.type === 'expense') return 'outflow';

  const signed = medianBig(sorted.map((t) => t.amountMinor));
  const normal = accountNormalBalance.get(first.accountId) ?? 'debit';
  if (normal === 'credit') return signed > 0n ? 'outflow' : 'inflow';
  return signed < 0n ? 'outflow' : 'inflow';
}

function classifyKind(t: LedgerTxn, deviationBps: number): DetectedSeries['kind'] {
  if (t.type === 'income') return 'income';
  if (t.type === 'transfer' || t.type === 'debt_payment') return 'transfer';
  // A very stable amount reads as a subscription; a variable one as a utility bill.
  return deviationBps <= 300 ? 'subscription' : 'bill';
}

export function nextExpected(
  lastDate: IsoDate,
  cadence: Cadence,
  intervalDays: number,
  today: IsoDate,
): IsoDate {
  let next = advance(lastDate, cadence, intervalDays);
  let guard = 0;
  while (next < today && guard++ < 400) next = advance(next, cadence, intervalDays);
  return next;
}

function advance(date: IsoDate, cadence: Cadence, intervalDays: number): IsoDate {
  switch (cadence) {
    case 'monthly': return addMonths(date, 1);
    case 'quarterly': return addMonths(date, 3);
    case 'annual': return addMonths(date, 12);
    case 'weekly': return addDays(date, 7);
    case 'biweekly': return addDays(date, 14);
    case 'semimonthly': return addDays(date, 15);
    default: return addDays(date, Math.max(1, intervalDays));
  }
}

function findPriceChanges(sorted: readonly LedgerTxn[]): DetectedSeries['priceChanges'] {
  const changes: DetectedSeries['priceChanges'] = [];
  for (let i = 1; i < sorted.length; i++) {
    const prev = absMinor(sorted[i - 1]!.baseAmountMinor);
    const cur = absMinor(sorted[i]!.baseAmountMinor);
    if (prev === 0n || prev === cur) continue;
    const diff = cur > prev ? cur - prev : prev - cur;
    // Only report a change above 3% — below that it is rounding or tax drift.
    if (mulRatio(diff, 10_000n, prev) >= 300n) {
      changes.push({ date: sorted[i]!.postedDate, fromMinor: prev, toMinor: cur });
    }
  }
  return changes;
}

/* ------------------------------------------------------------------ */
/* Subscription dashboard totals (spec §12)                            */
/* ------------------------------------------------------------------ */

export interface SubscriptionSummary {
  monthlyMinor: bigint;
  annualMinor: bigint;
  count: number;
  /** Ones the user has marked as no longer wanted. */
  unwantedMonthlyMinor: bigint;
  unwantedCount: number;
  byCadence: Record<string, { count: number; monthlyMinor: bigint }>;
}

/** Normalise any cadence to a monthly-equivalent cost. */
export function monthlyEquivalent(amountMinor: bigint, cadence: Cadence, intervalDays: number): bigint {
  switch (cadence) {
    case 'monthly': return amountMinor;
    case 'weekly': return mulRatio(amountMinor, 52n, 12n);
    case 'biweekly': return mulRatio(amountMinor, 26n, 12n);
    case 'semimonthly': return amountMinor * 2n;
    case 'quarterly': return mulRatio(amountMinor, 1n, 3n);
    case 'annual': return mulRatio(amountMinor, 1n, 12n);
    default: {
      const perYear = 365.25 / Math.max(1, intervalDays);
      return mulRatio(amountMinor, BigInt(Math.round(perYear * 100)), 1200n);
    }
  }
}

export function summarizeSubscriptions(
  series: readonly (DetectedSeries & { isWanted?: boolean | null })[],
): SubscriptionSummary {
  let monthly = 0n;
  let unwantedMonthly = 0n;
  let unwantedCount = 0;
  const byCadence: SubscriptionSummary['byCadence'] = {};

  const relevant = series.filter((s) => s.kind === 'subscription' || s.kind === 'bill');

  for (const s of relevant) {
    const m = monthlyEquivalent(s.amountMinor, s.cadence, s.intervalDays);
    monthly += m;
    if (s.isWanted === false) {
      unwantedMonthly += m;
      unwantedCount++;
    }
    const bucket = byCadence[s.cadence] ?? { count: 0, monthlyMinor: 0n };
    bucket.count++;
    bucket.monthlyMinor += m;
    byCadence[s.cadence] = bucket;
  }

  return {
    monthlyMinor: monthly,
    annualMinor: monthly * 12n,
    count: relevant.length,
    unwantedMonthlyMinor: unwantedMonthly,
    unwantedCount,
    byCadence,
  };
}

/** Upcoming occurrences within a horizon, for the calendar and the forecast. */
export function upcomingOccurrences(
  series: readonly DetectedSeries[],
  from: IsoDate,
  toDate: IsoDate,
): {
  seriesKey: string; name: string; date: IsoDate; amountMinor: bigint;
  type: TxnType; categoryId: string | null; direction: 'outflow' | 'inflow'; accountId: string | null;
}[] {
  const out: ReturnType<typeof upcomingOccurrences> = [];
  for (const s of series) {
    let cursor = s.nextExpectedDate;
    let guard = 0;
    while (cursor <= toDate && guard++ < 400) {
      if (cursor >= from) {
        out.push({
          seriesKey: s.key,
          name: s.name,
          date: cursor,
          amountMinor: s.amountMinor,
          type: s.type,
          categoryId: s.categoryId,
          direction: s.direction,
          accountId: s.accountId,
        });
      }
      cursor = advance(cursor, s.cadence, s.intervalDays);
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Does this occurrence move money into or out of the user's finances as a whole?
 *
 * Paired movements are detected as TWO series — one on the account the money leaves,
 * one on the account it arrives in — with identical names and amounts. Counting both
 * double-counts the movement: "Transfer to savings" and "Transfer from chequing"
 * appeared as two separate upcoming bills, and one $500 investment contribution
 * appeared twice on the calendar.
 *
 * The rule: a transfer or debt payment is internal on both legs. Anything else
 * ARRIVING is internal too, unless it is genuinely new money — income or a refund.
 *
 * This lives here, once, because the forecast, the calendar and the overview all need
 * the same answer and must not each invent their own.
 */
export function isExternalCashMovement(occ: {
  type: TxnType;
  direction: 'outflow' | 'inflow';
}): boolean {
  if (occ.type === 'transfer' || occ.type === 'debt_payment') return false;
  if (occ.direction === 'outflow') return true;
  return occ.type === 'income' || occ.type === 'refund';
}


/* ------------------------------------------------------------------ */
/* Statistics helpers                                                  */
/* ------------------------------------------------------------------ */

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!;
}

export function medianBig(values: readonly bigint[]): bigint {
  if (values.length === 0) return 0n;
  const s = [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2n : s[mid]!;
}

export function meanBig(values: readonly bigint[]): bigint {
  if (values.length === 0) return 0n;
  return sumMinor(values) / BigInt(values.length);
}

/**
 * One list of recurring lines from what the person told us and what we noticed:
 *  - a manual schedule wins over a detected series with the same name (Spotify set
 *    up by hand and Spotify found in the bank count once, not twice);
 *  - names the person said aren't recurring ("Tim Hortons is not a bill") are left
 *    out of detection, every time it would otherwise come back.
 * Names compare loosely: by the caller's key (case, punctuation, store numbers) and by
 * the merchant key detection groups on, so "Claude" typed in by hand and
 * "CLAUDE.AI SUBSCRIPTION" found in the bank are the same thing.
 */
export function mergeRecurring<M extends { name: string }>(
  manual: readonly M[], detected: readonly DetectedSeries[], dismissed: readonly Dismissal[], key: (name: string) => string = normalizeMerchant,
): (M | DetectedSeries)[] {
  const rk = (k: string) => (k ? [`rk:${k}`] : []);
  const both = (name: string) => [key(name), ...rk(recurringKey(name))];
  const taken = new Set(manual.flatMap((m) => both(m.name)));
  // Not recurring: always out. Ended: out unless it was charged again after it ended.
  const no = new Map<string, string | null>();
  for (const d of dismissed) for (const k of both(dismissalName(d))) no.set(k, typeof d === 'string' ? null : d.endedOn);
  const of = (d: DetectedSeries) => [key(d.name), key(d.merchantName), ...rk(d.key.split('|')[0]!), ...rk(recurringKey(d.name))].filter(Boolean);
  const out = (d: DetectedSeries) => of(d).some((k) => taken.has(k) || (no.has(k) && (no.get(k) === null || d.lastSeenDate <= no.get(k)!)));
  return [...manual, ...detected.filter((d) => !out(d))];
}

/** "Not recurring" is a name; "it ended" is a name and the day it ended. */
export type Dismissal = string | { name: string; endedOn: IsoDate };
export const dismissalName = (d: Dismissal) => (typeof d === 'string' ? d : d.name);
