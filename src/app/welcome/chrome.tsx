'use client';

/** The page around the sections: the purple light, the hero's depth, and the nav. */

import { useEffect, useState, type ReactNode } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'framer-motion';
import { useCalm, useDrift } from './scroll';

/**
 * Pockit's purple, behind the top of the page. Several soft pools of colour that
 * fade to nothing on every side, so there is no edge anywhere, and they drift
 * slower than the page as you scroll, which gives the hero some depth. The deepest
 * colour sits above and beside the headline rather than behind body text.
 */
export function Aurora() {
  const slow = useDrift([0, 1400], [0, 260]);
  const slower = useDrift([0, 1400], [0, 140]);
  const counter = useDrift([0, 1400], [0, -90]);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-20 -z-10 h-[1700px] select-none">
      <motion.div className="absolute inset-0" style={{ y: slower, background: 'radial-gradient(44% 34% at 8% 10%, color-mix(in oklab, var(--accent-fill) 22%, transparent), transparent 72%)' }} />
      <motion.div className="absolute inset-0" style={{ y: counter, background: 'radial-gradient(38% 36% at 92% 22%, color-mix(in oklab, var(--hue-violet) 19%, transparent), transparent 70%)' }} />
      <motion.div className="absolute inset-0" style={{ y: slow, background: 'radial-gradient(30% 22% at 62% 4%, color-mix(in oklab, var(--hue-sky) 9%, transparent), transparent 70%)' }} />
      <motion.div className="absolute inset-0" style={{ y: slower, background: 'radial-gradient(64% 26% at 46% 56%, color-mix(in oklab, var(--accent-fill) 10%, transparent), transparent 74%)' }} />
    </div>
  );
}

/** A soft pool of colour behind a section, fading out on every side (no crop). */
export function Glow({ className = '', color = 'var(--accent-fill)', strength = 14 }: { className?: string; color?: string; strength?: number }) {
  return (
    <div aria-hidden className={`pointer-events-none absolute -z-10 ${className}`}
      style={{ background: `radial-gradient(closest-side, color-mix(in oklab, ${color} ${strength}%, transparent), transparent)` }} />
  );
}

/** Moves with the page at its own pace (hero depth). Still with reduced motion. */
export function Drift({ children, y = 0, x = 0, fade = false, className }: { children: ReactNode; y?: number; x?: number; fade?: boolean; className?: string }) {
  const ty = useDrift([0, 800], [0, y]);
  const tx = useDrift([0, 800], [0, x]);
  const calm = useCalm();
  const { scrollY } = useScroll();
  const opacity = useTransform(scrollY, [460, 960], [1, 0.3]);
  return <motion.div className={className} style={{ y: ty, x: tx, ...(fade && !calm ? { opacity } : null) }}>{children}</motion.div>;
}

// Five at most; the questions are at the bottom of the page (and in the footer).
const LINKS = [['how', 'How it works'], ['app', 'App'], ['features', 'Features'], ['together', 'Together'], ['security', 'Security']] as const;

/** Section links that show where you are, and a thin line that tracks your way down the page. */
export function NavLinks() {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<string, number>();
    // The section crossing the middle band of the screen is "here".
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) seen.set(e.target.id, e.isIntersecting ? e.intersectionRatio : 0);
      let best: string | null = null, top = 0;
      for (const [id, r] of seen) if (r > top) { top = r; best = id; }
      setActive(best);
    }, { rootMargin: '-45% 0px -45% 0px', threshold: [0, 0.01, 0.5, 1] });
    for (const [id] of LINKS) { const el = document.getElementById(id); if (el) io.observe(el); }
    return () => io.disconnect();
  }, []);
  return (
    <nav aria-label="Sections" className="ml-auto hidden items-center gap-1 text-sm lg:flex">
      {LINKS.map(([id, label]) => (
        <a key={id} href={`#${id}`} aria-current={active === id ? 'location' : undefined}
          className={`relative isolate rounded-full px-3 py-1.5 transition-colors ${active === id ? 'text-[var(--text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}>
          {active === id ? <motion.span layoutId="pk-nav-pill" className="absolute inset-0 -z-10 rounded-full bg-[var(--accent-soft)]" transition={{ type: 'spring', stiffness: 400, damping: 34 }} /> : null}
          {label}
        </a>
      ))}
    </nav>
  );
}

export function ReadingLine() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 300, damping: 40, restDelta: 0.001 });
  return <motion.span aria-hidden className="absolute inset-x-0 bottom-[-1px] h-[2px] origin-left bg-gradient-to-r from-[var(--accent)] to-[var(--hue-violet)]" style={{ scaleX }} />;
}
