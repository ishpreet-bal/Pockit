/**
 * When saving happens, not just how much.
 *
 * Someone in their first month may want to start saving now, next month, or on a
 * date (after a big bill is paid); to save a different amount next month only; or to
 * pause for a while. Stored with the budget's savings target, applied month by month:
 * the plan and the budget use what applies to the month in front of them.
 */
import type { IsoDate } from './types';

export interface SavingsPlan {
  /** Saving starts on this date: months before it save nothing. */
  startsOn: IsoDate | null;
  /** A different amount for one month ("YYYY-MM"), then back to the usual. */
  oneMonth: { month: string; minor: number } | null;
  /** Paused: nothing is set aside until it's resumed. */
  paused: boolean;
}

export const NO_PLAN: SavingsPlan = { startsOn: null, oneMonth: null, paused: false };

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function readSavingsPlan(answers: unknown): SavingsPlan {
  const raw = (answers as { savingsPlan?: Record<string, unknown> } | null | undefined)?.savingsPlan;
  if (!raw || typeof raw !== 'object') return NO_PLAN;
  const one = raw.oneMonth as { month?: unknown; minor?: unknown } | null | undefined;
  return {
    startsOn: isDate(raw.startsOn) ? raw.startsOn : null,
    oneMonth: one && typeof one.month === 'string' && /^\d{4}-\d{2}$/.test(one.month) && typeof one.minor === 'number' && one.minor >= 0
      ? { month: one.month, minor: Math.round(one.minor) } : null,
    paused: raw.paused === true,
  };
}

/** What's set aside in the month that contains `day`. */
export function savingsForMonth(baseMinor: number | null, plan: SavingsPlan, day: IsoDate): number | null {
  if (baseMinor === null && !plan.oneMonth) return null;
  if (plan.paused) return 0;
  const month = day.slice(0, 7);
  if (plan.startsOn && plan.startsOn.slice(0, 7) > month) return 0;
  if (plan.oneMonth && plan.oneMonth.month === month) return plan.oneMonth.minor;
  return baseMinor;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** In words, for the plan screens: "Starts Dec 1", "$300 in December, then $200", "Paused". */
export function describeSavingsPlan(baseMinor: number | null, plan: SavingsPlan, today: IsoDate, money: (m: number) => string): string | null {
  const monthName = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1]!;
  if (plan.paused) return 'Paused: nothing set aside until you resume';
  const parts: string[] = [];
  if (plan.startsOn && plan.startsOn > today) parts.push(`Starts ${monthName(plan.startsOn.slice(0, 7)).slice(0, 3)} ${Number(plan.startsOn.slice(8, 10))}`);
  if (plan.oneMonth && plan.oneMonth.month >= today.slice(0, 7)) {
    parts.push(`${money(plan.oneMonth.minor)} in ${monthName(plan.oneMonth.month)}${baseMinor !== null ? `, then ${money(baseMinor)}` : ''}`);
  }
  return parts.length ? parts.join(' · ') : null;
}
