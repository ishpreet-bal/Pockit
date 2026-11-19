'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button, Card, CardBody, Input, ProgressBar } from '@/components/ui/primitives';
import { cn } from '@/lib/ui/cn';

/**
 * Together on the website: the same shared spaces as the phone, through the same
 * endpoints (/api/mobile/spaces…). Start or join a space; invite by email or link;
 * see who's in and who's still invited; the shared budget, who paid what, how it
 * splits, who owes whom, and record that someone paid someone back. Recording a
 * payment is only a record: Pockit never moves money. What anyone can see or change
 * is decided by the database (row-level security), not by this page.
 */

interface Space { id: string; name: string; kind: 'personal' | 'business' | 'household'; role: string; members: { name: string; you: boolean }[] }
interface Detail {
  id: string; name: string; currency: string; you: string; owner: boolean;
  members: { userId: string; name: string; role: string; you: boolean }[];
  invites: { code: string; email: string | null; expiresAt: string; kind: 'email' | 'link' | 'code' }[];
  split: { mode: 'equal' | 'custom'; people: { userId: string; name: string; pct: number }[] };
  budget: { totalMinor: number; spentMinor: number; remainingMinor: number } | null;
  thisMonth: { spentMinor: number; contributions: { userId: string; name: string; paidMinor: number; pct: number }[] };
  balances: { totalMinor: number; people: { id: string; name: string; paidMinor: number; shareMinor: number; balanceMinor: number }[]; settle: { fromId: string; from: string; toId: string; to: string; amountMinor: number }[] };
  recent: { id: string; name: string; date: string; amountMinor: number; by: string | null }[];
  upcoming: { name: string; date: string; amountMinor: number }[];
  settlements: { id: string; from: string; to: string; amountMinor: number; date: string; note: string | null; yours: boolean }[];
}
interface Friends { people: { key: string; name: string; netMinor: number }[]; owesYouMinor: number; youOweMinor: number }

let currency = 'CAD';
const money = (m: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency, minimumFractionDigits: m % 100 ? 2 : 0, maximumFractionDigits: 2 }).format(m / 100);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

