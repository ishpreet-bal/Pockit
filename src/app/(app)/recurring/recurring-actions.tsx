'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';

const pill = 'rounded-full px-3 py-1 text-xs font-medium transition hover:opacity-80 disabled:opacity-50';

function useAct() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  async function act(url: string, init: { method: string; body: unknown }): Promise<boolean> {
    setBusy(true); setError(null);
    try {
      const res = await fetch(url, { method: init.method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(init.body) });
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'That couldn’t be saved.');
      startTransition(() => router.refresh());
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); return false; }
    finally { setBusy(false); }
  }
  return { busy, error, act };
}

/** Confirm (it becomes yours, exact and editable), it ended, or it isn't recurring. */
export function FoundActions({ item, canEnd = true, confirmLabel = 'Confirm' }: {
  item: { name: string; amountMinor: number; cadence: string; next: string; income?: boolean; accountId: string | null; categoryId: string | null };
  canEnd?: boolean; confirmLabel?: string;
}) {
  const { busy, error, act } = useAct();
  const confirm = () => act('/api/schedules', { method: 'POST', body: {
    name: item.name, amount: String(item.amountMinor / 100), cadence: item.cadence === 'custom' ? 'monthly' : item.cadence, startDate: item.next,
    direction: item.income ? 'inflow' : 'outflow', accountId: item.accountId, categoryId: item.categoryId,
    ...(item.cadence === 'monthly' ? { dayOfMonth: Number(item.next.slice(8)) } : {}),
  } });
  const dismiss = (action: 'ended' | 'not-recurring') => act('/api/mobile/recurring', { method: 'POST', body: { action, name: item.name } });
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={() => void confirm()} className={`${pill} bg-[var(--accent-soft)] text-[var(--accent)]`}>{confirmLabel}</button>
      {canEnd ? <button type="button" disabled={busy} onClick={() => void dismiss('ended')} className={`${pill} bg-[var(--surface-2)] text-[var(--text)]`}>It ended</button> : null}
      <button type="button" disabled={busy} onClick={() => void dismiss('not-recurring')} className={`${pill} bg-[var(--surface-2)] text-[var(--text)]`}>{canEnd ? 'Not recurring' : 'Not a subscription'}</button>
      {error ? <span className="text-xs text-[var(--negative)]">{error}</span> : null}
    </div>
  );
}

export function Undo({ name }: { name: string }) {
  const { busy, act } = useAct();
  return <button type="button" disabled={busy} onClick={() => void act('/api/mobile/recurring', { method: 'POST', body: { action: 'restore', name } })} className="text-xs font-medium text-[var(--accent)] hover:underline">Undo</button>;
}

const CADENCES = [['monthly', 'Every month'], ['weekly', 'Every week'], ['biweekly', 'Every 2 weeks'], ['semimonthly', 'Twice a month'], ['quarterly', 'Every 3 months'], ['annual', 'Every year']] as const;

/** Correct a confirmed one: amount, how often, the next date; pause or resume it. */
export function EditSchedule({ item }: { item: { id: string; name: string; amountMinor: number; cadence: string; next: string | null; paused: boolean } }) {
  const { busy, error, act } = useAct();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(item.amountMinor / 100));
  const [cadence, setCadence] = useState(item.cadence);
  const [next, setNext] = useState(item.next ?? '');
  if (!open) {
    return (
      <span className="flex items-center gap-3 text-xs">
        <button type="button" onClick={() => setOpen(true)} className="-mx-2 rounded px-2 py-2 text-[var(--text-muted)] hover:text-[var(--text)] hover:underline">Edit</button>
        <button type="button" disabled={busy} onClick={() => void act(`/api/schedules/${item.id}`, { method: 'PATCH', body: { status: item.paused ? 'active' : 'paused' } })}
          className="-mx-2 rounded px-2 py-2 text-[var(--text-muted)] hover:text-[var(--text)] hover:underline">{item.paused ? 'Resume' : 'Pause'}</button>
      </span>
    );
  }
  const field = 'h-8 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm';
  return (
    <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={(e) => {
      e.preventDefault();
      void act(`/api/schedules/${item.id}`, { method: 'PATCH', body: {
        amount, ...(cadence !== item.cadence ? { cadence } : {}), ...(next && next !== item.next ? { nextDate: next } : {}),
      } }).then((ok) => { if (ok) setOpen(false); });
    }}>
      <label className="text-xs text-[var(--text-muted)]">Amount<br /><input className={`${field} w-24`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label={`Amount for ${item.name}`} /></label>
      <label className="text-xs text-[var(--text-muted)]">How often<br />
        <select className={field} value={cadence} onChange={(e) => setCadence(e.target.value)}>{CADENCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      </label>
      <label className="text-xs text-[var(--text-muted)]">Next one<br /><input type="date" className={field} value={next} onChange={(e) => setNext(e.target.value)} /></label>
      <button type="submit" disabled={busy} className={`${pill} bg-[var(--accent-soft)] text-[var(--accent)]`}>Save</button>
      <button type="button" onClick={() => setOpen(false)} className="text-xs text-[var(--text-muted)] hover:underline">Cancel</button>
      {error ? <span className="w-full text-xs text-[var(--negative)]">{error}</span> : null}
    </form>
  );
}
