'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge, Button, Card, CardBody, CardHeader, LinkButton } from '@/components/ui/primitives';

/**
 * Banks on the website: what's connected, the open "is this the same account?"
 * questions, transactions still to check, accounts no longer updating, and what was
 * removed with a bank (with Restore). The same server functions as the phone app,
 * so both always agree. Connecting a bank still happens in the app.
 */
export interface BankPanelData {
  connections: { id: string; institution: string | null; status: string; lastSyncedAt: string | null }[];
  reviews: { id: string; kind: 'reconnect' | 'replacement' | 'overlap'; reasons: string[]; held: number; newName: string; existingName: string }[];
  toCheck: number;
  past: { id: string; name: string; count: number; why: string }[];
  removed: { connectionId: string; institution: string | null; on: string; count: number }[];
}

const TITLES = {
  reconnect: 'This looks like an account you had before',
  replacement: 'This may be a replacement for an old card',
  overlap: 'Much of this account’s history is already in Pockit',
} as const;

async function post(path: string, body: unknown) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof json.error === 'string' ? json.error : 'That didn’t save. Nothing was changed.');
  return json;
}

export function BankPanel({ data }: { data: BankPanelData }) {
  const router = useRouter();
  const busyRef = useRef<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // One action at a time; a second click while saving does nothing.
  async function run(key: string, work: () => Promise<string>) {
    if (busyRef.current) return;
    busyRef.current = key; setBusy(key); setError(null); setNote(null);
    try { setNote(await work()); router.refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { busyRef.current = null; setBusy(null); }
  }

  const empty = !data.connections.length && !data.reviews.length && !data.toCheck && !data.past.length && !data.removed.length;
  return (
    <div className="space-y-4">
      {note ? <p role="status" className="rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm">{note}</p> : null}
      {error ? <p role="alert" className="rounded-xl bg-[var(--negative-soft,var(--surface-2))] px-4 py-3 text-sm text-[var(--negative)]">{error}</p> : null}

      {data.reviews.map((r) => (
        <Card key={r.id}>
          <CardHeader title={TITLES[r.kind]} description={r.newName === r.existingName ? `You connected ${r.newName} again.` : `${r.newName} looks like ${r.existingName}.`} />
          <CardBody className="space-y-3 text-sm">
            <ul className="space-y-1 text-[var(--text-muted)]">{r.reasons.map((x) => <li key={x}>• {x}</li>)}</ul>
            {r.held ? <p className="text-[var(--text-muted)]">{r.held} of its transactions look already recorded. They’re left out of your totals until you choose.</p> : null}
            <div className="flex flex-wrap gap-2">
              {(r.kind === 'replacement' ? (['replace', 'merge', 'separate'] as const) : (['merge', 'replace', 'separate'] as const)).map((d, i) => (
                <Button key={d} variant={i === 0 ? 'primary' : 'secondary'} disabled={busy !== null}
                  onClick={() => void run(`${r.id}:${d}`, async () => {
                    const x = await post(`/api/mobile/bank/matches/${r.id}`, { decision: d });
                    return x.alreadyDecided ? 'That was already decided.' : `${d === 'replace' ? 'The new card takes over.' : d === 'merge' ? 'Merged: one history, nothing counted twice.' : 'Added as a separate account.'}${x.stillToCheck ? ` ${x.stillToCheck} close calls left to check.` : ''}`;
                  })}>
                  {busy === `${r.id}:${d}` ? 'Saving…' : d === 'replace' ? 'Replace the previous card' : d === 'merge' ? 'Merge their history' : 'Add as a separate account'}
                </Button>
              ))}
              <LinkButton href={`/accounts/review/${r.id}`} variant="ghost">Review manually</LinkButton>
            </div>
          </CardBody>
        </Card>
      ))}

      {data.toCheck ? (
        <Card>
          <CardHeader title="Possible duplicates" description={`${data.toCheck} transaction${data.toCheck === 1 ? '' : 's'} may already be in Pockit. They’re left out of your totals until you say.`}
            action={<LinkButton href="/accounts/review/check" variant="primary" size="sm">Check them</LinkButton>} />
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Banks" description="Connected read-only through Plaid. Connect a bank in the Pockit app." />
        <CardBody className="space-y-2 text-sm">
          {data.connections.length ? data.connections.map((b) => (
            <div key={b.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] py-2 last:border-0">
              <div className="min-w-0">
                <p className="font-medium">{b.institution ?? 'Bank'}</p>
                <p className="text-xs text-[var(--text-muted)]">{b.status === 'active' ? (b.lastSyncedAt ? `Synced ${new Date(b.lastSyncedAt).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Connected') : b.status === 'reconnect' ? 'Needs you to sign in again (in the app)' : 'Couldn’t sync'}</p>
              </div>
              <LinkButton href={`/accounts/banks/${b.id}`} size="sm">Disconnect…</LinkButton>
            </div>
          )) : <p className="text-[var(--text-muted)]">{empty ? 'No banks connected.' : 'No banks connected now.'}</p>}
        </CardBody>
      </Card>

      {data.past.length ? (
        <Card>
          <CardHeader title="Past accounts" description="No longer updating. Their history still counts in past months; their balances don’t." />
          <CardBody className="space-y-2 text-sm">
            {data.past.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3">
                <span className="font-medium">{p.name}</span>
                <span className="text-right text-xs text-[var(--text-muted)]">{p.why} · {p.count} kept</span>
              </div>
            ))}
          </CardBody>
        </Card>
      ) : null}

      {data.removed.length ? (
        <Card>
          <CardHeader title="Removed with a bank" description="Restoring puts them back. Any already back (the bank was connected again) are skipped." />
          <CardBody className="space-y-2 text-sm">
            {data.removed.map((r) => (
              <div key={r.connectionId} className="flex items-center justify-between gap-3">
                <span>{r.institution ?? 'A bank'} · <span className="text-[var(--text-muted)]">{r.count} removed {r.on}</span></span>
                <Button size="sm" disabled={busy !== null} onClick={() => void run(`restore:${r.connectionId}`, async () => {
                  const x = await post('/api/mobile/bank/removed', { connectionId: r.connectionId });
                  return `${x.restored} restored${x.skipped ? `; ${x.skipped} were already back, so they were skipped` : ''}.`;
                })}>{busy === `restore:${r.connectionId}` ? 'Restoring…' : 'Restore'}</Button>
              </div>
            ))}
          </CardBody>
        </Card>
      ) : null}
      {data.reviews.length ? <p className="text-xs text-[var(--text-subtle)]"><Badge>Tip</Badge> Pockit never merges or deletes anything until you choose.</p> : null}
    </div>
  );
}
