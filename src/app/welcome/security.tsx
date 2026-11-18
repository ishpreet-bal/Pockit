'use client';

/**
 * Security, on a night band the page fades into (soft edges, no box). A shield
 * draws itself, its checks light up one by one, and each protection arrives as
 * its own card as you reach it. Every claim here is something the code does:
 * Plaid read-only access; bank tokens sealed with AES-256-GCM per space; scrypt
 * password hashes, lockout after failed attempts, optional two-step sign-in and
 * Face ID in the iPhone app; every request checked against the signed-in account;
 * AI off until you agree; delete removes your data and disconnects your banks.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Draw, Lines, Rise, Stage, useMap } from './scroll';
import { motion } from 'framer-motion';

const ink = '#c9c9ff';

const CARDS: { title: string; body: string; status: string; color: string; icon: ReactNode }[] = [
  {
    title: 'Read-only bank connection', color: '#8fd3ff', status: 'Always',
    body: 'Banks connect through Plaid. Pockit can read balances and transactions but can’t move money, and never sees your bank password.',
    icon: <path d="M4 10h16M6 10v7m4-7v7m4-7v7m4-7v7M3 20h18M12 3l9 5H3l9-5z" />,
  },
  {
    title: 'Bank keys encrypted', color: '#b8a6ff', status: 'AES-256-GCM',
    body: 'The keys that let Pockit read your bank are encrypted before they’re stored, and only open for your account.',
    icon: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
  },
  {
    title: 'Sign-in protection', color: '#ffb38f', status: 'Two-step optional',
    body: 'Passwords are stored as scrypt hashes, accounts lock after repeated failed attempts, and you can add two-step sign-in or Face ID.',
    icon: <><circle cx="12" cy="8" r="4" /><path d="M5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" /></>,
  },
  {
    title: 'Only you see your money', color: '#7fe0b0', status: 'Every request',
    body: 'Every request is checked against the account that’s signed in. Shared spaces show only what you put in them.',
    icon: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  },
  {
    title: 'AI only if you say so', color: '#ffd77a', status: 'Off by default',
    body: 'Pock and receipt reading stay off until you turn them on, and you can turn them off again.',
    icon: <path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4L12 3zM18 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2z" />,
  },
  {
    title: 'You’re in control', color: '#ff9fb8', status: 'Any time',
    body: 'Disconnect a bank whenever you like. Deleting your account removes your data and disconnects your banks.',
    icon: <><path d="M4 7h16M10 11v6m4-6v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  },
];

const PILLS = ['Read-only bank access', 'Encrypted bank keys', 'Lockout after failed sign-ins', 'AI off by default'];

export function Security() {
  return (
    <div className="relative">
      <div className="grid gap-14 lg:grid-cols-[0.85fr_1.15fr] lg:gap-16">
        <Stage offset={['start 0.85', 'center 0.55']} className="lg:sticky lg:top-28 lg:self-start">
          <Rise at={[0, 0.25]} y={14}><span className="inline-flex items-center gap-2 text-sm font-semibold" style={{ color: ink }}><span className="h-1.5 w-6 rounded-full" style={{ background: ink }} />Security</span></Rise>
          <Lines lines={['Private by design,', 'not by promise.']} at={[0.04, 0.4]} className="mt-3 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.025em] text-white sm:text-[2.6rem]" />
          <Rise at={[0.2, 0.5]} y={16}>
            <p className="mt-4 max-w-md text-[17px] leading-relaxed text-white/70">We don’t sell your data or show you ads. The privacy policy lists every company that handles it, and why.</p>
            <Link href="/privacy" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline" style={{ color: ink }}>Read the privacy policy <span aria-hidden>→</span></Link>
          </Rise>
          <Shield />
        </Stage>

        <div className="grid gap-4 sm:grid-cols-2">
          {CARDS.map((c, i) => <Protection key={c.title} i={i} {...c} />)}
        </div>
      </div>
    </div>
  );
}

function Shield() {
  const fill = useMap([0.42, 0.62], [0, 1]);
  return (
    <div className="relative mt-10 flex items-center gap-6 sm:gap-8">
      <div className="relative h-36 w-32 shrink-0 sm:h-44 sm:w-40">
        <span aria-hidden className="pk-ping absolute inset-4 rounded-full border border-[#8f8fff]/40" />
        <svg viewBox="0 0 120 140" className="relative h-full w-full" aria-hidden>
          <motion.path d="M60 8l44 16v34c0 30-19 54-44 66C35 112 16 88 16 58V24L60 8z" fill="url(#pk-shield)" style={{ opacity: fill }} />
          <Draw d="M60 8l44 16v34c0 30-19 54-44 66C35 112 16 88 16 58V24L60 8z" at={[0.1, 0.48]} stroke={ink} width={2.5} />
          <Draw d="M42 66l13 13 25-27" at={[0.55, 0.72]} stroke="#ffffff" width={5} />
          <defs>
            <linearGradient id="pk-shield" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6d6dff" stopOpacity="0.55" />
              <stop offset="1" stopColor="#8b5cf6" stopOpacity="0.25" />
            </linearGradient>
          </defs>
        </svg>
      </div>
      <ul className="space-y-2">
        {PILLS.map((t, i) => (
          <Rise key={t} as="li" at={[0.5 + i * 0.07, 0.66 + i * 0.07]} x={-14} y={0} className="flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-sm text-white/85">
            <span className="relative flex h-2 w-2"><span aria-hidden className="pk-blip absolute inset-0 rounded-full bg-[#7fe0b0]" /><span className="relative h-2 w-2 rounded-full bg-[#7fe0b0]" /></span>
            {t}
          </Rise>
        ))}
      </ul>
    </div>
  );
}

function Protection({ i, title, body, status, color, icon }: (typeof CARDS)[number] & { i: number }) {
  // Each card is driven by its own position, so on a phone every card animates
  // as you reach it; side by side, the right-hand card follows a beat later.
  const lag = (i % 2) * 0.12;
  return (
    <Stage offset={['start 0.96', 'start 0.55']}>
      <Rise at={[lag, 0.6 + lag]} y={36} scale={0.97} className="group h-full rounded-[22px] border border-white/10 bg-white/[0.045] p-5 transition-colors hover:border-white/20 hover:bg-white/[0.07]">
        <div className="flex items-center justify-between">
          <Rise at={[lag + 0.2, lag + 0.55]} scale={0.4} y={0} rotate={-20} className="grid h-11 w-11 place-items-center rounded-2xl" style={{ background: `color-mix(in oklab, ${color} 18%, transparent)` }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{icon}</svg>
          </Rise>
          <Rise at={[lag + 0.45, lag + 0.75]} y={0} x={10} className="flex items-center gap-1.5 text-xs font-semibold text-white/60">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />{status}
          </Rise>
        </div>
        <h3 className="mt-4 font-semibold text-white">{title}</h3>
        <p className="mt-1.5 text-[15px] leading-relaxed text-white/70">{body}</p>
      </Rise>
    </Stage>
  );
}
