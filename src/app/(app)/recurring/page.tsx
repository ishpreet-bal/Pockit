import type { Metadata } from 'next';
import { requireAuth } from '@/lib/auth/guard';
import { WorkspaceRepo } from '@/lib/data/repository';
import { PageHeader } from '../page-header';
import { Card, CardHeader, CardBody, EmptyState, Badge } from '@/components/ui/primitives';
import { AddSchedule, DeleteSchedule } from './add-schedule';
import { EditSchedule, FoundActions, Undo } from './recurring-actions';
import { CADENCE_LABELS } from '@/lib/finance/schedule';
import type { Cadence } from '@/lib/finance/recurring';
import { buildRecurringView } from '@/lib/finance/view/recurring-view';
import { formatMoney } from '@/lib/money';

export const metadata: Metadata = { title: 'Recurring' };
export const dynamic = 'force-dynamic';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

/**
 * Everything that repeats, the same view as the app (recurring-view.ts): the totals,
 * subscriptions seen once, what Pockit found (detected or suggested) with confirm /
 * it ended / not recurring, what you confirmed (edit, pause), transfers that repeat.
 */
export default async function RecurringPage() {
  const { user, workspace } = await requireAuth();
  const repo = new WorkspaceRepo(user.id, workspace.id, workspace.baseCurrency);
  const cur = workspace.baseCurrency;
  const [d, categories, accounts] = await Promise.all([
    buildRecurringView(repo, user.id, workspace.id, user.timezone), repo.listCategories(), repo.listAccounts(),
  ]);
  const m = (minor: number) => formatMoney(BigInt(Math.round(minor)), cur);
  const choices = categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon, isPrimary: c.parentId === null }));
  const addButton = <AddSchedule categories={choices} accounts={accounts.map((a) => ({ id: a.id, name: a.name }))} today={d.today} />;
  const o = d.overview;
  const nothing = !d.yours.length && !d.found.length && !d.hints.length && !d.moves.length;
  const cadence = (c: string) => CADENCE_LABELS[c as Cadence] ?? 'Repeats';
  const row = 'border-b border-[var(--border)] px-5 py-3 last:border-0';

  return (
    <>
      <PageHeader title="Recurring" description="Bills, subscriptions and pay that repeat, from every account. They feed your calendar, budget and what’s coming up." action={addButton} />
      <div className="space-y-5 px-4 py-4 sm:px-6">
        {nothing ? (
          <Card>
            <EmptyState icon="↻" title="Nothing recurring yet"
              description="Add the bills you already know about (rent, phone, subscriptions) and Pockit works them into your calendar and what’s left to spend. No history needed. Once your bank is connected, Pockit also spots them from your charges."
              action={addButton} />
          </Card>
        ) : null}

        {o.monthlyMinor ? (
          <Card>
            <CardBody className="pt-5">
              <div className="grid gap-5 sm:grid-cols-3">
                <div>
                  <p className="text-sm text-[var(--text-muted)]">Bills and subscriptions</p>
                  <p className="mt-0.5 text-2xl font-semibold tabular-nums">{m(o.monthlyMinor)}<span className="text-sm font-normal text-[var(--text-muted)]"> a month</span></p>
                  <p className="text-xs text-[var(--text-subtle)]">{m(o.annualMinor)} a year</p>
                </div>
                <div>
                  <p className="text-sm text-[var(--text-muted)]">Subscriptions</p>
                  <p className="mt-0.5 text-2xl font-semibold tabular-nums">{m(o.subscriptionsMonthlyMinor)}<span className="text-sm font-normal text-[var(--text-muted)]"> a month</span></p>
                  <p className="text-xs text-[var(--text-subtle)]">{m(o.subscriptionsAnnualMinor)} a year</p>
                </div>
                <div>
                  <p className="text-sm text-[var(--text-muted)]">Due in the next 30 days</p>
                  <p className="mt-0.5 text-2xl font-semibold tabular-nums">{m(o.next30Minor)}</p>
                  <p className="text-xs text-[var(--text-subtle)]">{o.next30Count} payment{o.next30Count === 1 ? '' : 's'}</p>
                </div>
              </div>
              <p className="mt-4 text-xs text-[var(--text-muted)]">
                {[
                  o.obligationsMonthlyMinor > o.monthlyMinor ? `${m(o.obligationsMonthlyMinor)} a month with debt payments` : null,
                  o.newCount ? `${o.newCount} new` : null,
                  o.changedCount ? `${o.changedCount} changed price` : null,
                  o.estimatedCount ? `${o.estimatedCount} still an estimate (charged twice so far)` : null,
                ].filter(Boolean).join(' · ')}
              </p>
            </CardBody>
          </Card>
        ) : null}

        {d.hints.length ? (
          <Card>
            <CardHeader title="Looks like a subscription" description="Charged once so far. Not counted in anything until you say so." />
            <CardBody className="px-0 pb-0">
              <ul>
                {d.hints.map((h) => (
                  <li key={h.key} className={row}>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{h.name}</p>
                        <p className="text-xs text-[var(--text-subtle)]">{short(h.date)}{h.account ? ` on ${h.account}` : ''} · if it’s monthly, next around {short(h.nextIfMonthly)}</p>
                      </div>
                      <p className="shrink-0 text-sm tabular-nums">{m(h.amountMinor)}</p>
                    </div>
                    <FoundActions canEnd={false} confirmLabel="It’s monthly" item={{ name: h.name, amountMinor: h.amountMinor, cadence: 'monthly', next: h.nextIfMonthly, accountId: h.accountId, categoryId: h.categoryId }} />
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : null}

        {d.found.length ? (
          <Card>
            <CardHeader title="Found in your accounts" description="Suggested ones have been charged twice so far and count as an estimate. Confirm one to make it exact." />
            <CardBody className="px-0 pb-0">
              <ul>
                {d.found.map((f) => {
                  const range = f.minMinor !== null && f.maxMinor !== null && f.maxMinor - f.minMinor >= 50 ? `${m(f.minMinor)}–${m(f.maxMinor)}` : m(f.amountMinor);
                  return (
                    <li key={f.key} className={row}>
                      <div className="flex items-center gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="flex items-center gap-2 truncate text-sm font-medium">
                            {f.name}
                            {f.status === 'suggested' ? <Badge>suggested</Badge> : f.isNew ? <Badge>new</Badge> : null}
                            {f.kind === 'income' ? <Badge tone="positive">income</Badge> : null}
                          </p>
                          <p className="text-xs text-[var(--text-subtle)]">
                            {range} · {cadence(f.cadence)} · next {short(f.next)}{f.accounts.length ? ` · ${f.accounts.join(', then ')}` : ''} · seen {f.times} times
                            {f.priceChange ? ` · went ${f.priceChange.toMinor > f.priceChange.fromMinor ? 'up' : 'down'} from ${m(f.priceChange.fromMinor)} to ${m(f.priceChange.toMinor)}` : ''}
                          </p>
                        </div>
                        <p className="shrink-0 text-right text-sm tabular-nums">{m(f.monthlyMinor)}<span className="text-xs text-[var(--text-subtle)]">/mo</span></p>
                      </div>
                      <FoundActions canEnd={f.kind !== 'income'} item={{ name: f.name, amountMinor: f.amountMinor, cadence: f.cadence, next: f.next, income: f.kind === 'income', accountId: f.accountId, categoryId: f.categoryId }} />
                    </li>
                  );
                })}
              </ul>
            </CardBody>
          </Card>
        ) : null}

        {d.yours.length ? (
          <Card>
            <CardHeader title="Confirmed" description="Set up or confirmed by you: exact." />
            <CardBody className="px-0 pb-0">
              <ul>
                {d.yours.map((y) => (
                  <li key={y.id} className={row}>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 truncate text-sm font-medium">
                          {y.name}
                          {y.direction === 'inflow' ? <Badge tone="positive">income</Badge> : null}
                          {y.paused ? <Badge>paused</Badge> : null}
                        </p>
                        <p className="truncate text-xs text-[var(--text-subtle)]">
                          {y.paused ? 'Not counted while paused' : `${cadence(y.cadence)}${y.next ? ` · next ${short(y.next)}` : ''}`}{y.account ? ` · ${y.account}` : ''}{y.category ? ` · ${y.category}` : ''}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm tabular-nums">{m(y.amountMinor)}</p>
                        {y.cadence !== 'monthly' ? <p className="text-xs text-[var(--text-subtle)]">{m(y.monthlyMinor)}/mo</p> : null}
                      </div>
                      <div className="w-16 shrink-0 text-right"><DeleteSchedule id={y.id} name={y.name} /></div>
                    </div>
                    <EditSchedule item={{ id: y.id, name: y.name, amountMinor: y.amountMinor, cadence: y.cadence, next: y.next, paused: !!y.paused }} />
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : null}

        {d.moves.length ? (
          <Card>
            <CardHeader title="Transfers and repayments that repeat" description="Money moved between your own accounts or onto a debt: not a bill, not spending." />
            <CardBody className="px-0 pb-0">
              <ul>
                {d.moves.map((f) => (
                  <li key={f.key} className={`${row} flex items-center gap-3`}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{f.name}</p>
                      <p className="text-xs text-[var(--text-subtle)]">{cadence(f.cadence)} · next {short(f.next)}{f.account ? ` · from ${f.account}` : ''}</p>
                    </div>
                    <p className="shrink-0 text-sm tabular-nums">{m(f.amountMinor)}</p>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>
        ) : null}

        {d.notRecurring.length ? (
          <details className="rounded-2xl border border-[var(--border)] px-5 py-3">
            <summary className="cursor-pointer text-sm text-[var(--text-muted)]">{d.notRecurring.length} you said ended or aren’t recurring</summary>
            <ul className="mt-2">
              {d.notRecurring.map((x) => (
                <li key={x.name} className="flex items-center gap-3 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">{x.name} <span className="text-xs text-[var(--text-subtle)]">{x.endedOn ? `· ended ${short(x.endedOn)}, back if charged again` : '· not counted'}</span></span>
                  <Undo name={x.name} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </>
  );
}
