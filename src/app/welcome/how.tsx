'use client';

/**
 * How it works, as a walk-through you scroll. The steps scroll by normally on the
 * left; the breakdown on the right stays in view (sticky, not pinned: the page
 * scrolls as usual) and builds up with them: each deduction lights up, its part of
 * the bar fills and the number comes down, until what's left is all that remains.
 * On phones the breakdown is a compact strip that stays above the steps.
 * Everything follows scroll position, so skipping past or coming back just works.
 */

import { useRef } from 'react';
import { motion, useTransform, type MotionValue } from 'framer-motion';
import { useProgress } from './scroll';

const ACCOUNTS = 10880;
const STEPS = [
  { key: 'cards', label: 'Card balances', amount: 1868, color: 'var(--hue-coral)', title: 'Set aside what you owe on cards', body: 'Card balances come off first, so money you’ve already spent isn’t counted twice.' },
  { key: 'bills', label: 'Bills before payday', amount: 1192, color: 'var(--hue-gold)', title: 'Hold back bills due before payday', body: 'Rent, phone and anything else that comes out before your next pay.' },
  { key: 'savings', label: 'Savings to set aside', amount: 550, color: 'var(--hue-violet)', title: 'Put your savings aside first', body: 'What you still plan to move to your goals this month.' },
  { key: 'budgets', label: 'Budgets not spent yet', amount: 1532, color: 'var(--hue-sky)', title: 'Leave room for your budgets', body: 'The part of each budget you haven’t used yet stays spoken for.' },
] as const;
const AVAILABLE = ACCOUNTS - STEPS.reduce((t, s) => t + s.amount, 0); // 5,738
const DAYS = 12;

// The walk-through has six beats: accounts, the four deductions, and what's left.
const BEATS = STEPS.length + 2;
const beat = (i: number) => [i / BEATS, (i + 1) / BEATS] as const;
// Inside a beat, the change happens in the middle, so each step is readable before and after.
const act = (i: number, from = 0.18, to = 0.72) => { const [s, e] = beat(i); return [s + (e - s) * from, s + (e - s) * to] as const; };

const money = (n: number) => `$${Math.round(n).toLocaleString('en-CA')}`;

export function HowItWorks() {
  const ref = useRef<HTMLOListElement>(null);
  const p = useProgress(ref, ['start 0.55', 'end 0.55']);
  return (
    <div className="grid gap-x-16 lg:grid-cols-[1fr_1.05fr]">
      <div className="sticky top-[4.25rem] z-10 order-first -mx-4 self-start bg-[linear-gradient(var(--bg)_75%,transparent)] px-4 pb-6 pt-2 lg:order-last lg:bg-none lg:top-[max(6rem,calc(50vh-18rem))] lg:mx-0 lg:px-0 lg:pb-0 lg:pt-0">
        <Breakdown p={p} />
      </div>
      <ol ref={ref} className="relative">
        {[
          { title: 'Start with what’s in your accounts', body: 'The chequing and savings accounts you spend from, added up.', color: 'var(--accent)' },
          ...STEPS,
          { title: 'What’s left is yours to spend', body: `${money(AVAILABLE)} until payday. Tap any line in the app to see what’s in it, or change it.`, color: 'var(--positive)' },
        ].map((s, i) => <Step key={s.title} i={i} p={p} title={s.title} body={s.body} color={s.color} />)}
      </ol>
    </div>
  );
}

function Step({ i, p, title, body, color }: { i: number; p: MotionValue<number>; title: string; body: string; color: string }) {
  const [s, e] = beat(i);
  const last = i === BEATS - 1;
  // Ahead of you: faint. Here: full. Behind you: still readable.
  const opacity = useTransform(p, i === 0 ? [-1, -0.5, e - 0.01, e + 0.05] : [s - 0.06, s + 0.01, e - 0.01, e + 0.05], [i === 0 ? 1 : 0.25, 1, 1, last ? 1 : 0.5]);
  const x = useTransform(p, i === 0 ? [-1, 0] : [s - 0.06, s + 0.01], [i === 0 ? 0 : 18, 0]);
  const mark = useTransform(p, i === 0 ? [-1, -0.5, e - 0.01, e + 0.04] : [s - 0.03, s + 0.01, e - 0.01, e + 0.04], [i === 0 ? 1 : 0, 1, 1, last ? 1 : 0.35]);
  return (
    <motion.li className="relative flex min-h-[40vh] items-center py-6 lg:min-h-[54vh]" style={{ opacity }}>
      <motion.span aria-hidden className="absolute left-0 top-1/2 h-16 w-[3px] -translate-y-1/2 origin-center rounded-full" style={{ scaleY: mark, background: color }} />
      <motion.div className="pl-6" style={{ x }}>
        <span className="text-sm font-semibold tabular-nums" style={{ color }}>{String(i + 1).padStart(2, '0')}</span>
        <h3 className="mt-1 text-2xl font-bold tracking-[-0.02em] sm:text-[1.75rem]">{title}</h3>
        <p className="mt-2 max-w-md text-[17px] leading-relaxed text-[var(--text-muted)]">{body}</p>
      </motion.div>
    </motion.li>
  );
}

