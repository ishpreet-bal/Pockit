/**
 * A goal can start in a later month ("start saving for the trip in January").
 * Before then it asks nothing of the plan; from then on, its usual monthly amount.
 */

/** True while `month` ("YYYY-MM") is before the goal's first month. */
export const startsLater = (startsOn: string | null | undefined, month: string): boolean =>
  Boolean(startsOn) && startsOn!.slice(0, 7) > month;

/** What the goal takes from the plan in `month`. */
export const monthlyIn = (monthlyMinor: number, startsOn: string | null | undefined, month: string): number =>
  startsLater(startsOn, month) ? 0 : monthlyMinor;

/** The first of a month, from "YYYY-MM" or a date. */
export const firstOfMonth = (v: string): string => `${v.slice(0, 7)}-01`;

/**
 * Where a "you'll get there in…" projection counts from: today, or for a goal that
 * starts later, the month before it starts (its first month then counts as month one).
 */
export function projectionFrom(today: string, startsOn: string | null | undefined): string {
  if (!startsLater(startsOn, today.slice(0, 7))) return today;
  const d = new Date(`${startsOn!.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 10);
}

/** A start in this month or earlier is just "now" (null); a later one is kept as the 1st of its month. */
export function startMonth(v: string | null | undefined, today: string): string | null {
  if (!v) return null;
  return v.slice(0, 7) > today.slice(0, 7) ? firstOfMonth(v) : null;
}

/** The day a goal's "needed each month" counts from: today, or its start for a goal that starts later. */
export const mathDay = (today: string, startsOn: string | null | undefined): string =>
  startsLater(startsOn, today.slice(0, 7)) ? startsOn! : today;
