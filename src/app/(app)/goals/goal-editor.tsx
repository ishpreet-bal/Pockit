'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Input } from '@/components/ui/primitives';
import { cn } from '@/lib/ui/cn';

/**
 * Making and changing goals on the website, through the same endpoints as the
 * phone (/api/mobile/goals). A goal can start saving now, next month or in a month
 * you pick; before then it takes nothing from the plan.
 */

const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** The first of the month `n` months after `today`, as YYYY-MM-01. */
function monthAfter(today: string, n: number) {
  const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
const dollars = (v: string) => { const n = Number(v.replace(/[$,\s]/g, '')); return Number.isFinite(n) && n >= 0 ? n : null; };

async function send(url: string, method: 'POST' | 'PATCH', body: Record<string, unknown>) {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'That couldn’t be saved.');
}

/** "Start saving": now, next month, the month after, or a month you choose. */
function StartPicker({ today, value, onChange }: { today: string; value: string | null; onChange: (v: string | null) => void }) {
  const options: [string, string | null][] = [['Now', null], ['Next month', monthAfter(today, 1)], [MON[Number(monthAfter(today, 2).slice(5, 7)) - 1]!, monthAfter(today, 2)]];
  return (
    <div className="flex flex-wrap items-center gap-2">
      {options.map(([label, v]) => (
        <button key={label} type="button" onClick={() => onChange(v)} aria-pressed={value === v}
          className={cn('h-8 rounded-full border px-3 text-xs font-medium', value === v ? 'border-transparent bg-[var(--accent)] text-[var(--on-accent,#fff)]' : 'border-[var(--border-strong)] text-[var(--text-muted)] hover:bg-[var(--surface-2)]')}>
          {label}
        </button>
      ))}
      <input type="month" aria-label="Or pick a month" min={monthAfter(today, 1).slice(0, 7)} value={value ? value.slice(0, 7) : ''}
        onChange={(e) => onChange(e.target.value ? `${e.target.value}-01` : null)}
        className="h-8 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs" />
    </div>
  );
}

export function NewGoal({ today, open: startOpen = false }: { today: string; open?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('');
  const [by, setBy] = useState('');
  const [starts, setStarts] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = dollars(target), s = dollars(saved) ?? 0;
  // Months of saving: from the start month (or now) to the date picked.
  const from = starts ?? monthAfter(today, 0);
  const months = by ? Math.max(1, (Number(by.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(by.slice(5, 7)) - Number(from.slice(5, 7))) : 0;
  const monthly = t && months ? Math.ceil(Math.max(0, t - s) / months) : null;

  if (!open) return <Button variant="primary" onClick={() => setOpen(true)}>New goal</Button>;
  return (
    <form className="w-full space-y-3 rounded-[var(--radius-card,16px)] border border-[var(--border)] bg-[var(--surface)] p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim() || !t) return;
        setBusy(true); setError(null);
        try {
          await send('/api/mobile/goals', 'POST', { name: name.trim(), target: t, saved: s, targetDate: by || null, ...(monthly ? { monthly } : {}), ...(starts ? { startsOn: starts } : {}) });
          setOpen(false); setName(''); setTarget(''); setSaved(''); setBy(''); setStarts(null);
          router.refresh();
        } catch (err) { setError(err instanceof Error ? err.message : 'That couldn’t be saved.'); }
        finally { setBusy(false); }
      }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What are you saving for?" htmlFor="g-name"><Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="A trip to Japan" maxLength={80} autoFocus /></Field>
        <Field label="How much do you need?" htmlFor="g-target"><Input id="g-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="4,000" /></Field>
        <Field label="By when? (optional)" htmlFor="g-by"><Input id="g-by" type="date" min={today} value={by} onChange={(e) => setBy(e.target.value)} /></Field>
        <Field label="Already saved (optional)" htmlFor="g-saved"><Input id="g-saved" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" /></Field>
      </div>
      <div className="space-y-1.5">
        <p className="text-sm font-medium">Start saving</p>
        <StartPicker today={today} value={starts} onChange={setStarts} />
      </div>
      {monthly ? (
        <p className="rounded-[var(--radius-control)] bg-[var(--accent-soft)] px-3 py-2 text-sm">
          About <strong>${monthly.toLocaleString('en-CA')} a month</strong>{starts ? ` from ${monthName(starts)}. Nothing comes off this month’s plan.` : '. It’s added to your plan; change it any time.'}
        </p>
      ) : null}
      {error ? <p className="text-sm text-[var(--negative)]">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy || !name.trim() || !t}>{busy ? 'Saving…' : 'Create goal'}</Button>
        <Button onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

/** One goal's plan: the monthly amount, when saving starts, and pause or resume. */
export function GoalControls({ id, today, monthlyMinor, startsOn, paused }: { id: string; today: string; monthlyMinor: number | null; startsOn: string | null; paused: boolean }) {
  const router = useRouter();
  const [monthly, setMonthly] = useState(monthlyMinor === null ? '' : String(monthlyMinor / 100));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const later = startsOn && startsOn.slice(0, 7) > today.slice(0, 7) ? startsOn : null;

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { await send(`/api/mobile/goals/${id}`, 'PATCH', body); router.refresh(); }
    catch (err) { setError(err instanceof Error ? err.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  };
  const m = dollars(monthly);
  const changed = m !== null && monthly !== '' && Math.round(m * 100) !== (monthlyMinor ?? 0);

  return (
    <div className="mt-3 space-y-2.5 border-t border-[var(--border)] pt-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Each month" htmlFor={`m-${id}`} className="w-36">
          <Input id={`m-${id}`} inputMode="decimal" value={monthly} onChange={(e) => setMonthly(e.target.value)} placeholder="0" disabled={paused} />
        </Field>
        {changed ? <Button variant="primary" disabled={busy} onClick={() => void patch({ monthly: m })}>Save</Button> : null}
        <Button disabled={busy} onClick={() => void patch({ paused: !paused })}>{paused ? 'Resume' : 'Pause'}</Button>
      </div>
      {!paused ? (
        <div className="space-y-1.5">
          <p className="text-xs text-[var(--text-muted)]">{later ? `Starts ${monthName(later)}: nothing comes off your plan before then.` : 'Saving now: it comes off what you can spend each month.'}</p>
          <StartPicker today={today} value={later} onChange={(v) => void patch({ startsOn: v })} />
        </div>
      ) : <p className="text-xs text-[var(--text-muted)]">Paused: nothing is set aside until you resume.</p>}
      {error ? <p className="text-xs text-[var(--negative)]">{error}</p> : null}
    </div>
  );
}
