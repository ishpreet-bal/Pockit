'use client';

/**
 * Security, said calmly in Pockit's purple, turned down: a soft lavender panel, a
 * small illustration (a shield over a bank card, drawn once as you arrive), and the
 * protections laid out across the page. No glow, no blur, no dark band, nothing
 * that pulses.
 *
 * Every claim is something the code does:
 * - read-only bank access (balances and transactions; no payments);
 * - bank tokens sealed with AES-256-GCM per space;
 * - scrypt password hashes, lockout after failed attempts, optional two-step
 *   sign-in, and Face ID in the iPhone app (mobile/lib/lock.tsx);
 * - row-level security in the database, so each account reaches only its own data
 *   (and a shared space only what's put in it);
 * - AI off until you agree; Pock proposes, you confirm, it never moves money;
 * - deleting your account removes your data and disconnects your banks.
 */

import type { ReactNode } from 'react';
import Link from 'next/link';
import { Draw, Lines, Rise, Stage } from './scroll';

const ROWS: { title: string; body: string; icon: ReactNode }[] = [
  { title: 'Read-only bank connections', body: 'Pockit sees balances and transactions. It can’t move money or see your bank password.', icon: <path d="M4 10h16M6 10v7m4-7v7m4-7v7m4-7v7M3 20h18M12 3l9 5H3l9-5z" /> },
  { title: 'Bank keys encrypted', body: 'The keys that read your bank are encrypted (AES-256-GCM) before they’re stored.', icon: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 018 0v3" /></> },
  { title: 'Only you see your money', body: 'The database keeps each account’s data to that account. Shared spaces show only what’s put in them.', icon: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></> },
  { title: 'Careful sign-in', body: 'Hashed passwords, a lock after repeated wrong tries, optional two-step sign-in and Face ID.', icon: <><circle cx="12" cy="8" r="4" /><path d="M5 20c1.5-3.5 4-5 7-5s5.5 1.5 7 5" /></> },
  { title: 'AI only if you say so', body: 'Pock stays off until you turn it on, and changes nothing until you confirm.', icon: <path d="M12 3l1.8 4.6L18 9l-4.2 1.4L12 15l-1.8-4.6L6 9l4.2-1.4L12 3z" /> },
  { title: 'You’re in control', body: 'Disconnect a bank any time. Deleting your account removes your data and disconnects your banks.', icon: <><path d="M4 7h16M10 11v6m4-6v6" /><path d="M6 7l1 13h10l1-13M9 7V4h6v3" /></> },
];

/**
 * One soft lavender panel, laid out across rather than down: the heading and a
 * small illustration side by side, then the six protections as a 3-by-2 grid on
 * a wide screen and a row you swipe through on a phone.
 */
export function Security() {
  return (
    <div className="rounded-[32px] border border-[color-mix(in_oklab,var(--accent)_14%,var(--border))] bg-[linear-gradient(180deg,color-mix(in_oklab,var(--accent)_8%,var(--surface))_0%,color-mix(in_oklab,var(--accent)_3%,var(--bg))_100%)] px-5 py-8 sm:px-10 sm:py-10">
      <Stage offset={['start 0.9', 'start 0.45']} className="grid items-center gap-6 md:grid-cols-[1fr_auto] md:gap-10">
        <div>
          <Rise at={[0, 0.3]} y={12}>
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--accent)]">
              <span className="h-1.5 w-6 rounded-full bg-[var(--accent)]" />Security and privacy
            </p>
          </Rise>
          <Lines lines={['Private by design,', 'not by promise.']} at={[0.05, 0.45]} className="mt-3 text-[2rem] font-extrabold leading-[1.08] tracking-[-0.025em] sm:text-[2.6rem]" />
          <Rise at={[0.25, 0.6]} y={12}>
            <p className="mt-3 max-w-xl text-[17px] leading-relaxed text-[var(--text-muted)]">We don’t sell your data or show you ads. The privacy policy lists every company that handles it, and why.</p>
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
              <Link href="/privacy" className="text-[var(--accent)] hover:underline">Privacy policy <span aria-hidden>→</span></Link>
              <a href="#faq" className="text-[var(--accent)] hover:underline">Common questions <span aria-hidden>↓</span></a>
            </div>
          </Rise>
        </div>
        <Illustration />
      </Stage>

      <Stage offset={['start 0.95', 'start 0.6']}>
        <ul className="-mx-5 mt-7 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-px-5 px-5 pb-1 [scrollbar-width:none] sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:px-0 lg:grid-cols-3 [&::-webkit-scrollbar]:hidden">
          {ROWS.map((r, i) => (
            <Rise key={r.title} as="li" at={[i * 0.05, 0.5 + i * 0.05]} y={14}
              className="flex w-[76%] shrink-0 snap-start gap-3.5 rounded-[20px] border border-[color-mix(in_oklab,var(--accent)_10%,var(--border))] bg-[var(--surface)] p-4 sm:w-auto">
              <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{r.icon}</svg>
              </span>
              <div>
                <h3 className="font-semibold">{r.title}</h3>
                <p className="mt-0.5 text-[14.5px] leading-relaxed text-[var(--text-muted)]">{r.body}</p>
              </div>
            </Rise>
          ))}
        </ul>
      </Stage>
    </div>
  );
}

/**
 * A shield resting over a bank card, in soft purple, with a small green check.
 * The shield's outline draws once as it comes into view; nothing loops.
 */
function Illustration() {
  return (
    <div className="hidden w-[300px] md:block" aria-hidden>
      <svg viewBox="0 0 320 170" className="w-full">
        <rect x="8" y="22" width="300" height="140" rx="70" fill="var(--surface)" opacity="0.7" />
        {/* the card */}
        <g transform="translate(40 58) rotate(-6)">
          <rect width="150" height="94" rx="14" fill="var(--surface)" stroke="var(--border-strong)" />
          <rect x="16" y="20" width="26" height="19" rx="4" fill="var(--accent-soft)" stroke="var(--accent)" strokeOpacity="0.5" />
          <rect x="16" y="58" width="72" height="7" rx="3.5" fill="var(--surface-2)" />
          <rect x="16" y="72" width="44" height="7" rx="3.5" fill="var(--surface-2)" />
        </g>
        {/* the shield */}
        <g transform="translate(176 20)">
          <path d="M52 6l42 15v32c0 29-18 51-42 62C28 104 10 82 10 53V21L52 6z" fill="var(--surface)" />
          <Draw d="M52 6l42 15v32c0 29-18 51-42 62C28 104 10 82 10 53V21L52 6z" at={[0.15, 0.55]} stroke="var(--accent)" width={3} />
          <rect x="37" y="52" width="30" height="24" rx="5" fill="var(--accent)" />
          <path d="M43 52v-6a9 9 0 0118 0v6" fill="none" stroke="var(--accent)" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="52" cy="64" r="3" fill="var(--surface)" />
        </g>
        {/* the check */}
        <g transform="translate(262 112)">
          <circle r="15" fill="var(--positive)" />
          <path d="M-6 0l4 4 8-9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      </svg>
    </div>
  );
}