async function call<T>(path: string, body?: Record<string, unknown>, space?: string): Promise<T> {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { 'content-type': 'application/json', ...(space ? { 'x-pockit-space': space } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({})) as T & { error?: string };
  if (!res.ok) throw new Error(json.error ?? 'That didn’t work. Try again.');
  return json;
}

export function TogetherClient({ activeId }: { activeId: string }) {
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [friends, setFriends] = useState<Friends | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await call<{ spaces: Space[] }>('/api/mobile/spaces');
      setSpaces(s.spaces);
      // Friends you split with belong to your personal space.
      const personal = s.spaces.find((x) => x.kind === 'personal');
      setFriends(await call<Friends>('/api/mobile/friends', undefined, personal?.id).catch(() => null));
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load this.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Switching sets the active-space cookie; a full load then shows everything for that
  // space at once (a client-side push plus refresh to the same page can race).
  const use = async (id: string, then = '/overview') => {
    await fetch('/api/workspace/switch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspaceId: id }) });
    window.location.assign(then);
  };

  if (!spaces) return <p className="px-4 py-8 text-sm text-[var(--text-muted)] sm:px-6">{error ?? 'Loading…'}</p>;
  const shared = spaces.filter((s) => s.kind === 'household');
  const net = friends ? friends.owesYouMinor - friends.youOweMinor : 0;

  return (
    <div className="grid gap-4 px-4 py-4 sm:px-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        {shared.map((s) => <SpaceCard key={s.id} space={s} active={s.id === activeId} onUse={use} onChanged={load} />)}
        <StartOrJoin first={!shared.length} onDone={async (id) => { await load(); if (id) await use(id, '/together'); }} />
      </div>

      <aside className="space-y-4">
        <Card>
          <CardBody className="pt-4">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--text-muted)]">{net > 0 ? 'Coming back to you' : net < 0 ? 'You owe overall' : 'All square'}</p>
            <p className={cn('mt-1 text-2xl font-semibold tabular-nums', net < 0 && 'text-[var(--negative)]')}>{money(Math.abs(net))}</p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
              <div className="rounded-[var(--radius-control)] bg-[var(--surface-2)] px-3 py-2"><p className="text-xs text-[var(--text-muted)]">Owed to you</p><p className="font-semibold tabular-nums text-[var(--positive)]">{money(friends?.owesYouMinor ?? 0)}</p></div>
              <div className="rounded-[var(--radius-control)] bg-[var(--surface-2)] px-3 py-2"><p className="text-xs text-[var(--text-muted)]">You owe</p><p className="font-semibold tabular-nums">{money(friends?.youOweMinor ?? 0)}</p></div>
            </div>
            <p className="mt-3 text-sm font-medium">Friends you split with</p>
            {friends?.people.length ? (
              <ul className="mt-1 divide-y divide-[var(--border)] text-sm">
                {friends.people.map((p) => (
                  <li key={p.key} className="flex items-center justify-between py-2">
                    <span>{p.name}</span>
                    <span className={cn('tabular-nums', p.netMinor < 0 ? 'text-[var(--negative)]' : p.netMinor > 0 ? 'text-[var(--positive)]' : 'text-[var(--text-muted)]')}>
                      {p.netMinor === 0 ? 'even' : `${p.netMinor > 0 ? 'owes you' : 'you owe'} ${money(Math.abs(p.netMinor))}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-1 text-sm text-[var(--text-muted)]">When you split a purchase with someone in the app, they show up here.</p>}
          </CardBody>
        </Card>
        <p className="px-1 text-xs text-[var(--text-subtle)]">Only what you put in a shared space is shared. Your personal accounts and purchases stay private, and the database enforces that, not just this page.</p>
      </aside>
    </div>
  );
}

/** One shared space, everything about it on one card. */
function SpaceCard({ space, active, onUse, onChanged }: { space: Space; active: boolean; onUse: (id: string, then?: string) => Promise<void>; onChanged: () => Promise<void> }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const x = await call<Detail>(`/api/mobile/spaces/${space.id}`); currency = x.currency || currency; setD(x); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load this space.'); }
  }, [space.id]);
  useEffect(() => { void load(); }, [load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError(null);
    try { const r = await call<Record<string, unknown>>(`/api/mobile/spaces/${space.id}`, body); await load(); return r; }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work.'); return null; }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <CardBody className="pt-4">
        <div className="flex flex-wrap items-center gap-3">
          <Faces names={space.members.map((m) => (m.you ? 'You' : m.name))} />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold">{space.name}</h2>
            <p className="truncate text-sm text-[var(--text-muted)]">{space.members.map((m) => (m.you ? 'You' : m.name)).join(', ')}</p>
          </div>
          {active ? <span className="rounded-full bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--accent)]">You’re in this space</span>
            : <Button size="sm" onClick={() => void onUse(space.id)}>Open space</Button>}
        </div>

        {!d ? <p className="mt-3 text-sm text-[var(--text-muted)]">{error ?? 'Loading…'}</p> : (
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <Panel title="Shared budget this month">
              {d.budget ? (
                <>
                  <p className="text-xl font-semibold tabular-nums">{money(d.budget.remainingMinor)} left</p>
                  <ProgressBar fraction={d.budget.totalMinor ? Math.min(1, d.budget.spentMinor / d.budget.totalMinor) : 0} className="mt-2" tone={d.budget.remainingMinor < 0 ? 'negative' : 'accent'} />
                  <p className="mt-1.5 text-xs text-[var(--text-muted)]">{money(d.budget.spentMinor)} spent of {money(d.budget.totalMinor)}</p>
                </>
              ) : <p className="text-sm text-[var(--text-muted)]">No shared budget yet. {money(d.thisMonth.spentMinor)} spent together this month.</p>}
              <button type="button" onClick={() => void onUse(space.id, '/budget')} className="mt-2 text-sm font-medium text-[var(--accent)] hover:underline">{d.budget ? 'Change the budget' : 'Set a shared budget'}</button>
            </Panel>

            <Panel title="Who paid this month">
              {d.thisMonth.spentMinor ? (
                <ul className="space-y-1.5 text-sm">
                  {d.thisMonth.contributions.map((c) => (
                    <li key={c.userId} className="flex items-center gap-2">
                      <span className="w-24 truncate">{c.name}</span>
                      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-2)]"><span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${c.pct}%` }} /></span>
                      <span className="w-20 text-right tabular-nums">{money(c.paidMinor)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-[var(--text-muted)]">Nothing shared spent yet this month.</p>}
            </Panel>

            <Panel title="Who owes whom">
              {d.balances.settle.length ? (
                <ul className="space-y-2 text-sm">
                  {d.balances.settle.map((s) => <SettleRow key={`${s.fromId}-${s.toId}`} s={s} you={d.you} busy={busy} onRecord={(note) => post({ action: 'settle', fromUserId: s.fromId, toUserId: s.toId, amount: s.amountMinor / 100, ...(note ? { note } : {}) })} />)}
                </ul>
              ) : <p className="text-sm text-[var(--text-muted)]">All square.</p>}
              {d.settlements.length ? (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-[var(--text-muted)]">Paid back ({d.settlements.length})</summary>
                  <ul className="mt-1.5 space-y-1">
                    {d.settlements.slice(0, 10).map((s) => (
                      <li key={s.id} className="flex items-center gap-2">
                        <span className="flex-1">{s.from} paid {s.to === 'You' ? 'you' : s.to} {money(s.amountMinor)} · {short(s.date)}{s.note ? ` · ${s.note}` : ''}</span>
                        {s.yours ? <button type="button" disabled={busy} onClick={() => void post({ action: 'unsettle', id: s.id })} className="text-xs text-[var(--text-muted)] hover:underline">Undo</button> : null}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </Panel>

            <SplitPanel d={d} busy={busy} onSave={(body) => post(body)} />

            <Panel title="Recent shared purchases">
              {d.recent.length ? (
                <ul className="divide-y divide-[var(--border)] text-sm">
                  {d.recent.map((t) => (
                    <li key={t.id} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1 truncate">{t.name}<span className="text-[var(--text-subtle)]"> · {short(t.date)}{t.by ? ` · ${t.by}` : ''}</span></span>
                      <span className="tabular-nums">{money(t.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-[var(--text-muted)]">No shared purchases yet.</p>}
              <AddPurchase spaceId={space.id} onDone={load} />
            </Panel>

            <Panel title="Coming up">
              {d.upcoming.length ? (
                <ul className="divide-y divide-[var(--border)] text-sm">
                  {d.upcoming.map((u, i) => (
                    <li key={`${u.name}-${u.date}-${i}`} className="flex items-center gap-2 py-1.5">
                      <span className="min-w-0 flex-1 truncate">{u.name}<span className="text-[var(--text-subtle)]"> · {short(u.date)}</span></span>
                      <span className="tabular-nums">{money(u.amountMinor)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-[var(--text-muted)]">No shared bills due soon. Add one from Bills while you’re in this space.</p>}
            </Panel>

            <MembersPanel d={d} busy={busy} post={post} />
            <InvitePanel d={d} busy={busy} post={post} />
          </div>
        )}

        {d && !d.owner ? (
          <div className="mt-3 text-right">
            <button type="button" disabled={busy} className="text-sm text-[var(--text-muted)] hover:underline"
              onClick={async () => {
                if (!confirm(`Leave “${space.name}”? Your personal money isn’t affected.`)) return;
                try { await call('/api/mobile/spaces', { action: 'leave', spaceId: space.id }); await onChanged(); }
                catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work.'); }
              }}>Leave this space</button>
          </div>
        ) : null}
        {d && error ? <p className="mt-2 text-sm text-[var(--negative)]">{error}</p> : null}
      </CardBody>
    </Card>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-[var(--radius-control)] border border-[var(--border)] p-3">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">{title}</h3>
      {children}
    </section>
  );
}

/** "Sam owes you $45": record it once it's been paid back. A record, not a payment. */
function SettleRow({ s, you, busy, onRecord }: { s: Detail['balances']['settle'][number]; you: string; busy: boolean; onRecord: (note: string) => Promise<unknown> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const line = s.fromId === you ? `You owe ${s.to}` : `${s.from} owes ${s.toId === you ? 'you' : s.to}`;
  const involved = s.fromId === you || s.toId === you;
  return (
    <li>
      <div className="flex items-center gap-2">
        <span className="flex-1">{line}</span>
        <span className="font-semibold tabular-nums">{money(s.amountMinor)}</span>
        {involved && !open ? <Button size="sm" onClick={() => setOpen(true)}>Record payment</Button> : null}
      </div>
      {open ? (
        <div className="mt-2 space-y-2 rounded-[var(--radius-control)] bg-[var(--surface-2)] p-2.5">
          <p className="text-xs text-[var(--text-muted)]">This records that {s.fromId === you ? 'you' : s.from} paid {s.toId === you ? 'you' : s.to} {money(s.amountMinor)}. Pockit doesn’t send money: pay them however you usually do.</p>
          <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (optional), e.g. e-Transfer" maxLength={120} />
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void onRecord(note.trim()).then(() => setOpen(false))}>Record it</Button>
            <Button size="sm" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** Equal, or each person's percentage (owner only), adding up to 100. */
function SplitPanel({ d, busy, onSave }: { d: Detail; busy: boolean; onSave: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const total = edit ? Object.values(edit).reduce((t, v) => t + (Number(v) || 0), 0) : 100;
  return (
    <Panel title={`How it splits · ${d.split.mode === 'equal' ? 'equally' : 'custom'}`}>
      {!edit ? (
        <>
          <ul className="space-y-1 text-sm">{d.split.people.map((p) => <li key={p.userId} className="flex justify-between"><span>{p.name}</span><span className="tabular-nums">{p.pct}%</span></li>)}</ul>
          {d.owner ? (
            <div className="mt-2 flex gap-3 text-sm">
              <button type="button" className="font-medium text-[var(--accent)] hover:underline" onClick={() => setEdit(Object.fromEntries(d.split.people.map((p) => [p.userId, String(p.pct)])))}>Change shares</button>
              {d.split.mode === 'custom' ? <button type="button" disabled={busy} className="text-[var(--text-muted)] hover:underline" onClick={() => void onSave({ action: 'split', mode: 'equal' })}>Split equally</button> : null}
            </div>
          ) : <p className="mt-2 text-xs text-[var(--text-subtle)]">The person who started the space can change this.</p>}
        </>
      ) : (
        <div className="space-y-2 text-sm">
          {d.split.people.map((p) => (
            <label key={p.userId} className="flex items-center gap-2">
              <span className="flex-1">{p.name}</span>
              <Input className="h-8 w-20 text-right" inputMode="decimal" value={edit[p.userId] ?? ''} onChange={(e) => setEdit({ ...edit, [p.userId]: e.target.value })} aria-label={`${p.name}’s share in percent`} />
              <span>%</span>
            </label>
          ))}
          <p className={cn('text-xs', Math.abs(total - 100) > 0.05 ? 'text-[var(--negative)]' : 'text-[var(--text-muted)]')}>Adds up to {Math.round(total * 10) / 10}%{Math.abs(total - 100) > 0.05 ? ' (needs to be 100%)' : ''}</p>
          <div className="flex gap-2">
            <Button size="sm" variant="primary" disabled={busy || Math.abs(total - 100) > 0.05}
              onClick={() => void onSave({ action: 'split', mode: 'custom', shares: Object.entries(edit).map(([userId, v]) => ({ userId, percent: Number(v) || 0 })) }).then(() => setEdit(null))}>Save shares</Button>
            <Button size="sm" onClick={() => setEdit(null)}>Cancel</Button>
          </div>
        </div>
      )}
    </Panel>
  );
}

function MembersPanel({ d, busy, post }: { d: Detail; busy: boolean; post: (b: Record<string, unknown>) => Promise<unknown> }) {
  const [removing, setRemoving] = useState<string | null>(null);
  return (
    <Panel title="Members and invites">
      <ul className="divide-y divide-[var(--border)] text-sm">
        {d.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-2 py-1.5">
            <span className="flex-1">{m.name}{m.role === 'owner' ? <span className="text-[var(--text-subtle)]"> · started it</span> : null}</span>
            {d.owner && !m.you ? (
              removing === m.userId ? (
                <span className="flex gap-2">
                  <button type="button" disabled={busy} className="text-[var(--negative)] hover:underline" onClick={() => void post({ action: 'remove', userId: m.userId }).then(() => setRemoving(null))}>Remove</button>
                  <button type="button" className="text-[var(--text-muted)] hover:underline" onClick={() => setRemoving(null)}>Keep</button>
                </span>
              ) : <button type="button" className="text-[var(--text-muted)] hover:underline" onClick={() => setRemoving(m.userId)} aria-label={`Remove ${m.name}`}>Remove</button>
            ) : null}
          </li>
        ))}
        {d.invites.map((iv) => (
          <li key={iv.code} className="flex items-center gap-2 py-1.5">
            <span className="flex-1 text-[var(--text-muted)]">{iv.email ?? (iv.kind === 'link' ? 'Invite link' : `Code ${iv.code}`)}<span className="text-[var(--text-subtle)]"> · invited, expires {short(iv.expiresAt.slice(0, 10))}</span></span>
            <button type="button" disabled={busy} className="text-[var(--text-muted)] hover:underline" onClick={() => void post({ action: 'revoke', code: iv.code })}>Cancel invite</button>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function InvitePanel({ d, busy, post }: { d: Detail; busy: boolean; post: (b: Record<string, unknown>) => Promise<Record<string, unknown> | null> }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<{ link: string; code: string; email: string | null; emailed: boolean } | null>(null);
  const [copied, setCopied] = useState(false);
  const valid = /^\S+@\S+\.\S+$/.test(email.trim());
  return (
    <Panel title="Invite someone">
      <div className="flex gap-2">
        <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Their email" aria-label="Email to invite" />
        <Button variant="primary" disabled={busy || !valid} onClick={() => void post({ action: 'invite', email: email.trim() }).then((r) => { if (r) { setSent(r as never); setEmail(''); setCopied(false); } })}>Invite</Button>
      </div>
      <button type="button" disabled={busy} className="mt-2 text-sm font-medium text-[var(--accent)] hover:underline" onClick={() => void post({ action: 'invite' }).then((r) => { if (r) { setSent(r as never); setCopied(false); } })}>Or make a link to share</button>
      {sent ? (
        <div className="mt-2 space-y-1.5 rounded-[var(--radius-control)] bg-[var(--surface-2)] p-2.5 text-xs">
          <p>
            {sent.email ? (sent.emailed ? `Invite sent to ${sent.email}. ` : `Email isn’t set up on this Pockit yet, so nothing was sent to ${sent.email}. Share the link with them instead. `) : ''}
            The link works once, only {sent.email ? `for ${sent.email}` : 'for whoever uses it first'}, for 7 days, after they sign in. Or they can enter the code <strong className="tracking-widest">{sent.code}</strong>.
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-[var(--surface)] px-2 py-1">{sent.link}</code>
            <Button size="sm" onClick={() => void navigator.clipboard.writeText(sent.link).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy link'}</Button>
          </div>
        </div>
      ) : null}
      {!d.owner ? <p className="mt-2 text-xs text-[var(--text-subtle)]">Anyone in the space can invite; only the person who started it can remove members.</p> : null}
    </Panel>
  );
}

/** A shared purchase, added to this space and split the way the space splits. */
function AddPurchase({ spaceId, onDone }: { spaceId: string; onDone: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [what, setWhat] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm font-medium text-[var(--accent)] hover:underline">Add a shared purchase</button>;
  const n = Number(amount.replace(/[$,\s]/g, ''));
  return (
    <form className="mt-2 space-y-2" onSubmit={async (e) => {
      e.preventDefault();
      if (!what.trim() || !(n > 0)) return;
      setBusy(true); setError(null);
      try {
        const ctx = await call<{ accounts: { id: string; name: string }[] }>('/api/mobile/transactions', undefined, spaceId);
        const account = ctx.accounts[0];
        if (!account) throw new Error('This space has no account to add it to yet.');
        await call('/api/transactions', { accountId: account.id, type: 'expense', amount: String(n), postedDate: new Date().toLocaleDateString('en-CA'), description: what.trim() }, spaceId);
        setWhat(''); setAmount(''); setOpen(false); await onDone();
      } catch (err) { setError(err instanceof Error ? err.message : 'That couldn’t be saved.'); }
      finally { setBusy(false); }
    }}>
      <div className="flex gap-2">
        <Input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="What was it?" aria-label="What was it?" maxLength={120} autoFocus />
        <Input className="w-28" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="$0" aria-label="Amount" />
      </div>
      <p className="text-xs text-[var(--text-subtle)]">You paid; it’s split the way this space splits.</p>
      {error ? <p className="text-xs text-[var(--negative)]">{error}</p> : null}
      <div className="flex gap-2">
        <Button size="sm" type="submit" variant="primary" disabled={busy || !what.trim() || !(n > 0)}>{busy ? 'Adding…' : 'Add'}</Button>
        <Button size="sm" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </form>
  );
}

/** Start a shared space, or join one with a code or link. */
function StartOrJoin({ first, onDone }: { first: boolean; onDone: (id: string | null) => Promise<void> }) {
  const [mode, setMode] = useState<'start' | 'join'>('start');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = mode === 'start' ? text.trim().length > 0 : text.trim().length >= 6;
  return (
    <Card>
      <CardBody className="pt-4">
        <h2 className="font-semibold">{mode === 'start' ? (first ? 'Share money with someone' : 'Start another shared space') : 'Join a shared space'}</h2>
        <p className="mt-0.5 text-sm text-[var(--text-muted)]">{mode === 'start' ? 'A budget, bills and goals with a partner, roommates or family. Your personal space stays private.' : 'Paste the invite link, or type the 8-letter code.'}</p>
        <form className="mt-3 flex gap-2" onSubmit={async (e) => {
          e.preventDefault();
          if (!ok || busy) return;
          setBusy(true); setError(null);
          try {
            const { id } = mode === 'start'
              ? await call<{ id: string }>('/api/mobile/spaces', { action: 'create', name: text.trim() })
              : await call<{ id: string }>('/api/mobile/spaces', { action: 'join', code: text.includes('/') ? text.trim() : text.trim().toUpperCase() });
            setText(''); await onDone(id);
          } catch (err) { setError(err instanceof Error ? err.message : 'That didn’t work.'); }
          finally { setBusy(false); }
        }}>
          <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={mode === 'start' ? 'Name it, e.g. Apartment' : 'Code or link'} aria-label={mode === 'start' ? 'Shared space name' : 'Invite code or link'} maxLength={mode === 'start' ? 40 : 300} />
          <Button type="submit" variant="primary" disabled={!ok || busy}>{busy ? '…' : mode === 'start' ? 'Create' : 'Join'}</Button>
        </form>
        <button type="button" className="mt-2 text-sm font-medium text-[var(--accent)] hover:underline" onClick={() => { setMode(mode === 'start' ? 'join' : 'start'); setText(''); setError(null); }}>
          {mode === 'start' ? 'Have a code or link? Join instead' : 'Start your own instead'}
        </button>
        {error ? <p className="mt-2 text-sm text-[var(--negative)]">{error}</p> : null}
      </CardBody>
    </Card>
  );
}

function Faces({ names }: { names: string[] }) {
  return (
    <div className="flex">
      {names.slice(0, 3).map((n, i) => (
        <span key={`${n}-${i}`} className={cn('grid h-9 w-9 place-items-center rounded-full border-2 border-[var(--surface)] bg-[var(--accent-soft)] text-xs font-bold text-[var(--accent)]', i && '-ml-3')}>{n.slice(0, 1).toUpperCase()}</span>
      ))}
    </div>
  );
}
