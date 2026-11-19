'use client';

/**
 * How the month adds up, on the website: the same plan as the app.
 *
 *   expected pay − bills and debt − savings = everyday spending
 *
 * Set or change a savings target and see what it does before saving; saving it
 * moves the everyday budget with it, keeping each category's share. Someone
 * without a budget yet gets the split worked out for them, from their own
 * spending where there's history. Reads and writes /api/mobile/budget, which
 * the app uses too, so both always agree.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, CardBody, Input } from '@/components/ui/primitives';

interface Line { id: string; name: string; flexible: boolean; spentMinor: number; planMinor: number | null; averageMinor: number; suggestedMinor: number | null }
interface Plan {
  incomeMinor: number; fixedMinor: number; debtMinor: number; savingsMinor: number; savingsTargetMinor: number | null; goalsMinor: number;
  unassignedSavingsMinor: number; goalsOverTargetMinor: number; flexibleMinor: number; shortfallMinor: number; basis: 'history' | 'typical'; incomeKnown: boolean;
  income: { name: string; monthlyMinor: number }[]; bills: { name: string; monthlyMinor: number; kind: string }[]; goals: { id: string; name: string; monthlyMinor: number }[];
}
interface SavingsPlan { startsOn: string | null; oneMonth: { month: string; minor: number } | null; paused: boolean }
interface Data { savings?: { usualMinor: number | null; thisMonthMinor: number | null; plan: SavingsPlan }; hasPlan: boolean; rollover: boolean; resetsOn: 'month' | 'payday'; plan: Plan; categories: Line[] }

const money = (m: number) => `${m < 0 ? '−' : ''}$${Math.round(Math.abs(m) / 100).toLocaleString('en-CA')}`;
const STEP = 500;
/** Keep each category's share when the total changes ($5 steps, exact total). */
function rescale(lines: { id: string; minor: number }[], total: number) {
  const was = lines.reduce((t, l) => t + l.minor, 0);
  if (!lines.length || was <= 0) return lines;
  const rows = lines.map((l) => ({ id: l.id, minor: Math.floor((Math.max(0, total) * l.minor) / was / STEP) * STEP }));
  const biggest = rows.reduce((a, b) => (b.minor > a.minor ? b : a), rows[0]!);
  biggest.minor += Math.max(0, total) - rows.reduce((t, r) => t + r.minor, 0);
  return rows;
}
function savingsLine(p: Plan) {
  if (p.savingsTargetMinor === null) return p.goalsMinor ? 'What your goals set aside each month' : 'No savings target yet';
  if (p.goalsOverTargetMinor) return `Your goals add up to ${money(p.goalsMinor)}, ${money(p.goalsOverTargetMinor)} more than your ${money(p.savingsTargetMinor)} target`;
  if (p.unassignedSavingsMinor && p.goalsMinor) return `Target ${money(p.savingsTargetMinor)}: ${money(p.goalsMinor)} to goals, ${money(p.unassignedSavingsMinor)} not given to a goal yet`;
  if (p.goalsMinor) return `Target ${money(p.savingsTargetMinor)}, all going to your goals`;
  return `Your target of ${money(p.savingsTargetMinor)} a month`;
}

