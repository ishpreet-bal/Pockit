'use client';

/**
 * Features, one at a time. Each row tells its own small story as you scroll it
 * into view: the spending figure counts in and its budgets fill; goal cards deal
 * out one by one; purchases arrive and sort themselves into categories; the
 * spending chart grows and Pock answers a question. Each row's animation runs
 * across its own scroll range and is done by the time the row is mid-screen.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { motion, useTransform } from 'framer-motion';
import { PockMark } from '@/components/brand/pock-mark';
import { Count, Draw, Fill, Lines, Rise, Stage, useMap, useScene } from './scroll';

/**
 * The main features side by side in one horizontal strip instead of stacked down
 * the page: pick one from the tabs (or the arrows), or swipe on a phone, where the
 * next one peeks in from the side. One feature's height, not four.
 */
export function FeatureTabs({ items }: { items: { key: string; label: string; color: string; node: ReactNode }[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const pad = Number(getComputedStyle(el).paddingLeft.replace('px', '')) || 0;
        let best = 0, dist = Infinity;
        [...el.children].forEach((k, i) => { const d = Math.abs((k as HTMLElement).offsetLeft - pad - el.scrollLeft); if (d < dist) { dist = d; best = i; } });
        setActive(best);
      });
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { el.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);
  const go = (i: number) => {
    const el = track.current;
    const k = el?.children[Math.max(0, Math.min(items.length - 1, i))] as HTMLElement | undefined;
    if (!el || !k) return;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ left: k.offsetLeft - (Number(getComputedStyle(el).paddingLeft.replace('px', '')) || 0), behavior: calm ? 'auto' : 'smooth' });
  };
  const arrow = 'grid h-10 w-10 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] transition-colors hover:text-[var(--text)] disabled:opacity-40';
  return (
    <div className="mt-6">
      <div className="flex items-center gap-3">
        <div className="-mx-4 flex flex-1 gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0 [&::-webkit-scrollbar]:hidden">
          {items.map((it, i) => (
            <button key={it.key} type="button" onClick={() => go(i)} aria-pressed={active === i} aria-controls={`slide-${it.key}`}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${active === i ? 'border-transparent bg-[var(--accent-soft)] text-[var(--text)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'}`}>
              <span className="h-2 w-2 rounded-full" style={{ background: it.color }} aria-hidden />{it.label}
            </button>
          ))}
        </div>
        <div className="hidden shrink-0 gap-2 sm:flex">
          <button type="button" className={arrow} onClick={() => go(active - 1)} disabled={active === 0} aria-label="Previous feature">←</button>
          <button type="button" className={arrow} onClick={() => go(active + 1)} disabled={active === items.length - 1} aria-label="Next feature">→</button>
        </div>
      </div>
      <div ref={track} className="relative -mx-4 mt-2 flex items-center snap-x snap-mandatory gap-4 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:gap-10 sm:px-0 [&::-webkit-scrollbar]:hidden">
        {items.map((it) => (
          <div key={it.key} id={`slide-${it.key}`} className="w-[88%] shrink-0 snap-start sm:w-full">{it.node}</div>
        ))}
      </div>
    </div>
  );
}

/** A feature: words on one side, its live illustration on the other. */
function Row({ eyebrow, title, body, points, color, flip, children, id }: { eyebrow: string; title: string[]; body: string; points: string[]; color: string; flip?: boolean; children: ReactNode; id?: string }) {
  return (
    <Stage as="article" id={id} offset={['start 0.92', 'center 0.55']} className="grid items-center gap-6 py-4 md:grid-cols-2 md:gap-12 md:py-6">
      <div className={flip ? 'md:order-2' : ''}>
        <Rise at={[0, 0.3]} y={16}>
          <span className="inline-flex items-center gap-2 text-sm font-semibold" style={{ color }}>
            <span className="h-1.5 w-6 rounded-full" style={{ background: color }} />{eyebrow}
          </span>
        </Rise>
        <Lines lines={title} at={[0.04, 0.42]} className="mt-2.5 text-[1.75rem] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[2.15rem]" as="h3" />
        <Rise at={[0.2, 0.55]} y={20}><p className="mt-3 max-w-md text-[17px] leading-relaxed text-[var(--text-muted)]">{body}</p></Rise>
        <ul className="mt-4 space-y-1.5">
          {points.map((t, i) => (
            <Rise key={t} as="li" at={[0.3 + i * 0.07, 0.6 + i * 0.07]} x={-16} y={0} className="flex items-center gap-2.5 text-[15px]">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full" style={{ background: `color-mix(in oklab, ${color} 16%, transparent)` }}>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 5.2l2 2 4-4.4" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </span>{t}
            </Rise>
          ))}
        </ul>
      </div>
      <div className={flip ? 'md:order-1' : ''}>{children}</div>
    </Stage>
  );
}

const panel = 'relative rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-md)] sm:p-7';

/* ---------- 1. Spending ---------- */
export function Spending() {
  return (
    <Row id="feature-spending" eyebrow="Available to spend" color="var(--accent)" title={['One number you', 'can trust.']}
      body="The number from How it works, kept current all month, with your budgets tracked underneath."
      points={['Updates as purchases come in', 'Every deduction shown, tap to change it', 'Flags budgets that are running low']}>
      <Rise at={[0.02, 0.35]} y={50} scale={0.96} className={panel}>
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm text-[var(--text-muted)]">Available to spend</p>
            <Count to={2738} at={[0.08, 0.5]} className="mt-1 block text-[2.6rem] font-extrabold leading-none tracking-[-0.03em]" />
            <p className="mt-2 text-sm text-[var(--text-muted)]">until payday · 12 days</p>
          </div>
          <Rise at={[0.3, 0.55]} scale={0.6} y={0} className="rounded-full bg-[var(--positive-soft)] px-3 py-1.5 text-sm font-semibold text-[var(--positive)]">On track</Rise>
        </div>
        <div className="mt-6">
          <div className="flex justify-between text-sm"><span className="text-[var(--text-muted)]">Budgets this month</span><Count to={64} prefix="" suffix="% used" at={[0.25, 0.65]} className="font-semibold" /></div>
          <Fill to={0.64} at={[0.25, 0.65]} color="var(--accent)" className="mt-2 h-2.5" />
        </div>
        <ul className="mt-5 space-y-3">
          {[['Groceries', 412, 600, 'var(--hue-leaf)'], ['Dining out', 188, 250, 'var(--hue-coral)'], ['Transport', 96, 200, 'var(--hue-sky)']].map(([n, v, of, c], i) => (
            <Rise key={n as string} as="li" at={[0.38 + i * 0.08, 0.62 + i * 0.08]} x={24} y={0}>
              <div className="flex justify-between text-sm"><span>{n as string}</span><span className="tabular-nums text-[var(--text-muted)]">${v as number} of ${of as number}</span></div>
              <Fill to={(v as number) / (of as number)} at={[0.42 + i * 0.08, 0.72 + i * 0.08]} color={c as string} className="mt-1.5 h-1.5" />
            </Rise>
          ))}
        </ul>
        <Rise at={[0.66, 0.85]} y={10} className="mt-5 flex items-center gap-2 rounded-xl bg-[var(--warning-soft)] px-3 py-2 text-sm text-[var(--warning)]">
          <span aria-hidden>●</span> Dining out is at 75% with 9 days to go
        </Rise>
      </Rise>
    </Row>
  );
}

/* ---------- 2. Goals ---------- */
const GOALS = [
  // Everyday goals and amounts. Months to go = (target − saved) ÷ monthly, rounded.
  { name: 'Emergency fund', saved: 1850, target: 3000, monthly: 150, eta: 'About 8 months to go', color: 'var(--hue-sky)', tilt: -3 },
  { name: 'Family trip', saved: 640, target: 2400, monthly: 220, eta: 'About 8 months to go', color: 'var(--hue-leaf)', tilt: 2 },
  { name: 'Used car down payment', saved: 900, target: 5000, monthly: 200, eta: 'About 1½ years to go', color: 'var(--hue-violet)', tilt: -1.5 },
];
export function Goals() {
  return (
    <Row flip eyebrow="Savings goals" color="var(--hue-violet)" title={['Goals with a', 'finish line.']}
      body="Give each goal a monthly amount. Pockit sets it aside before you spend it and shows when you’ll get there."
      points={['Shared goals with a partner', 'Change the amount, see the date move', 'History you can edit']}>
      <div className="relative mx-auto max-w-md space-y-3 md:pb-6">
        {GOALS.map((g, i) => <GoalCard key={g.name} i={i} {...g} />)}
      </div>
    </Row>
  );
}
function GoalCard({ i, name, saved, target, monthly, eta, color, tilt }: (typeof GOALS)[number] & { i: number }) {
  const start = 0.04 + i * 0.13;
  // After they land, the cards keep drifting apart a little as you keep scrolling.
  const spread = useMap([0.6, 1], [0, i * 10]);
  return (
    <motion.div style={{ y: spread }} className="md:relative">
      <Rise at={[start, start + 0.3]} y={70} rotate={tilt * 3} className="rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-md)] transition-transform duration-300 hover:-translate-y-1" style={{ marginLeft: `${i * 6}%`, marginRight: `${(2 - i) * 6}%` }}>
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2.5 font-semibold"><span className="h-3 w-3 rounded-full" style={{ background: color }} />{name}</span>
          <Count to={Math.round((saved / target) * 100)} prefix="" suffix="%" at={[start + 0.08, start + 0.38]} className="text-sm font-bold" />
        </div>
        <Fill to={saved / target} at={[start + 0.08, start + 0.38]} color={color} className="mt-3 h-2" />
        <div className="mt-3 flex justify-between text-sm text-[var(--text-muted)]">
          <span className="tabular-nums">${saved.toLocaleString('en-CA')} of ${target.toLocaleString('en-CA')} · ${monthly}/mo</span>
          <span>{eta}</span>
        </div>
      </Rise>
    </motion.div>
  );
}

/* ---------- 3. Transactions ---------- */
const TXNS = [
  { name: 'Loblaws', cat: 'Groceries', amount: -86.4, color: 'var(--hue-leaf)' },
  { name: 'Shell', cat: 'Gas', amount: -62.1, color: 'var(--hue-gold)' },
  { name: 'Paycheque', cat: 'Income', amount: 2315, color: 'var(--positive)' },
  { name: 'Netflix', cat: 'Subscriptions', amount: -20.99, color: 'var(--hue-violet)' },
  { name: 'Uber', cat: 'Transport', amount: -18.2, color: 'var(--hue-sky)' },
];
const SPENT = TXNS.filter((t) => t.amount < 0);
const SPENT_TOTAL = SPENT.reduce((s, t) => s - t.amount, 0);
export function Transactions() {
  return (
    <Row eyebrow="Activity" color="var(--hue-coral)" title={['Every purchase,', 'sorted for you.']}
      body="Purchases arrive from your bank or you add them yourself, each one put in a category you can change, split or leave out."
      points={['Search and filter by date, account or category', 'Split a purchase across categories', 'Transfers between your accounts left out']}>
      <Rise at={[0.02, 0.3]} y={40} className={panel}>
        <div className="flex items-center justify-between">
          <p className="font-semibold">This week</p>
          <span className="rounded-full bg-[var(--surface-2)] px-2.5 py-1 text-xs text-[var(--text-muted)]">5 purchases</span>
        </div>
        <ul className="mt-4 divide-y divide-[var(--border)]">
          {TXNS.map((t, i) => {
            const a = 0.1 + i * 0.07;
            return (
              <Rise key={t.name} as="li" at={[a, a + 0.18]} x={48} y={0} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-[var(--bg)]">
                <Rise as="span" at={[a + 0.1, a + 0.2]} scale={0} y={0} fade={false} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${t.color} 15%, transparent)` }}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                </Rise>
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-medium">{t.name}</span>
                  <span className="block text-sm text-[var(--text-muted)]">{t.cat}</span>
                </span>
                <span className={`text-[15px] tabular-nums ${t.amount > 0 ? 'font-semibold text-[var(--positive)]' : ''}`}>
                  {t.amount > 0 ? '+' : '−'}${Math.abs(t.amount).toLocaleString('en-CA', { minimumFractionDigits: 2 })}
                </span>
              </Rise>
            );
          })}
        </ul>
        <Rise at={[0.55, 0.75]} y={14} className="mt-4 rounded-2xl bg-[var(--bg)] p-4">
          <div className="flex justify-between text-sm"><span className="text-[var(--text-muted)]">Spent by category</span><span className="font-semibold tabular-nums">${SPENT_TOTAL.toFixed(2)}</span></div>
          <div className="mt-2.5 flex h-2.5 gap-[2px] overflow-hidden rounded-full">
            {SPENT.map((t, i) => <Grow key={t.name} share={-t.amount / SPENT_TOTAL} color={t.color} at={[0.6 + i * 0.05, 0.75 + i * 0.05]} />)}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
            {SPENT.map((t) => <span key={t.cat} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: t.color }} />{t.cat}</span>)}
          </div>
        </Rise>
      </Rise>
    </Row>
  );
}
function Grow({ share, color, at }: { share: number; color: string; at: [number, number] }) {
  const scaleX = useMap(at, [0, 1]);
  return <motion.span className="block h-full origin-left" style={{ width: `${share * 100}%`, background: color, scaleX }} />;
}

