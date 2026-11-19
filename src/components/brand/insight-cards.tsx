'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { X, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/ui/cn';

type Confidence = 'confirmed' | 'estimated' | 'pending' | 'missing' | 'assumed';
type Screen = 'home' | 'plan' | 'budget' | 'bills' | 'goals' | 'accounts' | 'spending';
interface Evidence { label: string; minor?: number; text?: string; confidence: Confidence; link?: { screen: Screen; id?: string } }
interface Action { kind: string; label: string; params: Record<string, unknown>; preview: { label: string; beforeMinor: number; afterMinor: number }[]; note: string }
export interface InsightCard {
  id: string; kind: string; group?: string; tone: 'act' | 'watch' | 'idea' | 'good' | 'info'; title: string; why: string; recommendation: string;
  steps: string[]; next: { label: string; screen: Screen; id?: string }; evidence: Evidence[]; because: string; action?: Action;
}
export interface InsightData { currency?: string; insights: InsightCard[]; dismissed: { id: string; title: string }[]; unseen: number }

const ROUTE: Record<Screen, string> = { home: '/', plan: '/budget', budget: '/budget', bills: '/recurring', goals: '/goals', accounts: '/accounts', spending: '/transactions' };
/** The most specific place: a goal's own card, a card's or a category's purchases. */
const href = (l: { screen: Screen; id?: string }) => {
  if (!l.id) return ROUTE[l.screen];
  if (l.screen === 'goals') return `/goals#goal-${l.id}`;
  if (l.screen === 'accounts') return `/transactions?account=${l.id}`;
  if (l.screen === 'budget' || l.screen === 'spending') return `/transactions?category=${l.id}`;
  return ROUTE[l.screen];
};
const GROUP: Record<string, string> = { 'this-month': 'This month', cards: 'Cards', savings: 'Saving', subscriptions: 'Subscriptions', accounts: 'Your accounts', 'getting-started': 'Getting started' };
const TONE: Record<InsightCard['tone'], string> = { act: 'Needs attention', watch: 'Keep an eye on', idea: 'Idea', good: 'Going well', info: 'Good to know' };
const SURE: Record<Confidence, string> = { confirmed: 'Confirmed', estimated: 'Estimated', pending: 'Pending', missing: 'Missing', assumed: 'Assumed' };
const DOT: Record<InsightCard['tone'], string> = { act: 'bg-[var(--negative)]', watch: 'bg-[var(--accent)]', idea: 'bg-[var(--accent)]', good: 'bg-[var(--positive)]', info: 'bg-[var(--text-subtle)]' };
let currency = 'CAD';
const money = (m: number) => new Intl.NumberFormat('en-CA', { style: 'currency', currency, maximumFractionDigits: Math.abs(m) < 10_000 ? 2 : 0, minimumFractionDigits: Math.abs(m) < 10_000 && m % 100 !== 0 ? 2 : 0 }).format(m / 100);

