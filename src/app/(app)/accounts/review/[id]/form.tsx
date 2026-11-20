'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Card, CardBody, CardHeader } from '@/components/ui/primitives';
import { formatMoney } from '@/lib/money';

type Side = { id: string; date: string; name: string; bankText: string; category: string | null; account: string | null; amountMinor: number };
type Pair = { id: string; confidence: 'certain' | 'likely' | 'unsure'; reasons: string[]; incoming: Side; existing: Side };
type Account = { name: string; mask: string | null; count: number; first: string | null; last: string | null; isActive: boolean; connected: boolean } | null;
type Match = { id: string; kind: 'reconnect' | 'replacement' | 'overlap'; reasons: string[]; newAccount: Account; existingAccount: Account } | null;
type Call = 'same' | 'both' | 'open';

const CHOICES = [
  { value: 'replace', title: 'Replace the previous card', detail: 'The new one is used from now on; the old one keeps its history but stops counting toward what you owe or have.' },
  { value: 'merge', title: 'Merge their history', detail: 'One account. Transactions already in Pockit stay as they are, with your categories; only new ones are added.' },
  { value: 'separate', title: 'Add as a separate account', detail: 'Different accounts. Everything from the new one is added, even what looks the same.' },
] as const;
const money = (m: number) => formatMoney(BigInt(m), 'CAD');

export function ReviewForm({ match, pairs }: { match: Match; pairs: Pair[] }) {
  const router = useRouter();
  const [calls, setCalls] = useState<Map<string, Call>>(() => new Map(pairs.map((p) => [p.id, p.confidence === 'unsure' ? 'open' : 'same'])));
  const [decision, setDecision] = useState<(typeof CHOICES)[number]['value']>(match?.kind === 'replacement' ? 'replace' : 'merge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false);
  const ids = (c: Call) => [...calls].filter(([, v]) => v === c).map(([k]) => k);

  async function save() {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError(null);
    try {
      const res = match
        ? await fetch(`/api/mobile/bank/matches/${match.id}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decision, duplicate: ids('same'), distinct: ids('both') }) })
        : await fetch('/api/mobile/bank/pairs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ decisions: [...ids('same').map((id) => ({ id, status: 'duplicate' })), ...ids('both').map((id) => ({ id, status: 'distinct' }))] }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? 'That didn’t save. Nothing was changed.');
      router.push('/accounts'); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { sending.current = false; setBusy(false); }
  }

  const box = (label: string, a: Account) => a ? (
    <div className="flex-1 rounded-xl bg-[var(--surface-2)] p-3 text-sm">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className="font-medium">{a.name}{a.mask && !a.name.includes(a.mask) ? ` ••${a.mask}` : ''}</p>
      <p className="text-xs text-[var(--text-muted)]">{a.count} transactions{a.first && a.last ? ` · ${a.first} to ${a.last}` : ''}</p>
      <p className="text-xs text-[var(--text-muted)]">{a.connected ? 'Connected' : a.isActive ? 'Not connected' : 'No longer updating'}</p>
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      {match ? (
        <Card>
          <CardBody className="space-y-3 pt-4">
            <div className="flex flex-col gap-2 sm:flex-row">{box('Already in Pockit', match.existingAccount)}{box('Just connected', match.newAccount)}</div>
            <ul className="space-y-1 text-sm text-[var(--text-muted)]">{match.reasons.map((r) => <li key={r}>• {r}</li>)}</ul>
          </CardBody>
        </Card>
      ) : <p className="text-sm text-[var(--text-muted)]">These look like transactions already in Pockit, but it wasn’t sure enough to decide. They’re out of your totals until you say.</p>}

      {match ? (
        <fieldset className="space-y-2">
          <legend className="mb-1 text-sm font-medium">What should Pockit do?</legend>
          {CHOICES.map((o) => (
            <label key={o.value} className={`flex cursor-pointer gap-3 rounded-2xl border p-4 ${decision === o.value ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-[var(--surface)]'}`}>
              <input type="radio" name="decision" checked={decision === o.value} onChange={() => setDecision(o.value)} className="mt-1" />
              <span><span className="block font-medium">{o.title}</span><span className="block text-sm text-[var(--text-muted)]">{o.detail}</span></span>
            </label>
          ))}
        </fieldset>
      ) : null}

      <Card>
        <CardHeader title={`${pairs.length} that look the same`} description="Click one to change Pockit’s call. “Same purchase” keeps the one already in Pockit; “Both real” adds the new one too." />
        <CardBody className="px-0 pb-0">
          <ul className="divide-y divide-[var(--border)]">
            {pairs.map((p) => {
              const call = calls.get(p.id) ?? 'open';
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => setCalls((m) => new Map(m).set(p.id, call === 'same' ? 'both' : 'same'))} className="grid w-full grid-cols-[1fr_auto] gap-x-4 gap-y-1 px-5 py-3 text-left text-sm hover:bg-[var(--surface-2)]">
                    <span><span className="text-xs text-[var(--text-muted)]">In Pockit · {p.existing.date}{p.existing.account ? ` · ${p.existing.account}` : ''}</span><br />{p.existing.bankText}</span>
                    <span className="tabular-nums">{money(p.existing.amountMinor)}</span>
                    <span><span className="text-xs text-[var(--text-muted)]">New · {p.incoming.date}{p.incoming.account ? ` · ${p.incoming.account}` : ''}</span><br />{p.incoming.bankText}</span>
                    <span className="tabular-nums">{money(p.incoming.amountMinor)}</span>
                    <span className={`w-fit rounded-full px-2 py-0.5 text-xs ${call === 'same' ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'border border-[var(--border)]'}`}>
                      {call === 'same' ? 'Same purchase' : call === 'both' ? 'Both real' : 'Not sure yet'}{p.confidence === 'unsure' ? ' · a close call' : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </CardBody>
      </Card>
      {error ? <p role="alert" className="text-sm text-[var(--negative)]">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" disabled={busy} onClick={() => router.back()}>Not now</Button>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : match ? 'Confirm' : 'Save'}</Button>
      </div>
    </div>
  );
}
