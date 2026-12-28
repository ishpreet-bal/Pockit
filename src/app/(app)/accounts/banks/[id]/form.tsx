'use client';

import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, CardBody, CardHeader, Input } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/money';

interface History {
  id: string; institution: string | null;
  accounts: { id: string; name: string; count: number; first: string | null; last: string | null }[];
  transactions: { id: string; accountId: string; date: string; name: string; category: string | null; amountMinor: number }[];
}
type Mode = 'keep' | 'remove' | 'select';

const OPTIONS: { value: Mode; title: string; detail: string }[] = [
  { value: 'keep', title: 'Keep them', detail: 'Your spending, budgets and reports for past months stay exactly as they are.' },
  { value: 'remove', title: 'Remove them', detail: 'They leave your records, and past months’ spending goes down by what they add up to. They can be restored later.' },
  { value: 'select', title: 'Choose which to keep', detail: 'Keep some and remove the rest.' },
];

/** The website's version of the app's disconnect screen: explicit, with the consequences in words. */
export function DisconnectForm({ history, currency }: { history: History; currency: string }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('keep');
  const [keep, setKeep] = useState<Set<string>>(() => new Set(history.transactions.map((t) => t.id)));
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const total = history.transactions.length;
  const keeping = mode === 'keep' ? total : mode === 'remove' ? 0 : keep.size;
  const removing = total - keeping;
  const filtered = useMemo(() => history.transactions.filter((t) => !q.trim() || `${t.name} ${t.category ?? ''}`.toLowerCase().includes(q.trim().toLowerCase())), [history, q]);
  const name = history.institution ?? 'this bank';

  async function go() {
    if (sending.current) return;
    if (removing && !window.confirm(`Remove ${removing} transaction${removing === 1 ? '' : 's'}? They’ll leave your spending, budgets and reports. You can restore them later from Accounts.`)) return;
    sending.current = true; setBusy(true); setError(null);
    try {
      const res = await fetch(`/api/mobile/bank/${history.id}/disconnect`, { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(mode === 'select' ? { mode, keepIds: [...keep] } : { mode }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'Couldn’t disconnect. Nothing was changed.');
      router.push('/accounts'); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t disconnect.'); }
    finally { sending.current = false; setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-1 pt-4 text-sm">
          <p>{name} will stop updating, and {history.accounts.length === 1 ? 'its account stops' : `its ${history.accounts.length} accounts stop`} counting as money you have.</p>
          {history.accounts.map((a) => <p key={a.id} className="text-[var(--text-muted)]">{a.name} · {a.count} transactions{a.first && a.last ? ` · ${a.first} to ${a.last}` : ''}</p>)}
        </CardBody>
      </Card>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">What happens to its {total} transactions?</legend>
        {OPTIONS.map((o) => (
          <label key={o.value} className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${mode === o.value ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
            <input type="radio" name="mode" value={o.value} checked={mode === o.value} onChange={() => setMode(o.value)} className="mt-1" />
            <span><span className="block font-medium">{o.title}</span><span className="block text-sm text-[var(--text-muted)]">{o.detail}</span></span>
          </label>
        ))}
      </fieldset>
      {mode === 'select' ? (
        <Card>
          <CardHeader title="Tick the ones to keep" action={
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setKeep((k) => new Set([...k, ...filtered.map((t) => t.id)]))}>Keep {q ? 'these' : 'all'}</Button>
              <Button size="sm" onClick={() => setKeep((k) => { const n = new Set(k); for (const t of filtered) n.delete(t.id); return n; })}>Remove {q ? 'these' : 'all'}</Button>
            </div>} />
          <CardBody className="space-y-2">
            <Input placeholder="Search these transactions" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search these transactions" />
            <ul className="max-h-[28rem] divide-y divide-[var(--border)] overflow-auto">
              {filtered.map((t) => (
                <li key={t.id}>
                  <label className="flex cursor-pointer items-center gap-3 py-2 text-sm">
                    <input type="checkbox" checked={keep.has(t.id)} onChange={() => setKeep((k) => { const n = new Set(k); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} />
                    <span className="min-w-0 flex-1"><span className="block font-medium">{t.name}</span><span className="block text-xs text-[var(--text-muted)]">{t.date}{t.category ? ` · ${t.category}` : ''}</span></span>
                    <span className={`tabular-nums ${keep.has(t.id) ? '' : 'text-[var(--text-subtle)] line-through'}`}>{formatMoney(BigInt(t.amountMinor), currency)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      <p className="text-center text-sm text-[var(--text-muted)]">{removing === 0 ? `Keeping all ${total}.` : keeping === 0 ? `Removing all ${total}.` : `Keeping ${keeping}, removing ${removing}.`}</p>
      {error ? <p role="alert" className="text-sm text-[var(--negative)]">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => router.back()}>Cancel</Button>
        <Button variant={removing ? 'danger' : 'primary'} disabled={busy} onClick={() => void go()}>{busy ? 'Disconnecting…' : removing ? `Disconnect and remove ${removing}` : 'Disconnect and keep history'}</Button>
      </div>
    </div>
  );
}
