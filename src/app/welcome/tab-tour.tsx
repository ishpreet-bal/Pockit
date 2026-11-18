'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, useTransform } from 'framer-motion';
import { Rise, useProgress } from './scroll';

/**
 * Every tab, in a phone that moves through them on its own: real screens from the
 * app (sample money), each sliding into the next the way the app itself moves.
 * Tap a tab to go straight to it. Pauses off screen; with reduced motion it just
 * swaps screens.
 */

const TABS = [
  { key: 'home', label: 'Home', hue: 'violet', title: 'What you can spend, and why', body: 'Available to spend after cards, bills, savings and budgets, every step shown. Overview, Spending and Activity, all in one tab.' },
  { key: 'spending', label: 'Spending', hue: 'sky', title: 'Budgets that track themselves', body: 'Each category against its budget, month by month, with your bills and subscriptions in one list.' },
  { key: 'activity', label: 'Activity', hue: 'coral', title: 'Every purchase, findable', body: 'Search, filter by date, category or account, and fix a category, split a bill or leave something out in a tap.' },
  { key: 'goals', label: 'Goals', hue: 'gold', title: 'Savings with a plan', body: 'Split your monthly savings across goals and see when each one is done. Change it and your spending updates too.' },
  { key: 'together', label: 'Together', hue: 'leaf', title: 'Money you share', body: 'Split purchases, see who owes who, and share a budget with a partner or roommates.' },
] as const;

const DWELL = 5200;

export function TabTour() {
  const [active, setActive] = useState(0);
  const [prev, setPrev] = useState<number | null>(null);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Arrival follows scroll: the phone tips up into place and the tabs slide in.
  const p = useProgress(ref, ['start 0.9', 'start 0.25']);
  const tiltX = useTransform(p, [0, 0.75], [22, 0]);
  const lift = useTransform(p, [0, 0.75], [110, 0]);
  const shown = useTransform(p, [0, 0.35], [0, 1]);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setVisible(true); return; }
    const io = new IntersectionObserver(([e]) => setVisible(Boolean(e?.isIntersecting)), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const go = (i: number) => { if (i === active) return; setPrev(active); setActive(i); };

  useEffect(() => {
    if (!visible || paused) return;
    const t = setTimeout(() => go((active + 1) % TABS.length), DWELL);
    return () => clearTimeout(t);
  });

  const tab = TABS[active]!;
  return (
    <div ref={ref} className="grid items-center gap-10 md:grid-cols-[1fr_auto]" onPointerEnter={(e) => { if (e.pointerType === 'mouse') setPaused(true); }} onPointerLeave={(e) => { if (e.pointerType === 'mouse') setPaused(false); }}>
      <ol className="order-2 space-y-2 md:order-1">
        {TABS.map((t, i) => {
          const on = i === active;
          return (
            <Rise as="li" key={t.key} p={p} at={[0.12 + i * 0.07, 0.5 + i * 0.07]} x={-36} y={0}>
              <button type="button" onClick={() => go(i)} aria-pressed={on}
                className={`pk-hue-${t.hue} group relative w-full overflow-hidden rounded-[18px] border p-4 text-left transition-all duration-300 ${on ? 'border-transparent bg-[var(--surface)] shadow-[var(--shadow-md)]' : 'border-transparent hover:bg-[var(--surface)]'}`}>
                <span className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] text-sm font-bold transition-colors" style={{ background: on ? 'var(--hue-fill)' : 'var(--hue-soft)', color: on ? '#fff' : 'var(--hue)' }}>{i + 1}</span>
                  <span className="min-w-0">
                    <span className={`block font-semibold ${on ? '' : 'text-[var(--text-muted)]'}`}>{t.label}</span>
                    {on ? <span className="block text-sm text-[var(--text-muted)]">{t.title}</span> : null}
                  </span>
                </span>
                {on ? <span className="mt-2 block pl-12 text-sm leading-relaxed text-[var(--text-muted)] pk-fade-in">{t.body}</span> : null}
                {on && visible && !paused ? <span key={`bar-${active}`} className="pk-progress absolute bottom-0 left-0 h-[3px]" style={{ background: 'var(--hue)', animationDuration: `${DWELL}ms` }} /> : null}
              </button>
            </Rise>
          );
        })}
      </ol>

      <div className="order-1 mx-auto md:order-2" style={{ perspective: 1400 }}>
        <motion.div style={{ rotateX: tiltX, y: lift, opacity: shown, transformOrigin: '50% 100%' }}>
        <div className={`pk-hue-${tab.hue} relative rounded-[46px] p-[10px] transition-[box-shadow] duration-700`} style={{ background: '#1b1a19', boxShadow: '0 30px 80px -30px var(--hue), 0 12px 30px -12px rgba(0,0,0,0.35)' }}>
          <div className="relative h-[560px] w-[260px] overflow-hidden rounded-[37px] bg-[var(--bg)] sm:h-[600px] sm:w-[278px]">
            {TABS.map((t, i) => {
              const state = i === active ? 'pk-screen-in' : i === prev ? 'pk-screen-out' : 'pk-screen-hidden';
              return (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={t.key} src={`/welcome/tab-${t.key}.jpg`} alt={i === active ? `Pockit's ${t.label} tab` : ''} aria-hidden={i !== active}
                  loading={i === 0 ? 'eager' : 'lazy'} className={`pk-screen absolute inset-0 h-full w-full object-cover object-top ${state}`} />
              );
            })}
          </div>
        </div>
        </motion.div>
      </div>
    </div>
  );
}
