/**
 * How Pockit says dates and schedules, in one place so every screen reads the
 * same: "Due on the 1st of each month", "Paid every other Friday".
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 1st, 2nd, 3rd, 4th … 11th, 12th, 13th … 21st, 22nd, 23rd, 101st, 111th. */
export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** A day of the month as a chip says it: "1st" … "30th", and 31 is "Last day". */
export const dayLabel = (d: number) => (d >= 31 ? 'Last day' : ordinal(d));

/** "on the 15th of each month" / "on the last day of each month". */
export const ofEachMonth = (d: number) => (d >= 31 ? 'on the last day of each month' : `on the ${ordinal(d)} of each month`);

/** "Due on the 15th of each month" (or "Paid …" for money coming in). */
export const monthlyLine = (d: number, inflow = false) => `${inflow ? 'Paid' : 'Due'} ${ofEachMonth(d)}`;

const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
const real = (iso: string | null | undefined): iso is string => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(at(iso).getTime());

/**
 * A schedule in plain words, from its cadence and next date:
 *   monthly → "Due on the 1st of each month"
 *   weekly → "Due every Friday", biweekly → "Due every other Friday"
 *   semimonthly → "Due twice a month", quarterly → "Due every 3 months"
 *   annual → "Due every year on Mar 4"
 * Without a usable date it falls back to the cadence alone ("Due monthly").
 */
export function scheduleLine(cadence: string, next: string | null | undefined, inflow = false, dayOfMonth?: number | null): string {
  const verb = inflow ? 'Paid' : 'Due';
  const d = real(next) ? at(next) : null;
  switch (cadence) {
    case 'monthly': {
      const day = dayOfMonth ?? (d ? d.getUTCDate() : null);
      return day ? monthlyLine(day, inflow) : `${verb} monthly`;
    }
    case 'weekly': return d ? `${verb} every ${WEEKDAYS[d.getUTCDay()]}` : `${verb} weekly`;
    case 'biweekly': return d ? `${verb} every other ${WEEKDAYS[d.getUTCDay()]}` : `${verb} every 2 weeks`;
    case 'semimonthly': return `${verb} twice a month`;
    case 'quarterly': return `${verb} every 3 months`;
    case 'annual': return d ? `${verb} every year on ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` : `${verb} yearly`;
    default: return `${verb} regularly`;
  }
}