/* ---------- 4. Insights ---------- */
const MONTHS = [['Jun', 3950], ['Jul', 4420], ['Aug', 4180], ['Sep', 3870], ['Oct', 4670], ['Nov', 3690]] as const;
const MAX = 5000;
const AVG = Math.round(MONTHS.reduce((s, [, v]) => s + v, 0) / MONTHS.length);
export function Insights() {
  return (
    <Row flip eyebrow="Insights" color="var(--hue-sky)" title={['See where it', 'actually goes.']}
      body="Month by month and category by category. When you want a second look, ask Pock about your own numbers."
      points={['Spending trends and top categories', 'Compare with last month', 'Pock asks before it changes anything']}>
      <Rise at={[0.02, 0.3]} y={40} className={panel}>
        <div className="flex items-baseline justify-between">
          <p className="font-semibold">Spending by month</p>
          <Rise at={[0.5, 0.7]} y={0} scale={0.7} className="rounded-full bg-[var(--positive-soft)] px-2.5 py-1 text-xs font-semibold text-[var(--positive)]">$980 less than October</Rise>
        </div>
        <Chart />
        <Bubble who="you" at={[0.6, 0.76]}>Can I afford a $200 concert this weekend?</Bubble>
        <Bubble who="pock" at={[0.7, 0.86]}>Yes. You’d still have <b>$2,538</b> to spend until payday, and your Dining budget has $62 left.</Bubble>
      </Rise>
    </Row>
  );
}
function Chart() {
  const h = 150;
  const avgY = h - (AVG / MAX) * h;
  return (
    <figure className="relative mt-5" aria-label={`Spending by month: ${MONTHS.map(([m, v]) => `${m} $${v.toLocaleString('en-CA')}`).join(', ')}. Average $${AVG.toLocaleString('en-CA')}.`} role="img">
      <div className="relative flex items-end gap-3" style={{ height: h }}>
        {/* Recessive grid: quarters of the scale. */}
        {[0.25, 0.5, 0.75].map((g) => <span key={g} aria-hidden className="absolute inset-x-0 border-t border-dashed border-[var(--border)]" style={{ bottom: `${g * 100}%` }} />)}
        {MONTHS.map(([m, v], i) => <Bar key={m} label={m} value={v} last={i === MONTHS.length - 1} at={[0.14 + i * 0.05, 0.36 + i * 0.05]} />)}
        <svg aria-hidden className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 600 ${h}`} preserveAspectRatio="none">
          <Draw d={`M0 ${avgY} L600 ${avgY}`} at={[0.45, 0.62]} stroke="var(--text-subtle)" width={1.5} dash="5 6" />
        </svg>
        <Rise at={[0.55, 0.65]} y={0} className="pointer-events-none absolute right-0 -translate-y-full pb-1 text-[11px] text-[var(--text-muted)]" style={{ bottom: `${(AVG / MAX) * 100}%` }}>avg ${AVG.toLocaleString('en-CA')}</Rise>
      </div>
      <div className="mt-2 flex gap-3 text-center text-xs text-[var(--text-muted)]">{MONTHS.map(([m]) => <span key={m} className="flex-1">{m}</span>)}</div>
    </figure>
  );
}
function Bar({ label, value, last, at }: { label: string; value: number; last: boolean; at: [number, number] }) {
  const scaleY = useMap(at, [0, 1]);
  return (
    <span className="group relative flex h-full flex-1 items-end">
      <motion.span className="block w-full origin-bottom rounded-t-[6px]" style={{ height: `${(value / MAX) * 100}%`, scaleY, background: last ? 'var(--accent)' : 'color-mix(in oklab, var(--hue-sky) 45%, var(--surface-2))' }} />
      {/* Hover: the month's figure. */}
      <span className="pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[var(--text)] px-2 py-1 text-[11px] font-semibold text-[var(--bg)] opacity-0 transition-opacity group-hover:opacity-100">{label} · ${value.toLocaleString('en-CA')}</span>
    </span>
  );
}
function Bubble({ who, at, children }: { who: 'you' | 'pock'; at: [number, number]; children: ReactNode }) {
  const you = who === 'you';
  return (
    <Rise at={at} y={14} scale={0.96} className={`mt-3 flex items-end gap-2 ${you ? 'justify-end' : ''}`}>
      {!you ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent)]"><PockMark className="h-4 w-4" /></span> : null}
      <p className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[14px] leading-snug ${you ? 'rounded-br-md bg-[var(--accent-fill)] text-[var(--accent-fill-fg)]' : 'rounded-bl-md bg-[var(--bg)]'}`}>{children}</p>
    </Rise>
  );
}

