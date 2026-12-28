import Link from 'next/link';
import type { IncomeMonth } from '@/lib/finance/income';
import { Card, CardBody } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/money';

/**
 * Money in this month, on the website: the same reconciliation as the app. Pay
 * that arrived (matched to its payday), extra income, paydays still expected
 * (an estimate), paydays that passed with no deposit (not counted), and refunds
 * or moves from your own accounts shown but never counted as income.
 */
export function MoneyIn({ m, currency }: { m: IncomeMonth; currency: string }) {
  const money = (minor: number) => formatMoney(BigInt(Math.round(minor)), currency);
  const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const received = m.receivedPayMinor + m.extraMinor;
  const nothing = !received && !m.upcomingMinor && !m.notSeen.length;
  const Row = ({ name, sub, minor, tone, href }: { name: string; sub: string; minor: number; tone: 'in' | 'expected'; href?: string }) => {
    const inner = (
      <>
        <span className="min-w-0"><span className="block truncate">{name}</span><span className="block text-sm text-[var(--text-muted)]">{sub}</span></span>
        <span className={`shrink-0 tabular-nums ${tone === 'in' ? 'text-[var(--positive)]' : 'text-[var(--text-muted)]'}`}>{tone === 'in' ? '+' : ''}{money(minor)}</span>
      </>
    );
    return href
      ? <Link href={href} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2 hover:bg-[var(--surface-2)]">{inner}</Link>
      : <div className="flex items-center justify-between gap-3 py-2">{inner}</div>;
  };
  const label = (t: string) => <p className="mt-3 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">{t}</p>;
  return (
    <Card>
      <CardBody className="pt-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-base font-semibold">Money in this month</h2>
          <span className="text-sm text-[var(--text-muted)]">{money(received)} so far</span>
        </div>
        {nothing ? <p className="mt-2 text-sm text-[var(--text-muted)]">Nothing has come in yet this month, and no payday is left in it. <Link href="/recurring" className="font-medium text-[var(--accent)] hover:underline">Check your pay</Link>.</p> : null}
        {m.receivedPay.length || m.extra.length ? label('Arrived') : null}
        {m.receivedPay.map((x) => <Row key={x.id} name={x.name} sub={`Pay · ${short(x.date)}${x.forDate && x.forDate !== x.date ? ` (for the ${short(x.forDate)} payday)` : ''}`} minor={x.amountMinor} tone="in" href={`/transactions?q=${encodeURIComponent(x.name)}`} />)}
        {m.extra.map((x) => <Row key={x.id} name={x.name} sub={`Extra income · ${short(x.date)}`} minor={x.amountMinor} tone="in" href={`/transactions?q=${encodeURIComponent(x.name)}`} />)}
        {m.upcoming.length ? label('Still expected · estimate') : null}
        {m.upcoming.map((x, i) => <Row key={`u${i}`} name={x.name} sub={`Expected ${short(x.date)}`} minor={x.amountMinor} tone="expected" />)}
        {m.notSeen.map((x, i) => (
          <p key={`n${i}`} className="mt-2 text-sm text-[var(--warning)]">
            {x.name} was expected {short(x.date)} ({money(x.amountMinor)}) and hasn’t shown up yet, so it isn’t counted. If it came in under another name, open that deposit and mark it as pay.
          </p>
        ))}
        <div className="mt-3 flex justify-between border-t border-[var(--border)] pt-3 font-semibold">
          <span>This month, all in</span><span className="tabular-nums">{money(m.projectedMinor)}</span>
        </div>
        <p className="mt-1 text-sm text-[var(--text-muted)]">
          {money(received)} arrived{m.upcomingMinor ? ` + ${money(m.upcomingMinor)} expected` : ''}. A payday counts once: when its deposit lands it moves from expected to arrived.
        </p>
        {m.refundsMinor || m.transfersInMinor ? (
          <p className="mt-1.5 text-sm text-[var(--text-muted)]">
            Not counted as income: {[m.refundsMinor ? `${money(m.refundsMinor)} in refunds` : '', m.transfersInMinor ? `${money(m.transfersInMinor)} moved in from your own accounts` : ''].filter(Boolean).join(' and ')}.
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