function Breakdown({ p }: { p: MotionValue<number> }) {
  // The headline number comes down one deduction at a time.
  const inputs: number[] = [0];
  const outputs: number[] = [ACCOUNTS];
  let left = ACCOUNTS;
  STEPS.forEach((s, k) => { const [a, b] = act(k + 1); inputs.push(a, b); outputs.push(left, left - s.amount); left -= s.amount; });
  const value = useTransform(p, inputs, outputs);
  const text = useTransform(value, money);
  const resultIn = act(BEATS - 1, 0.05, 0.6);
  const glow = useTransform(p, resultIn as unknown as number[], [0, 1]);

  return (
    <div className="relative rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-md)] sm:p-7">
      <motion.div aria-hidden className="pointer-events-none absolute -inset-px rounded-[28px] ring-2 ring-[var(--positive)]" style={{ opacity: glow }} />
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-sm text-[var(--text-muted)] sm:text-base">In your accounts</span>
        <span className="text-lg font-bold tabular-nums sm:text-xl">{money(ACCOUNTS)}</span>
      </div>

      {/* The bar: each deduction's share, then what's left. Scaled into place, never resized. */}
      <div className="relative mt-4 h-3.5 overflow-hidden rounded-full bg-[var(--surface-2)] sm:h-4" role="img"
        aria-label={`Of ${money(ACCOUNTS)}: ${STEPS.map((s) => `${s.label} ${money(s.amount)}`).join(', ')}; ${money(AVAILABLE)} available to spend`}>
        {(() => {
          let at = 0;
          const parts: { left: number; width: number; color: string; range: readonly [number, number] }[] = STEPS.map((s, k) => { const part = { left: at, width: s.amount / ACCOUNTS, color: s.color, range: act(k + 1) }; at += s.amount / ACCOUNTS; return part; });
          parts.push({ left: at, width: AVAILABLE / ACCOUNTS, color: 'var(--positive)', range: resultIn });
          return parts.map((part, k) => <Segment key={k} p={p} {...part} />);
        })()}
      </div>

      <ul className="mt-5 hidden space-y-3 lg:block">
        {STEPS.map((s, k) => <Line key={s.key} p={p} k={k} label={s.label} amount={s.amount} color={s.color} />)}
      </ul>

      <div className="relative mt-5 hidden h-[136px] lg:block">
        {PANELS.map((Panel, i) => <Layer key={i} p={p} i={i}><Panel p={p} /></Layer>)}
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-[var(--border)] pt-4 sm:mt-5 sm:pt-5">
        <span className="font-semibold">Available to spend</span>
        <span className="text-[1.75rem] font-extrabold tabular-nums tracking-[-0.02em] text-[var(--positive)] sm:text-[2.25rem]">
          <span className="sr-only">{money(AVAILABLE)}</span>
          <motion.span aria-hidden>{text}</motion.span>
        </span>
      </div>
    </div>
  );
}

function Segment({ p, left, width, color, range }: { p: MotionValue<number>; left: number; width: number; color: string; range: readonly [number, number] }) {
  const scaleX = useTransform(p, range as unknown as number[], [0, 1]);
  return (
    <motion.span className="absolute inset-y-0 block origin-left border-r-2 border-[var(--surface)]"
      style={{ left: `${left * 100}%`, width: `${width * 100}%`, background: color, scaleX }} />
  );
}

function Line({ p, k, label, amount, color }: { p: MotionValue<number>; k: number; label: string; amount: number; color: string }) {
  const [a, b] = act(k + 1);
  const opacity = useTransform(p, [a - 0.03, a + 0.01], [0.32, 1]);
  const dot = useTransform(p, [a - 0.02, a + 0.02], [0.4, 1]);
  const strike = useTransform(p, [a, b], [0, 1]);
  return (
    <motion.li className="flex items-center gap-3" style={{ opacity }}>
      <motion.span className="h-2.5 w-2.5 rounded-full" style={{ background: color, scale: dot }} />
      <span className="flex-1 text-[15px]">{label}</span>
      <span className="relative tabular-nums text-[var(--text-muted)]">−{money(amount)}<motion.span aria-hidden className="absolute inset-x-0 -bottom-0.5 h-[2px] origin-left rounded-full" style={{ scaleX: strike, background: color }} /></span>
    </motion.li>
  );
}

