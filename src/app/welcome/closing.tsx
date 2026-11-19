'use client';

/**
 * The end of the page. The closing panel opens out to full size as you reach it,
 * a ring closes around the Pock mark, and the words follow. The questions above
 * it slide in one after another.
 */

import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { PockMark } from '@/components/brand/pock-mark';
import { Draw, Lines, Rise, Stage, useMap } from './scroll';

export function Questions({ items }: { items: [string, string][] }) {
  return (
    <div className="grid gap-6 md:grid-cols-[0.8fr_1.2fr] md:gap-10">
      <Stage offset={['start 0.9', 'start 0.45']}>
        <Rise at={[0, 0.3]} y={14}><p className="text-sm font-semibold text-[var(--accent)]">FAQ</p></Rise>
        <Lines lines={['Questions,', 'answered.']} at={[0.05, 0.5]} className="mt-2 text-[2rem] font-extrabold leading-[1.1] tracking-[-0.025em] sm:text-[2.6rem]" />
        <Rise at={[0.35, 0.7]} y={12}><p className="mt-3 max-w-xs text-[var(--text-muted)]">Something else? The demo is the quickest way to see how it works.</p></Rise>
      </Stage>
      <div className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
        {items.map(([q, a]) => (
          <Stage key={q} offset={['start 0.98', 'start 0.75']}>
            <Rise at={[0, 1]} x={30} y={0}>
              <details className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-[17px] font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]">
                  {q}
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-[var(--text-muted)] transition-[transform,background-color] duration-300 group-open:rotate-45 group-open:bg-[var(--accent-soft)] group-open:text-[var(--accent)]" aria-hidden>+</span>
                </summary>
                <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-[var(--text-muted)]">{a}</p>
              </details>
            </Rise>
          </Stage>
        ))}
      </div>
    </div>
  );
}

export function Closing({ actions }: { actions: ReactNode }) {
  return (
    <Stage offset={['start 1', 'start 0.3']}>
      <Panel>
        <div className="relative mx-auto grid h-24 w-24 place-items-center">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
            <circle cx="50" cy="50" r="44" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="5" />
            <Draw d="M50 6 a44 44 0 1 1 0 88 a44 44 0 1 1 0 -88" at={[0.25, 0.75]} stroke="#ffffff" width={5} />
          </svg>
          <Rise at={[0.15, 0.45]} scale={0.5} y={0} className="grid h-14 w-14 place-items-center rounded-2xl bg-white/15"><PockMark className="h-8 w-8" /></Rise>
        </div>
        <Lines lines={['See your month clearly.']} at={[0.3, 0.6]} className="mx-auto mt-6 max-w-xl text-[2.1rem] font-extrabold leading-tight tracking-[-0.025em] sm:text-[3rem]" />
        <Rise at={[0.42, 0.7]} y={16}><p className="mx-auto mt-3 max-w-md text-lg text-white/80">Setup takes a few minutes. Try the demo first if you like.</p></Rise>
        <Rise at={[0.5, 0.8]} y={20} className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">{actions}</Rise>
      </Panel>
    </Stage>
  );
}

/** Opens out from a slightly smaller, rounder card to full width as it comes in. */
function Panel({ children }: { children: ReactNode }) {
  const scale = useMap([0, 0.55], [0.9, 1]);
  const radius = useMap([0, 0.55], [56, 32]);
  const light = useMap([0, 1], ['-30%', '10%']);
  return (
    <motion.div className="relative isolate overflow-hidden px-6 py-16 text-center text-white sm:px-12 sm:py-20"
      style={{ scale, borderRadius: radius, background: 'linear-gradient(135deg, #4f4fd6 0%, #5a46d8 45%, #7445d4 100%)' }}>
      <motion.div aria-hidden className="pointer-events-none absolute -z-10 h-[34rem] w-[34rem] rounded-full"
        style={{ right: '-12rem', top: light, background: 'radial-gradient(closest-side, rgba(255,255,255,0.22), transparent)' }} />
      <div aria-hidden className="pointer-events-none absolute -bottom-40 -left-24 -z-10 h-[26rem] w-[26rem] rounded-full" style={{ background: 'radial-gradient(closest-side, rgba(28,116,184,0.35), transparent)' }} />
      {children}
    </motion.div>
  );
}
