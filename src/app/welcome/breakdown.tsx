'use client';

import { useEffect, useRef, useState } from 'react';

const STEPS = [
  { label: 'Card balances', amount: 1868, color: 'var(--hue-coral)' },
  { label: 'Bills before payday', amount: 1192, color: 'var(--hue-gold)' },
  { label: 'Savings to set aside', amount: 550, color: 'var(--hue-violet)' },
  { label: 'Budgets not spent yet', amount: 1532, color: 'var(--hue-sky)' },
];
const TOTAL = 10880;
const STEP_MS = 420;

/**
 * Available to spend, built up the way the app builds it. When it first scrolls
 * into view the bar fills one part at a time, each line lighting up with its part,
 * then the answer counts up. It plays once; with reduced motion it simply shows.
 */
export function Breakdown() {
  const ref = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(-1);
  const [shown, setShown] = useState(0);
  const available = TOTAL - STEPS.reduce((t, s) => t + s.amount, 0);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof IntersectionObserver === 'undefined') { setStep(STEPS.length); setShown(available); return; }
    const timers: ReturnType<typeof setTimeout>[] = [];
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      STEPS.forEach((_, i) => timers.push(setTimeout(() => setStep(i), 150 + i * STEP_MS)));
      timers.push(setTimeout(() => {
        setStep(STEPS.length);
        const start = performance.now();
        const tick = (now: number) => {
          const t = Math.min(1, (now - start) / 700);
          setShown(Math.round(available * (1 - Math.pow(1 - t, 3))));
          if (t < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, 150 + STEPS.length * STEP_MS));
    }, { rootMargin: '0px 0px -20% 0px' });
    io.observe(el);
    return () => { io.disconnect(); timers.forEach(clearTimeout); };
  }, [available]);

  const fmt = (n: number) => `$${n.toLocaleString('en-CA')}`;
  return (
    <div ref={ref} className="rounded-[28px] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-[var(--shadow-md)] sm:p-8">
      <div className="flex items-baseline justify-between">
        <span className="text-[var(--text-muted)]">In your accounts</span>
        <span className="text-xl font-bold tabular-nums">{fmt(TOTAL)}</span>
      </div>
      <div className="mt-4 flex h-4 overflow-hidden rounded-full bg-[var(--surface-2)]" role="img"
        aria-label={`Of ${fmt(TOTAL)}: ${STEPS.map((s) => `${s.label} ${fmt(s.amount)}`).join(', ')}; ${fmt(available)} available to spend`}>
        {STEPS.map((s, i) => (
          <span key={s.label} className="h-full border-r-2 border-[var(--surface)] transition-[width] duration-500 ease-out"
            style={{ width: step >= i ? `${(s.amount / TOTAL) * 100}%` : '0%', background: s.color }} />
        ))}
        <span className="h-full transition-[width] duration-500 ease-out" style={{ width: step >= STEPS.length ? `${(available / TOTAL) * 100}%` : '0%', background: 'var(--positive)' }} />
      </div>
      <ul className="mt-5 space-y-3">
        {STEPS.map((s, i) => (
          <li key={s.label} className="flex items-center gap-3 transition-opacity duration-300" style={{ opacity: step >= i ? 1 : 0.35 }}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
            <span className="flex-1 text-[15px]">{s.label}</span>
            <span className="tabular-nums text-[var(--text-muted)]">−{fmt(s.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-5 flex items-baseline justify-between border-t border-[var(--border)] pt-5">
        <span className="font-semibold">Available to spend</span>
        <span className="text-3xl font-extrabold tabular-nums text-[var(--positive)]" aria-label={fmt(available)}>{fmt(shown)}</span>
      </div>
    </div>
  );
}

/** A progress bar that grows to its value the first time it's seen. */
export function GrowBar({ value, color }: { value: number; color: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setOn(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setOn(true); io.disconnect(); } }, { rootMargin: '0px 0px -10% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className="mt-1.5 h-2 overflow-hidden rounded-full bg-[var(--bg)]">
      <div className="h-full rounded-full transition-[width] duration-700 ease-out" style={{ width: on ? `${value * 100}%` : '0%', background: color }} />
    </div>
  );
}