/** One illustration per beat, crossfading as you move between steps. */
function Layer({ p, i, children }: { p: MotionValue<number>; i: number; children: React.ReactNode }) {
  const [s, e] = beat(i);
  const last = i === BEATS - 1;
  const first = i === 0;
  // One after the other, never on top of each other: the old illustration is gone
  // (just before the boundary) before the new one starts (just after it).
  const at = [first ? -1 : s + 0.004, first ? -0.5 : s + 0.03, last ? 2 : e - 0.03, last ? 3 : e - 0.004];
  const opacity = useTransform(p, at, [first ? 1 : 0, 1, 1, last ? 1 : 0]);
  const y = useTransform(p, at, [first ? 0 : 14, 0, 0, last ? 0 : -10]);
  return <motion.div aria-hidden className="absolute inset-0" style={{ opacity, y }}>{children}</motion.div>;
}

const tile = 'rounded-2xl bg-[var(--bg)] px-4 py-3';

function Accounts() {
  return (
    <div className="grid h-full grid-cols-2 gap-3">
      {[['Chequing', 3420, 'var(--hue-sky)'], ['Savings', 7460, 'var(--hue-leaf)']].map(([n, v, c]) => (
        <div key={n as string} className={`${tile} flex flex-col justify-between`}>
          <span className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><span className="h-2 w-2 rounded-full" style={{ background: c as string }} />{n as string}</span>
          <span className="text-2xl font-bold tabular-nums">{money(v as number)}</span>
        </div>
      ))}
    </div>
  );
}
function Card() {
  return (
    <div className="flex h-full items-center gap-5">
      <div className="relative h-full w-[200px] shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-[#e46a43] to-[#a63b1d] p-4 text-white shadow-[0_14px_30px_-16px_#c4502b]">
        <span className="text-xs font-semibold uppercase tracking-wider opacity-80">Visa</span>
        <span className="absolute bottom-4 left-4 text-sm tabular-nums opacity-90">•••• 4417</span>
        <span className="absolute right-4 top-4 h-6 w-9 rounded-md bg-white/25" />
      </div>
      <div>
        <p className="text-sm text-[var(--text-muted)]">Balance owing</p>
        <p className="text-2xl font-bold tabular-nums">{money(1868)}</p>
        <p className="mt-1 text-sm text-[var(--text-muted)]">Already spent, so it comes off first.</p>
      </div>
    </div>
  );
}
function Bills() {
  return (
    <div className="space-y-2">
      {[['Rent', 1050, 'in 6 days'], ['Phone', 95, 'in 9 days'], ['Internet', 47, 'in 11 days']].map(([n, v, d]) => (
        <div key={n as string} className={`${tile} flex items-center justify-between py-2`}>
          <span className="text-[15px]">{n as string} <span className="text-sm text-[var(--text-muted)]">· {d as string}</span></span>
          <span className="tabular-nums">{money(v as number)}</span>
        </div>
      ))}
    </div>
  );
}
function Savings() {
  return (
    <div className="grid h-full grid-cols-2 gap-3">
      {[['Emergency fund', 300, 0.83], ['Japan trip', 250, 0.26]].map(([n, v, f]) => (
        <div key={n as string} className={`${tile} flex flex-col justify-between`}>
          <span className="text-sm text-[var(--text-muted)]">{n as string}</span>
          <span className="text-xl font-bold tabular-nums">{money(v as number)} <span className="text-sm font-normal text-[var(--text-muted)]">this month</span></span>
          <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]"><span className="block h-full rounded-full bg-[var(--hue-violet)]" style={{ width: `${(f as number) * 100}%` }} /></span>
        </div>
      ))}
    </div>
  );
}
function Budgets() {
  return (
    <div className="grid h-full grid-cols-2 gap-2">
      {[['Groceries', 520], ['Dining out', 260], ['Transport', 190], ['Everything else', 562]].map(([n, v]) => (
        <div key={n as string} className={`${tile} flex items-center justify-between py-2`}>
          <span className="text-sm">{n as string}</span>
          <span className="text-sm font-semibold tabular-nums">{money(v as number)} left</span>
        </div>
      ))}
    </div>
  );
}
function Left({ p }: { p: MotionValue<number> }) {
  const [a] = act(BEATS - 1, 0.1, 0.9);
  return (
    <div className="flex h-full flex-col justify-center gap-3">
      <p className="text-[15px] text-[var(--text-muted)]"><span className="font-semibold text-[var(--text)]">{DAYS} days</span> until payday, and it updates as you spend.</p>
      <div className="flex gap-1.5">
        {Array.from({ length: DAYS }, (_, d) => <Day key={d} p={p} at={a + d * 0.006} />)}
      </div>
    </div>
  );
}
function Day({ p, at }: { p: MotionValue<number>; at: number }) {
  const scale = useTransform(p, [at, at + 0.02], [0.3, 1]);
  const opacity = useTransform(p, [at, at + 0.02], [0.2, 1]);
  return <motion.span className="h-9 flex-1 rounded-lg bg-[var(--positive-soft)] ring-1 ring-inset ring-[color-mix(in_srgb,var(--positive)_30%,transparent)]" style={{ scale, opacity }} />;
}

const PANELS: ((props: { p: MotionValue<number> }) => React.ReactNode)[] = [Accounts, Card, Bills, Savings, Budgets, Left];