export function MonthPlan() {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [preview, setPreview] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/mobile/budget', { cache: 'no-store' });
      if (!res.ok) throw new Error();
      setData(await res.json()); setFailed(false);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const wanted = text.trim() === '' || Number.isNaN(Number(text)) ? null : Math.round(Number(text) * 100);
  // As you type, see what the target does to everyday spending. Nothing is saved yet.
  useEffect(() => {
    if (!open || wanted === null) { setPreview(null); return; }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      fetch(`/api/mobile/budget?target=${wanted}`, { cache: 'no-store' }).then((r) => r.json()).then((r: Data) => setPreview(r.plan)).catch(() => setPreview(null));
    }, 300);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [open, wanted]);

  async function post(lines: { id: string; minor: number }[], extra: Record<string, unknown>, message: string) {
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/mobile/budget', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lines: lines.filter((l) => l.minor > 0).map((l) => ({ categoryId: l.id, amount: l.minor / 100 })), rollover: data!.rollover, resetsOn: data!.resetsOn, ...extra }),
      });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That didn’t save. Try again.');
      setNote(message); setOpen(false); setPreview(null);
      await load();
      router.refresh(); // the category list below is drawn on the server
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save. Try again.'); }
    finally { setBusy(false); }
  }

  if (failed) return <p className="text-sm text-[var(--text-muted)]">Couldn’t work out your month just now. Refresh to try again.</p>;
  if (!data) return <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-[var(--surface-2)]" aria-label="Loading your month" />;

  const { plan } = data;
  const shown = preview ?? plan;
  const planned = data.categories.filter((l) => l.planMinor);
  const suggested = data.categories.filter((l) => l.flexible && l.suggestedMinor);

  async function saveTarget() {
    if (wanted === null) return;
    const flexible = (preview ?? plan).flexibleMinor;
    const own = planned.filter((l) => l.flexible).map((l) => ({ id: l.id, minor: l.planMinor! }));
    const kept = planned.filter((l) => !l.flexible).map((l) => ({ id: l.id, minor: l.planMinor! }));
    const msg = flexible === plan.flexibleMinor ? 'Savings target saved.'
      : `Savings target saved. Everyday spending ${flexible < plan.flexibleMinor ? 'went down' : 'went up'} from ${money(plan.flexibleMinor)} to ${money(flexible)}${own.length ? ', spread across your categories the way you had it' : ''}.`;
    await post([...rescale(own, flexible), ...kept], { savingsTarget: wanted / 100 }, msg);
  }

  const Row = ({ label, value, sub, strong = false }: { label: string; value: string; sub?: string; strong?: boolean }) => (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <div>
        <p className={strong ? 'font-semibold' : ''}>{label}</p>
        {sub ? <p className="text-sm text-[var(--text-muted)]">{sub}</p> : null}
      </div>
      <p className={`shrink-0 tabular-nums ${strong ? 'text-2xl font-bold tracking-tight' : ''}`}>{value}</p>
    </div>
  );

  return (
    <Card>
      <CardBody className="pt-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">How your month adds up</h2>
        {!plan.incomeKnown ? (
          <div className="mt-3 space-y-3">
            <p>Add your pay and Pockit works out what’s left for everyday spending after bills and savings.</p>
            <a href="/recurring" className="inline-flex text-sm font-semibold text-[var(--accent)] hover:underline">Add your pay</a>
          </div>
        ) : (
          <div className="mt-1 divide-y divide-[var(--border)]">
            <Row label="Expected pay" value={money(plan.incomeMinor)} sub={plan.income.length ? `${plan.income.map((i) => i.name).join(', ')} · an estimate from your pay schedule` : undefined} />
            <Row label="Bills and fixed costs" value={`−${money(plan.fixedMinor)}`} sub={plan.bills.length ? `${plan.bills.length} recurring ${plan.bills.length === 1 ? 'payment' : 'payments'}${plan.debtMinor ? `, including ${money(plan.debtMinor)} of debt` : ''}` : 'None added yet'} />
            <Row label="Savings" value={`−${money(shown.savingsMinor)}`} sub={savingsLine(shown)} />
            <Row label="For everyday spending" strong value={money(shown.flexibleMinor)}
              sub={shown.shortfallMinor ? `Bills and savings are ${money(shown.shortfallMinor)} more than your pay` : data.hasPlan ? 'Split across your categories below' : 'Ready to split across your categories'} />
          </div>
        )}

        {plan.incomeKnown ? (
          open ? (
            <div className="mt-3 space-y-2.5 border-t border-[var(--border)] pt-4">
              <label htmlFor="savings-target" className="text-sm font-semibold">Save each month</label>
              <div className="flex max-w-xs items-center gap-2">
                <span className="text-[var(--text-muted)]">$</span>
                <Input id="savings-target" aria-label="Monthly savings target" inputMode="decimal" autoFocus value={text}
                  onChange={(e) => setText(e.target.value.replace(/[^\d.]/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') void saveTarget(); }} />
              </div>
              {preview && wanted !== null && preview.flexibleMinor !== plan.flexibleMinor ? (
                <p className="text-sm text-[var(--text-muted)]" aria-live="polite">
                  Everyday spending would go from {money(plan.flexibleMinor)} to <strong className="text-[var(--text)]">{money(preview.flexibleMinor)}</strong> ({preview.flexibleMinor < plan.flexibleMinor ? '−' : '+'}{money(Math.abs(preview.flexibleMinor - plan.flexibleMinor))}).
                </p>
              ) : null}
              <p className="text-sm text-[var(--text-muted)]">Money going to your goals counts toward this, so it’s never taken twice.</p>
              <div className="flex gap-2 pt-1">
                <Button variant="primary" disabled={busy || wanted === null} onClick={() => void saveTarget()}>{busy ? 'Saving…' : 'Save target'}</Button>
                <Button onClick={() => { setOpen(false); setPreview(null); }}>Cancel</Button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => { setText(String((plan.savingsTargetMinor ?? plan.savingsMinor) / 100)); setOpen(true); setNote(null); }}
              className="mt-2 border-t border-[var(--border)] pt-3 text-sm font-semibold text-[var(--accent)] hover:underline">
              {plan.savingsTargetMinor === null ? 'Set a savings target' : 'Change how much you save'}
            </button>
          )
        ) : null}

        {data.savings?.usualMinor ? <SavingsTiming savings={data.savings} onChanged={load} /> : null}

        {plan.incomeKnown && !data.hasPlan && suggested.length ? (
          <div className="mt-5 rounded-2xl bg-[var(--accent-soft)] p-4">
            <p className="font-semibold">A starting split of {money(plan.flexibleMinor)}</p>
            <p className="mt-0.5 text-sm text-[var(--text-muted)]">{plan.basis === 'history' ? 'Based on how you’ve spent over the last few months.' : 'A typical split to start with; it follows your own spending once there’s some history.'}</p>
            <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
              {suggested.map((l) => (
                <li key={l.id} className="flex justify-between gap-3"><span>{l.name}</span><span className="tabular-nums">{money(l.suggestedMinor!)}</span></li>
              ))}
            </ul>
            <Button variant="primary" className="mt-4" disabled={busy}
              onClick={() => void post(suggested.map((l) => ({ id: l.id, minor: l.suggestedMinor! })), {}, `Budget set: ${money(plan.flexibleMinor)} across ${suggested.length} categories.`)}>
              Use this budget
            </Button>
          </div>
        ) : null}

        {note ? <p role="status" className="mt-4 rounded-xl bg-[var(--positive-soft)] px-3 py-2 text-sm">{note}</p> : null}
        {error ? <p role="alert" className="mt-4 text-sm text-[var(--negative)]">{error}</p> : null}
      </CardBody>
    </Card>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * When saving happens (the same controls as the app): now, from next month, or from
 * a date; a different amount for next month only; or paused.
 */
function SavingsTiming({ savings, onChanged }: { savings: NonNullable<Data['savings']>; onChanged: () => Promise<void> }) {
  const today = new Date().toLocaleDateString('en-CA');
  const n = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); n.setUTCMonth(n.getUTCMonth() + 1);
  const next = n.toISOString().slice(0, 10);
  const { plan, usualMinor } = savings;
  const [one, setOne] = useState(plan.oneMonth ? String(plan.oneMonth.minor / 100) : '');
  const [busy, setBusy] = useState(false);
  const save = async (savingsPlan: Record<string, unknown>) => {
    setBusy(true);
    try {
      await fetch('/api/mobile/budget', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lines: [], savingsPlan }) });
      await onChanged();
    } finally { setBusy(false); }
  };
  const starts = plan.startsOn && plan.startsOn > today ? plan.startsOn : null;
  const nextName = MONTHS[Number(next.slice(5, 7)) - 1]!;
  const chip = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-medium ${on ? 'bg-[var(--accent)] text-[var(--on-accent,#fff)]' : 'bg-[var(--surface-2)]'} disabled:opacity-60`;
  return (
    <section className="mt-4 border-t border-[var(--border)] pt-4" aria-label="When you save">
      <p className="text-sm font-semibold">When you save</p>
      <p className="mt-0.5 text-sm text-[var(--text-muted)]">
        {plan.paused ? 'Paused: nothing is set aside until you resume.'
          : starts ? `Starts ${MONTHS[Number(starts.slice(5, 7)) - 1]} ${Number(starts.slice(8, 10))}: nothing set aside before then.`
          : `${money(usualMinor ?? 0)} a month, starting now.`}
        {plan.oneMonth && plan.oneMonth.month >= today.slice(0, 7) ? ` ${money(plan.oneMonth.minor)} in ${MONTHS[Number(plan.oneMonth.month.slice(5, 7)) - 1]}, then back to ${money(usualMinor ?? 0)}.` : ''}
      </p>
      {!plan.paused ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} className={chip(!starts)} onClick={() => void save({ startsOn: null })}>Start now</button>
          <button type="button" disabled={busy} className={chip(starts === next)} onClick={() => void save({ startsOn: next })}>From {nextName} 1</button>
          <label className="flex items-center gap-1.5 text-sm text-[var(--text-muted)]">or from
            <input type="date" min={today} value={starts && starts !== next ? starts : ''} disabled={busy} aria-label="Start saving on"
              onChange={(e) => { if (e.target.value) void save({ startsOn: e.target.value }); }}
              className="h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm text-[var(--text)]" />
          </label>
        </div>
      ) : null}
      {!plan.paused ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <label htmlFor="one-month" className="text-sm text-[var(--text-muted)]">A different amount in {nextName} only: $</label>
          <Input id="one-month" className="w-24" inputMode="decimal" value={one} placeholder={String((usualMinor ?? 0) / 100)} onChange={(e) => setOne(e.target.value.replace(/[^\d.]/g, ''))} />
          <Button disabled={busy || !one} onClick={() => void save({ oneMonth: { month: next.slice(0, 7), amount: Number(one) } })}>Set</Button>
          {plan.oneMonth ? <Button disabled={busy} onClick={() => { setOne(''); void save({ oneMonth: null }); }}>Clear</Button> : null}
        </div>
      ) : null}
      <button type="button" disabled={busy} onClick={() => void save({ paused: !plan.paused })} className="mt-3 text-sm font-semibold text-[var(--accent)] hover:underline">
        {plan.paused ? 'Resume saving' : 'Pause saving'}
      </button>
    </section>
  );
}