/** The insight cards (src/lib/finance/guidance.ts), loaded in the browser after the page. */
export function useInsights() {
  const [data, setData] = useState<InsightData | null>(null);
  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/mobile/insights', { cache: 'no-store' });
      if (res.ok) setData(await res.json() as InsightData);
    } catch { /* Pock still works without them */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const post = useCallback(async (body: Record<string, unknown>) => {
    await fetch('/api/mobile/insights', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  }, []);
  return { data, load, post };
}

/**
 * The same cards as the app's Pock: what, why, what to do, where; "Why?" shows the
 * records behind it and how sure each is; an action previews its effect and runs
 * only when confirmed. Nothing here moves money.
 */
export function InsightCards({ data, onChanged, onNavigate, post }: { data: InsightData; onChanged: () => Promise<void>; onNavigate: () => void; post: (b: Record<string, unknown>) => Promise<void> }) {
  const [showDismissed, setShowDismissed] = useState(false);
  if (data.currency) currency = data.currency;
  return (
    <div className="space-y-2">
      {groupedCards(data.insights).map(([g, items]) => (
        <div key={g} className="space-y-2">
          {data.insights.length > 2 ? <p className="px-1 pt-1 text-2xs font-semibold uppercase tracking-wide text-[var(--text-subtle)]">{GROUP[g] ?? ''}</p> : null}
          {items.map((i) => <Card key={i.id} i={i} onNavigate={onNavigate} onDismiss={async () => { await post({ action: 'dismiss', id: i.id }); await onChanged(); }} onDone={onChanged} />)}
        </div>
      ))}
      {data.dismissed.length ? (
        <button type="button" onClick={() => setShowDismissed(!showDismissed)} className="px-1 text-xs text-[var(--text-muted)] hover:underline">
          {showDismissed ? 'Hide' : 'Show'} {data.dismissed.length} dismissed
        </button>
      ) : null}
      {showDismissed ? data.dismissed.map((x) => (
        <div key={x.id} className="flex items-center gap-2 px-1 text-xs">
          <span className="min-w-0 flex-1 truncate text-[var(--text-muted)]">{x.title}</span>
          <button type="button" onClick={async () => { await post({ action: 'restore', id: x.id }); await onChanged(); }} className="font-medium text-[var(--accent)] hover:underline">Bring back</button>
        </div>
      )) : null}
    </div>
  );
}

function Card({ i, onDismiss, onDone, onNavigate }: { i: InsightCard; onDismiss: () => Promise<void>; onDone: () => Promise<void>; onNavigate: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  async function confirm() {
    if (!i.action) return;
    setState('busy');
    const res = await fetch('/api/pock/act', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind: i.action.kind, params: i.action.params }) }).catch(() => null);
    if (res?.ok) { setState('done'); setConfirming(false); await onDone(); } else setState('error');
  }
  return (
    <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3" data-insight={i.kind}>
      <div className="flex items-center gap-1.5">
        <span className={cn('h-1.5 w-1.5 rounded-full', DOT[i.tone])} aria-hidden />
        <span className="flex-1 text-2xs font-medium uppercase tracking-wide text-[var(--text-muted)]">{TONE[i.tone]}</span>
        <button type="button" onClick={() => void onDismiss()} aria-label={`Dismiss: ${i.title}`} className="grid h-5 w-5 place-items-center rounded text-[var(--text-subtle)] hover:bg-[var(--surface-2)]"><X className="h-3 w-3" /></button>
      </div>
      <h3 className="mt-1 text-sm font-semibold">{i.title}</h3>
      <p className="mt-0.5 text-xs text-[var(--text-muted)]">{i.why}</p>
      <p className="mt-1.5 text-sm">{i.recommendation}</p>
      {i.steps.length ? (
        <ol className={cn('mt-1.5 space-y-1 text-xs', i.kind === 'short-before-payday' ? 'list-decimal pl-4' : 'list-none')}>
          {i.steps.map((s, n) => <li key={n}>{s}</li>)}
        </ol>
      ) : null}
      {open ? (
        <div className="mt-2 space-y-1 border-t border-[var(--border)] pt-2 text-xs">
          <p className="text-[var(--text-muted)]">Why you’re seeing this: {i.because}</p>
          {i.evidence.map((e, n) => (
            <div key={n} className="flex items-center gap-2">
              {e.link ? <Link href={href(e.link)} onClick={onNavigate} className="min-w-0 flex-1 truncate hover:underline">{e.label}</Link> : <span className="min-w-0 flex-1 truncate">{e.label}</span>}
              <span className="tabular-nums">{e.minor !== undefined ? money(e.minor) : e.text ?? ''}</span>
              <span className={cn('rounded border px-1 text-2xs', e.confidence === 'missing' ? 'border-[var(--negative)] text-[var(--negative)]' : 'border-[var(--border)] text-[var(--text-muted)]')}>{SURE[e.confidence]}</span>
            </div>
          ))}
        </div>
      ) : null}
      {i.action && confirming && state !== 'done' ? (
        <div className="mt-2 space-y-1.5 rounded-lg bg-[var(--accent-soft)] p-2.5 text-xs">
          {i.action.preview.map((p, n) => (
            <div key={n} className="flex items-center gap-1.5">
              <span className="flex-1">{p.label}</span>
              <span className="tabular-nums text-[var(--text-muted)]">{money(p.beforeMinor)}</span>
              <ChevronRight className="h-3 w-3 text-[var(--text-muted)]" aria-label="becomes" />
              <span className="font-semibold tabular-nums">{money(p.afterMinor)}</span>
            </div>
          ))}
          <p className="text-[var(--text-muted)]">{i.action.note}</p>
          <div className="flex gap-2">
            <button type="button" disabled={state === 'busy'} onClick={() => void confirm()} className="rounded-full bg-[var(--accent)] px-3 py-1 font-semibold text-[var(--on-accent,#fff)] disabled:opacity-60">{state === 'busy' ? 'One moment…' : 'Confirm'}</button>
            <button type="button" onClick={() => setConfirming(false)} className="px-2 text-[var(--text-muted)] hover:underline">Cancel</button>
          </div>
          {state === 'error' ? <p className="text-[var(--negative)]">That couldn’t be done. Try it from {i.next.label.toLowerCase()}.</p> : null}
        </div>
      ) : null}
      {state === 'done' ? <p className="mt-2 text-xs font-medium text-[var(--positive)]">Done. You can change it any time.</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        {i.action && !confirming && state !== 'done' ? (
          <button type="button" onClick={() => setConfirming(true)} className="rounded-full bg-[var(--accent)] px-3 py-1 font-semibold text-[var(--on-accent,#fff)]">{i.action.label}</button>
        ) : null}
        <Link href={href(i.next)} onClick={onNavigate} className="rounded-full bg-[var(--accent-soft)] px-3 py-1 font-semibold text-[var(--accent)]">{i.next.label}</Link>
        <button type="button" onClick={() => setOpen(!open)} className="px-1 text-[var(--text-muted)] hover:underline">{open ? 'Less' : 'Why?'}</button>
      </div>
    </article>
  );
}

/** Cards under their group, groups in the order of their most pressing card. */
function groupedCards(items: InsightCard[]): [string, InsightCard[]][] {
  const out = new Map<string, InsightCard[]>();
  for (const i of items) { const g = i.group ?? 'other'; out.set(g, [...(out.get(g) ?? []), i]); }
  return [...out];
}
