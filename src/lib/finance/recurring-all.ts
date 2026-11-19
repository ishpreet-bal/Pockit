/**
 * Every recurring line, worked out the same way on every screen: what Pockit found in
 * the bank (all accounts), what the person set up or confirmed, less what they said
 * isn't recurring. Screens that built this themselves drifted: some skipped the
 * category check (so a habit could become a bill), and some added bank-found bills
 * on top of the same ones set up by hand (Claude counted twice).
 */
import type { IsoDate, LedgerTxn } from './types';
import { detectRecurring, mergeRecurring, type DetectedSeries, type Dismissal } from './recurring';
import { manualScheduleToSeries, type ManualSchedule } from './schedule';
import { normalizeMerchant } from './duplicates';

export function allRecurring(input: {
  txns: readonly LedgerTxn[];
  accounts: readonly { id: string; normalBalance: 'debit' | 'credit' }[];
  categories: readonly { id: string; slug: string }[];
  manual: readonly ManualSchedule[];
  dismissed: readonly Dismissal[];
  today: IsoDate;
}): { series: DetectedSeries[]; found: DetectedSeries[]; detected: DetectedSeries[] } {
  const detected = detectRecurring(
    input.txns, input.today, undefined,
    new Map(input.accounts.map((a) => [a.id, a.normalBalance])),
    new Map(input.categories.map((c) => [c.id, c.slug])),
  );
  // Every schedule of yours, paused ones included, holds its name: pausing Claude
  // mustn't let the bank-found Claude back in to be counted instead.
  const paused = new Set(input.manual.filter((m) => !m.isActive).map((m) => `manual:${m.id}`));
  const mine = input.manual.map((m) => manualScheduleToSeries(m, input.today));
  const series = (mergeRecurring(mine, detected, input.dismissed, normalizeMerchant) as DetectedSeries[]).filter((s) => !paused.has(s.key));
  return { series, found: series.filter((s) => !s.key.startsWith('manual:')), detected };
}
