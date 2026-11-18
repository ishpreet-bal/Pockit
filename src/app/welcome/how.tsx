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

const ACCOUNTS = 4750;
// The four amounts that come off, in two steps of two: what's already spoken for
// (cards, then bills), and what's set aside (savings, then budgets).
const STEPS = [
  { key: 'cards', step: 1, label: 'Card balances', amount: 540, color: 'var(--hue-coral)' },
  { key: 'bills', step: 1, label: 'Bills before payday', amount: 1420, color: 'var(--hue-gold)' },
  { key: 'savings', step: 2, label: 'Savings to set aside', amount: 200, color: 'var(--hue-violet)' },
  { key: 'budgets', step: 2, label: 'Budgets not spent yet', amount: 1240, color: 'var(--hue-sky)' },
] as const;
const AVAILABLE = ACCOUNTS - STEPS.reduce((t, s) => t + s.amount, 0); // 1,350: an everyday month, not a wealthy one
const DAYS = 12;

const COPY = [
  { title: 'Start with what’s in your accounts', body: 'The chequing and savings accounts you spend from, added up.', color: 'var(--accent)' },
  { title: 'Take off what’s already spoken for', body: 'Card balances first, since that money is already spent. Then the bills due before your next pay: rent, phone, anything else.', color: 'var(--hue-coral)' },
  { title: 'Set aside savings, and room for your budgets', body: 'What you plan to move to your goals this month, and the part of each budget you haven’t used yet.', color: 'var(--hue-violet)' },
  { title: 'What’s left is yours to spend', body: `${'$'}${AVAILABLE.toLocaleString('en-CA')} until payday. Tap any line in the app to see what’s in it, or change it.`, color: 'var(--positive)' },
];

// Four beats, one per step. Inside a beat the change happens in the middle, so
// each step is readable before and after; a step with two amounts takes them off
// one after the other.
const BEATS = COPY.length;
const beat = (i: number) => [i / BEATS, (i + 1) / BEATS] as const;
const act = (i: number, from = 0.18, to = 0.72) => { const [s, e] = beat(i); return [s + (e - s) * from, s + (e - s) * to] as const; };
/** When one amount comes off: its half of its step's change. */
const off = (k: number) => {
  const { step } = STEPS[k]!;
  const first = STEPS.findIndex((x) => x.step === step) === k;
  return act(step, first ? 0.14 : 0.46, first ? 0.42 : 0.74);
};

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
        {COPY.map((s, i) => <Step key={s.title} i={i} p={p} title={s.title} body={s.body} color={s.color} />)}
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
    <motion.li className="relative flex min-h-[44vh] items-center py-6 lg:min-h-[60vh]" style={{ opacity }}>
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
  STEPS.forEach((s, k) => { const [a, b] = off(k); inputs.push(a, b); outputs.push(left, left - s.amount); left -= s.amount; });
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
          const parts: { left: number; width: number; color: string; range: readonly [number, number] }[] = STEPS.map((s, k) => { const part = { left: at, width: s.amount / ACCOUNTS, color: s.color, range: off(k) }; at += s.amount / ACCOUNTS; return part; });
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
  const [a, b] = off(k);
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
      {[['Chequing', 2950, 'var(--hue-sky)'], ['Savings', 1800, 'var(--hue-leaf)']].map(([n, v, c]) => (
        <div key={n as string} className={`${tile} flex flex-col justify-between`}>
          <span className="flex items-center gap-2 text-sm text-[var(--text-muted)]"><span className="h-2 w-2 rounded-full" style={{ background: c as string }} />{n as string}</span>
          <span className="text-2xl font-bold tabular-nums">{money(v as number)}</span>
        </div>
      ))}
    </div>
  );
}
/** Step 2: the card balance, then the bills due before payday. */
function Owed() {
  return (
    <div className="grid h-full grid-cols-[0.85fr_1.15fr] gap-3">
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#e46a43] to-[#a63b1d] p-3.5 text-white shadow-[0_14px_30px_-16px_#c4502b]">
        <span className="text-[11px] font-semibold uppercase tracking-wider opacity-80">Visa •••• 4417</span>
        <span className="absolute right-3.5 top-3.5 h-5 w-8 rounded-md bg-white/25" />
        <span className="absolute bottom-3.5 left-3.5">
          <span className="block text-xs opacity-80">Owing</span>
          <span className="block text-xl font-bold tabular-nums">{money(540)}</span>
        </span>
      </div>
      <div className="flex flex-col justify-between gap-1.5">
        {[['Rent', 1300, '6 days'], ['Phone', 65, '9 days'], ['Internet', 55, '11 days']].map(([n, v, d]) => (
          <div key={n as string} className={`${tile} flex flex-1 items-center justify-between py-1.5`}>
            <span className="text-sm">{n as string} <span className="text-[var(--text-muted)]">· {d as string}</span></span>
            <span className="text-sm tabular-nums">{money(v as number)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
/** Step 3: what goes to goals this month, then what's left in each budget. */
function SetAside() {
  return (
    <div className="grid h-full grid-cols-2 gap-3">
      <div className={`${tile} flex flex-col justify-between py-2.5`}>
        {[['Emergency fund', 125, 0.42], ['Summer trip', 75, 0.3]].map(([n, v, f]) => (
          <div key={n as string}>
            <div className="flex items-baseline justify-between gap-2 text-sm"><span className="truncate">{n as string}</span><span className="font-semibold tabular-nums">{money(v as number)}</span></div>
            <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-[var(--surface-2)]"><span className="block h-full rounded-full bg-[var(--hue-violet)]" style={{ width: `${(f as number) * 100}%` }} /></span>
          </div>
        ))}
      </div>
      <div className={`${tile} flex flex-col justify-between py-2.5`}>
        {[['Groceries', 480], ['Eating out', 180], ['Transit', 140], ['Everything else', 440]].map(([n, v]) => (
          <div key={n as string} className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate">{n as string}</span><span className="tabular-nums text-[var(--text-muted)]">{money(v as number)}</span>
          </div>
        ))}
      </div>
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

const PANELS: ((props: { p: MotionValue<number> }) => React.ReactNode)[] = [Accounts, Owed, SetAside, Left];
