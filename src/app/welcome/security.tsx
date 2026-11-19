'use client';

/**
 * Security, said calmly: the page's own light surfaces, one quiet entrance, no
 * glow, no pulsing lights. Every claim is something the code does:
 * - read-only bank access (balances and transactions; no payments);
 * - bank tokens sealed with AES-256-GCM per space;
 * - scrypt password hashes, lockout after failed attempts, optional two-step
 *   sign-in, and Face ID in the iPhone app;
 * - row-level security in the database, so each account reaches only its own data
 *   (and a shared space only what's put in it);
 * - AI off until you agree;
 * - deleting your account removes your data and disconnects your banks.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Lines, Rise, Stage } from './scroll';

const CARDS: { title: string; body: string; icon: ReactNode }[] = [
  {
    title: 'Read-only bank connections',
    body: 'Pockit can read balances and transactions. It can’t move money or make payments, and it never sees your bank password.',
    icon: <path d="M4 10h16M6 10v7m4-7v7m4-7v7m4-7v7M3 20h18M12 3l9 5H3l9-5z" />,
  },
  {
    title: 'Bank keys encrypted',
    body: 'The keys that let Pockit read your bank are encrypted (AES-256-GCM) before they’re stored, and only open for your account.',
    icon: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></>,
  },
  {
    title: 'Only you see your money',
    body: 'The database itself keeps each account’s data to that account. A shared space shows only what’s put in it, never your personal money.',
    icon: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  },
  {
    title: 'Careful sign-in',
    body: 'Passwords are stored as scrypt hashes, accounts lock after repeated failed attempts, and you can add two-step sign-in or Face ID.',
    icon: <><circle cx="12" cy="8" r="4" /><path d="M5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" /></>,
  },
  {
    title: 'AI only if you say so',
    body: 'Pock and receipt reading stay off until you turn them on. Pock can suggest changes, and nothing happens until you confirm. It never moves money.',
    icon: <path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4L12 3z" />,
  },
  {
    title: 'You’re in control',
    body: 'Disconnect a bank whenever you like. Deleting your account removes your data and disconnects your banks.',
    icon: <><path d="M4 7h16M10 11v6m4-6v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></>,
  },
];

export function Security() {
  return (
    <div className="grid gap-12 lg:grid-cols-[0.8fr_1.2fr] lg:gap-16">
      <Stage offset={['start 0.9', 'start 0.5']} className="lg:sticky lg:top-28 lg:self-start">
        <Rise at={[0, 0.3]} y={12}>
          <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3l8 3v6c0 5-3.5 8.5-8 9.5C7.5 20.5 4 17 4 12V6l8-3z" /><path d="M8.5 12l2.5 2.5 4.5-5" /></svg>
            Security
          </p>
        </Rise>
        <Lines lines={['Private by design,', 'not by promise.']} at={[0.05, 0.45]} className="mt-3 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[2.6rem]" />
        <Rise at={[0.25, 0.6]} y={12}>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed text-[var(--text-muted)]">We don’t sell your data or show you ads. The privacy policy lists every company that handles it, and why.</p>
          <Link href="/privacy" className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--accent)] hover:underline">Read the privacy policy <span aria-hidden>→</span></Link>
        </Rise>
      </Stage>

      <Stage offset={['start 0.92', 'start 0.55']}>
        <Rise at={[0, 0.6]} y={18}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {CARDS.map((c) => (
              <li key={c.title} className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-5">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{c.icon}</svg>
                </span>
                <h3 className="mt-3.5 font-semibold">{c.title}</h3>
                <p className="mt-1 text-[15px] leading-relaxed text-[var(--text-muted)]">{c.body}</p>
              </li>
            ))}
          </ul>
        </Rise>
      </Stage>
    </div>
  );
}
