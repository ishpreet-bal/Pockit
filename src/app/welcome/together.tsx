'use client';

/**
 * Together: three people around one shared space. As you scroll, each person
 * appears, a line draws from them to the space, their contribution lands on it,
 * and the shared budget and goal fill. On phones the same pieces stack and the
 * lines are left out.
 */

import type { ReactNode } from 'react';
import { Count, Draw, Fill, Lines, Rise, Stage } from './scroll';

const PEOPLE = [
  { name: 'You', initial: 'Y', color: 'var(--accent-fill)', x: 90, y: 64, put: 900, line: 'M122 96 C 150 130, 170 150, 196 172', chip: [62, 164] },
  { name: 'Priya', initial: 'P', color: 'var(--hue-coral)', x: 510, y: 64, put: 640, line: 'M478 96 C 450 130, 430 150, 404 172', chip: [538, 164] },
  { name: 'Sam', initial: 'S', color: 'var(--hue-gold)', x: 300, y: 432, put: 300, line: 'M300 398 L300 352', chip: [392, 400] },
] as const;
const GOAL = { name: 'Summer trip', saved: PEOPLE.reduce((s, p) => s + p.put, 0), target: 3000 }; // $1,840 of $3,000
const W = 600, H = 480;
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

export function Together() {
  return (
    <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
      <Stage offset={['start 0.9', 'center 0.6']}>
        <Rise at={[0, 0.3]} y={16}>
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--hue-leaf)]"><span className="h-1.5 w-6 rounded-full bg-[var(--hue-leaf)]" />Together</span>
        </Rise>
        <Lines lines={['Money you share,', 'without the awkward', 'maths.']} at={[0.04, 0.45]} className="mt-3 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[2.6rem]" />
        <Rise at={[0.22, 0.55]} y={18}>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-[var(--text-muted)]">Share a budget or a goal with a partner or roommates, split a purchase, and always know who owes who. Your personal money stays private.</p>
        </Rise>
        <Rise at={[0.4, 0.75]} y={24} className="mt-7 max-w-md rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between text-[15px]">
            <span><span className="font-semibold">Groceries</span> <span className="text-[var(--text-muted)]">· split 3 ways</span></span>
            <span className="tabular-nums font-semibold">$96.00</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {[['Priya owes you', '$32'], ['Sam owes you', '$32']].map(([t, v], i) => (
              <Rise key={t} as="span" at={[0.6 + i * 0.08, 0.78 + i * 0.08]} scale={0.7} y={0} className="rounded-full bg-[var(--positive-soft)] px-3 py-1 text-sm font-semibold text-[var(--positive)]">{t} {v}</Rise>
            ))}
          </div>
        </Rise>
      </Stage>

      <Stage offset={['start 0.88', 'center 0.55']} className="relative">
        {/* Wide screens: the people around the space, joined by lines. */}
        <div className="relative mx-auto hidden w-full max-w-[600px] md:block" style={{ aspectRatio: `${W} / ${H}` }}>
          <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            {PEOPLE.map((p, i) => <Draw key={p.name} d={p.line} at={[0.18 + i * 0.1, 0.42 + i * 0.1]} stroke={p.color} width={2.5} dash="2 7" />)}
          </svg>
          {PEOPLE.map((p, i) => (
            <Pos key={p.name} x={p.x} y={p.y}>
              <Person {...p} at={[0.02 + i * 0.08, 0.24 + i * 0.08]} />
            </Pos>
          ))}
          {PEOPLE.map((p, i) => (
            <Pos key={`${p.name}-chip`} x={p.chip[0]} y={p.chip[1]}>
              <Rise at={[0.36 + i * 0.1, 0.5 + i * 0.1]} scale={0.6} y={8} className="whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-sm font-semibold tabular-nums shadow-[var(--shadow-sm)]" style={{ color: p.color }}>+${p.put}</Rise>
            </Pos>
          ))}
          <Pos x={300} y={258}><Space /></Pos>
        </div>

        {/* Phones: the same story, stacked. */}
        <div className="space-y-4 md:hidden">
          <div className="flex justify-center gap-6">
            {PEOPLE.map((p, i) => <Person key={p.name} {...p} at={[0.02 + i * 0.08, 0.24 + i * 0.08]} />)}
          </div>
          <div className="flex justify-center"><Space /></div>
        </div>
      </Stage>
    </div>
  );
}

/** Centres a piece on a point of the 600 × 480 drawing, so it lines up with the SVG. */
function Pos({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return <div className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: pct(x, W), top: pct(y, H) }}>{children}</div>;
}

function Person({ name, initial, color, at }: { name: string; initial: string; color: string; at: [number, number] }) {
  return (
    <Rise at={at} scale={0.5} y={20} className="flex flex-col items-center gap-1.5">
      <span className="relative grid h-14 w-14 place-items-center rounded-full text-lg font-bold text-white shadow-[var(--shadow-md)]" style={{ background: color }}>
        <span aria-hidden className="pk-ping absolute inset-0 rounded-full border-2" style={{ borderColor: color }} />
        {initial}
      </span>
      <span className="text-sm font-semibold">{name}</span>
    </Rise>
  );
}

function Space() {
  return (
    <Rise at={[0.1, 0.4]} scale={0.85} y={30} className="w-[280px] rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[0_24px_60px_-30px_var(--accent-fill)]">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold">Apartment</span>
        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-semibold text-[var(--accent)]">Shared · 3</span>
      </div>
      <p className="mt-3 text-xs text-[var(--text-muted)]">Shared budget this month</p>
      <div className="flex items-baseline justify-between">
        <Count to={1392} at={[0.3, 0.7]} className="text-xl font-bold" />
        <span className="text-sm text-[var(--text-muted)]">of $2,400</span>
      </div>
      <Fill to={1392 / 2400} at={[0.3, 0.7]} color="var(--accent)" className="mt-2 h-2" />
      <div className="mt-4 flex items-baseline justify-between text-xs text-[var(--text-muted)]">
        <span>{GOAL.name}</span>
        <span className="tabular-nums"><Count to={GOAL.saved} at={[0.45, 0.9]} className="font-semibold text-[var(--text)]" /> of ${GOAL.target.toLocaleString('en-CA')}</span>
      </div>
      <Fill to={GOAL.saved / GOAL.target} at={[0.45, 0.9]} color="var(--hue-leaf)" className="mt-1.5 h-2" />
    </Rise>
  );
}