/* ---------- And the rest, smaller ---------- */
export function More() {
  return (
    <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-4 px-4 pb-2 pt-6 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-4 [&::-webkit-scrollbar]:hidden">
      <Small i={0} title="Bills and due dates" body="Found from your bank, with reminders before they’re due." color="var(--hue-coral)"><Calendar /></Small>
      <Small i={1} title="Next month, planned" body="Card purchases on next month’s statement count next month." color="var(--hue-violet)"><NextMonth /></Small>
      <Small i={2} title="Trip costs" body="Gas for a drive, with or without tolls and highways." color="var(--hue-gold)"><Route /></Small>
      <Small i={3} title="Receipts and statements" body="Snap a receipt or import a statement, if you don’t link a bank." color="var(--hue-sky)"><Receipt /></Small>
    </div>
  );
}
function Small({ i, title, body, color, children }: { i: number; title: string; body: string; color: string; children: ReactNode }) {
  // Each tile arrives from its own direction, driven by its own position: side by
  // side they follow one another; stacked on a phone, each plays as you reach it.
  const from = [{ x: -30, y: 10 }, { x: 0, y: 40 }, { x: 0, y: 40 }, { x: 30, y: 10 }][i]!;
  const lag = i * 0.08;
  return (
    <Stage offset={['start 0.98', 'start 0.5']} className="w-[72%] shrink-0 snap-start sm:w-auto">
    <Rise at={[lag, 0.5 + lag]} {...from} className="pk-lift flex h-full flex-col gap-4 rounded-[22px] border border-[var(--border)] bg-[var(--surface)] p-5">
      <div className="h-16">{children}</div>
      <div>
        <h3 className="flex items-center gap-2 font-bold"><span className="h-2 w-2 rounded-full" style={{ background: color }} />{title}</h3>
        <p className="mt-1 text-sm text-[var(--text-muted)]">{body}</p>
      </div>
    </Rise>
    </Stage>
  );
}
function Calendar() {
  const due = new Set([3, 9, 16, 22]);
  return (
    <div aria-hidden className="grid h-full grid-cols-7 content-center gap-1">
      {Array.from({ length: 14 }, (_, d) => (
        <Rise as="span" key={d} at={[0.25 + d * 0.015, 0.4 + d * 0.015]} scale={0.3} y={0} className={`h-3.5 rounded-[4px] ${due.has(d + 3) ? 'bg-[var(--hue-coral)]' : 'bg-[var(--surface-2)]'}`} />
      ))}
    </div>
  );
}
function NextMonth() {
  return (
    <div aria-hidden className="grid h-full grid-cols-2 gap-2 text-sm">
      <div className="rounded-xl bg-[var(--bg)] p-2.5"><p className="text-xs text-[var(--text-muted)]">This statement</p><Count to={642} at={[0.3, 0.6]} className="font-bold" /></div>
      <div className="rounded-xl bg-[var(--bg)] p-2.5"><p className="text-xs text-[var(--text-muted)]">Next month</p><Count to={218} at={[0.4, 0.7]} className="font-bold" /></div>
    </div>
  );
}
function Route() {
  return (
    <svg aria-hidden viewBox="0 0 200 64" className="h-full w-full">
      <path d="M10 50 C 50 10, 90 60, 130 28 S 178 16, 190 12" fill="none" stroke="var(--surface-2)" strokeWidth="4" strokeLinecap="round" />
      <Draw d="M10 50 C 50 10, 90 60, 130 28 S 178 16, 190 12" at={[0.3, 0.75]} stroke="var(--hue-gold)" width={3} />
      <circle cx="10" cy="50" r="5" fill="var(--hue-gold)" />
      <circle cx="190" cy="12" r="5" fill="var(--accent)" />
    </svg>
  );
}
function Receipt() {
  const p = useScene();
  const y = useTransform(p, [0.4, 0.85], [0, 52]);
  return (
    <div aria-hidden className="relative mx-auto h-full w-24 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2">
      {[0.9, 0.6, 0.75, 0.5, 0.8].map((w, i) => <span key={i} className="mb-1.5 block h-1.5 rounded-full bg-[var(--surface-2)]" style={{ width: `${w * 100}%` }} />)}
      <motion.span className="absolute inset-x-0 top-1 h-0.5 bg-[var(--hue-sky)] shadow-[0_0_10px_var(--hue-sky)]" style={{ y }} />
    </div>
  );
}
