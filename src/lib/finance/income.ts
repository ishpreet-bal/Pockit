/**
 * Money in this month: what has actually arrived, what is still expected, and
 * nothing counted twice.
 *
 * Expected pay comes from pay schedules; actual money comes from deposits. When a
 * payday's deposit lands, that payday stops being "expected" and is counted once,
 * as received (at the real amount). Deposits are told apart:
 *   - regular pay: filed as Salary, or close in amount to a pay schedule
 *   - extra income: anything else typed as income (a bonus, a gift, an e-Transfer)
 *   - refunds: money back, kept separate from income
 *   - transfers between your own accounts: not income at all
 * A payday that has passed with no matching deposit is "not seen yet", shown but
 * not counted as money you have.
 */

export interface ExpectedPay { seriesKey: string; name: string; date: string; amountMinor: number }
export interface Deposit {
  id: string; date: string; amountMinor: number; name: string;
  type: 'income' | 'refund' | 'transfer' | string;
  categorySlug: string | null;
  /** Set when recurring detection already tied this deposit to a pay series. */
  seriesKey?: string | null;
}

export interface IncomeMonth {
  receivedPay: { id: string; name: string; date: string; amountMinor: number; forDate: string | null }[];
  extra: { id: string; name: string; date: string; amountMinor: number }[];
  refunds: { id: string; name: string; date: string; amountMinor: number }[];
  upcoming: ExpectedPay[];
  /** Paydays that have passed without a matching deposit. */
  notSeen: ExpectedPay[];
  transfersInMinor: number;
  receivedPayMinor: number;
  extraMinor: number;
  refundsMinor: number;
  upcomingMinor: number;
  notSeenMinor: number;
  /** Received (pay + extra) plus still to come; refunds and transfers left out. */
  projectedMinor: number;
}

const WINDOW_DAYS = 5;
const days = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
const near = (a: number, b: number, tolerance: number) => b > 0 && Math.abs(a - b) / b <= tolerance;

export function reconcileIncome(input: { today: string; expected: ExpectedPay[]; deposits: Deposit[] }): IncomeMonth {
  const payAmounts = input.expected.map((e) => e.amountMinor);
  const income = input.deposits.filter((d) => d.amountMinor > 0 && d.type === 'income');
  const isRegular = (d: Deposit) => d.categorySlug === 'salary' || Boolean(d.seriesKey) || (d.categorySlug === null || d.categorySlug === 'income') && payAmounts.some((p) => near(d.amountMinor, p, 0.15));
  const regular = income.filter(isRegular);
  const extra = income.filter((d) => !isRegular(d));

  // Match each expected payday to one regular deposit: same series first, then
  // nearest date within the window and a similar amount.
  const used = new Set<string>();
  const forDate = new Map<string, string>();
  const unmatched: ExpectedPay[] = [];
  for (const e of [...input.expected].sort((a, b) => a.date.localeCompare(b.date))) {
    const candidates = regular
      .filter((d) => !used.has(d.id) && Math.abs(days(d.date, e.date)) <= WINDOW_DAYS && (d.seriesKey === e.seriesKey || near(d.amountMinor, e.amountMinor, 0.15)))
      .sort((a, b) => Number(b.seriesKey === e.seriesKey) - Number(a.seriesKey === e.seriesKey) || Math.abs(days(a.date, e.date)) - Math.abs(days(b.date, e.date)));
    const hit = candidates[0];
    if (hit) { used.add(hit.id); forDate.set(hit.id, e.date); } else unmatched.push(e);
  }
  const upcoming = unmatched.filter((e) => e.date >= input.today);
  const notSeen = unmatched.filter((e) => e.date < input.today);
  const refunds = input.deposits.filter((d) => d.amountMinor > 0 && d.type === 'refund');
  const sum = (xs: { amountMinor: number }[]) => xs.reduce((t, x) => t + x.amountMinor, 0);
  const receivedPayMinor = sum(regular);
  const extraMinor = sum(extra);
  const upcomingMinor = sum(upcoming);
  return {
    receivedPay: regular.map((d) => ({ id: d.id, name: d.name, date: d.date, amountMinor: d.amountMinor, forDate: forDate.get(d.id) ?? null })),
    extra: extra.map((d) => ({ id: d.id, name: d.name, date: d.date, amountMinor: d.amountMinor })),
    refunds: refunds.map((d) => ({ id: d.id, name: d.name, date: d.date, amountMinor: d.amountMinor })),
    upcoming, notSeen,
    transfersInMinor: sum(input.deposits.filter((d) => d.amountMinor > 0 && d.type === 'transfer')),
    receivedPayMinor, extraMinor, refundsMinor: sum(refunds), upcomingMinor, notSeenMinor: sum(notSeen),
    projectedMinor: receivedPayMinor + extraMinor + upcomingMinor,
  };
}
