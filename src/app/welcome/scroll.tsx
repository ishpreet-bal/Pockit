'use client';

/**
 * The website's scroll system. Every animation on the page is a function of where
 * the reader is, not of time: a section's progress runs 0 → 1 as it moves through
 * the screen, and each piece maps a slice of that progress to opacity and
 * transform. So
 *   - scrolling never waits for anything, and fast scrolling lands on the right state;
 *   - scrolling back reverses it, and coming back replays it, in either direction;
 *   - jumping straight to a section (#security) shows it complete.
 * Values are framer-motion MotionValues: styles update without React re-rendering,
 * and only transform and opacity change, so nothing reflows.
 *
 * With reduced motion every progress is 1, so everything is simply shown, finished.
 */

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { motion, motionValue, useScroll, useSpring, useTransform, type MotionValue } from 'framer-motion';

type Offset = NonNullable<NonNullable<Parameters<typeof useScroll>[0]>['offset']>;

/** Progress for reduced motion and for anything outside a scene: finished. */
const DONE = motionValue(1);

/** Default: starts as the top of the element comes up from the bottom of the screen, done when it is a third of the way down. */
export const ENTER: Offset = ['start 0.95', 'start 0.35'];

/**
 * 0 → 1 as `ref` moves through the screen between the two `offset` points. Lightly
 * sprung, so a mouse wheel's steps glide instead of jumping. Reduced motion: always 1.
 */
export function useProgress(ref: RefObject<HTMLElement | null>, offset: Offset = ENTER, smooth = true): MotionValue<number> {
  const calm = useCalm();
  const { scrollYProgress } = useScroll({ target: ref, offset });
  const sprung = useSpring(scrollYProgress, { stiffness: 260, damping: 40, mass: 0.4, restDelta: 0.0005 });
  if (calm) return DONE;
  return smooth ? sprung : scrollYProgress;
}

/**
 * True when the visitor asked for less motion (and follows the setting if it
 * changes). Read after the first render, so the page hydrates exactly as the
 * server drew it and then settles into its finished state.
 */
export function useCalm() {
  const quiet = useContext(QuietContext);
  const [calm, setCalm] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const update = () => setCalm(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);
  return calm || quiet;
}

/**
 * Animation is kept for a handful of sections where it explains something (the
 * hero, How it works, the app tour, saving toward a goal, money shared with
 * someone). Everything else is presentation, not performance: wrapped in Quiet,
 * its pieces render finished from the first paint, and the block as a whole
 * fades up once, gently, the first time it comes into view. No scrubbing, no
 * replay, nothing to wait for.
 */
const QuietContext = createContext(false);
export function Quiet({ children, className, as = 'div' }: { children: ReactNode; className?: string; as?: 'div' | 'section' }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setSeen(true); return; }
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { setSeen(true); io.disconnect(); } }, { rootMargin: '0px 0px -8% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const Tag = as;
  return (
    <QuietContext.Provider value={true}>
      <Tag ref={ref} className={`pk-quiet${seen ? ' is-in' : ''}${className ? ` ${className}` : ''}`}>{children}</Tag>
    </QuietContext.Provider>
  );
}

const Scene = createContext<MotionValue<number>>(DONE);
export const useScene = () => useContext(Scene);

/** Supplies a progress to everything inside it (Rise, Fill, Count, Draw…). */
export function SceneProvider({ value, children }: { value: MotionValue<number>; children: ReactNode }) {
  return <Scene.Provider value={value}>{children}</Scene.Provider>;
}

type Tag = 'div' | 'section' | 'article' | 'header' | 'li' | 'ul' | 'ol' | 'figure' | 'span' | 'p';

/** A block whose own position drives the pieces inside it. */
export function Stage({ children, offset = ENTER, className, id, as = 'div', style }: { children: ReactNode; offset?: Offset; className?: string; id?: string; as?: Tag; style?: CSSProperties }) {
  const ref = useRef<HTMLElement>(null);
  const p = useProgress(ref, offset);
  const Tag = as as 'div';
  return (
    <Tag ref={ref as RefObject<HTMLDivElement>} id={id} className={className} style={style}>
      <Scene.Provider value={p}>{children}</Scene.Provider>
    </Tag>
  );
}

type Range = [number, number];

/**
 * Moves into place over the slice `at` of the scene's progress. Pick the motion
 * per use: rise (y), slide (x), grow (scale), turn (rotate). Fades unless `fade` is false.
 */
export function Rise({ children, at = [0, 1], y = 28, x = 0, scale = 1, rotate = 0, fade = true, className, style, as = 'div', p: own }: {
  children?: ReactNode; at?: Range; y?: number; x?: number; scale?: number; rotate?: number; fade?: boolean;
  className?: string; style?: CSSProperties; as?: Tag; p?: MotionValue<number>;
}) {
  const scene = useScene();
  const p = own ?? scene;
  const opacity = useTransform(p, at, [fade ? 0 : 1, 1]);
  const ty = useTransform(p, at, [y, 0]);
  const tx = useTransform(p, at, [x, 0]);
  const s = useTransform(p, at, [scale, 1]);
  const r = useTransform(p, at, [rotate, 0]);
  const M = motion[as] as typeof motion.div;
  // Only the transforms in use, so the browser composes as little as it can.
  return (
    <M className={className} style={{
      ...style,
      ...(fade ? { opacity } : null),
      ...(y ? { y: ty } : null),
      ...(x ? { x: tx } : null),
      ...(scale !== 1 ? { scale: s } : null),
      ...(rotate ? { rotate: r } : null),
    }}>{children}</M>
  );
}

/**
 * A heading that slides up out of a mask, line by line as you scroll. The mask has
 * room below for descenders so nothing is clipped.
 */
export function Lines({ lines, at = [0, 0.45], className, as = 'h2', id }: { lines: ReactNode[]; at?: Range; className?: string; as?: 'h1' | 'h2' | 'h3'; id?: string }) {
  const H = as;
  const span = (at[1] - at[0]) / Math.max(1, lines.length);
  return (
    <H className={className} id={id}>
      {lines.map((line, i) => (
        <span key={i} className="block overflow-hidden pb-[0.12em] -mb-[0.12em]">
          <Rise as="span" className="block" at={[at[0] + i * span * 0.6, at[0] + i * span * 0.6 + span * 1.4]} y={60} fade={false}>{line}</Rise>
        </span>
      ))}
    </H>
  );
}

/** A bar that fills to `to` (0–1) over `at`. Scaled, not resized, so it never reflows. */
export function Fill({ to, at = [0, 1], color, className = 'h-2', track = 'var(--surface-2)', p: own, rounded = true }: { to: number; at?: Range; color: string; className?: string; track?: string; p?: MotionValue<number>; rounded?: boolean }) {
  const scene = useScene();
  const p = own ?? scene;
  const scaleX = useTransform(p, at, [0, to]);
  return (
    <span className={`relative block overflow-hidden ${rounded ? 'rounded-full' : ''} ${className}`} style={{ background: track }}>
      <motion.span className={`absolute inset-0 block origin-left ${rounded ? 'rounded-full' : ''}`} style={{ scaleX, background: color }} />
    </span>
  );
}

/** A figure that counts between two values over `at`. Screen readers hear the final value. */
export function Count({ to, from = 0, at = [0, 1], prefix = '$', suffix = '', className, p: own, decimals = 0 }: { to: number; from?: number; at?: Range; prefix?: string; suffix?: string; className?: string; p?: MotionValue<number>; decimals?: number }) {
  const scene = useScene();
  const p = own ?? scene;
  const value = useTransform(p, at, [from, to]);
  const text = useTransform(value, (n) => `${prefix}${n.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`);
  const final = `${prefix}${to.toLocaleString('en-CA', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;
  return (
    <span className={`tabular-nums ${className ?? ''}`}>
      <span className="sr-only">{final}</span>
      <motion.span aria-hidden>{text}</motion.span>
    </span>
  );
}

/** An SVG stroke that draws itself over `at`. */
export function Draw({ d, at = [0, 1], className, stroke = 'currentColor', width = 2, p: own, dash }: { d: string; at?: Range; className?: string; stroke?: string; width?: number; p?: MotionValue<number>; dash?: string }) {
  const scene = useScene();
  const p = own ?? scene;
  const pathLength = useTransform(p, at, [0, 1]);
  const opacity = useTransform(p, [at[0], at[0] + 0.02], [0, 1]);
  return <motion.path d={d} fill="none" stroke={stroke} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" className={className} style={{ pathLength, opacity }} strokeDasharray={dash} />;
}

/** Any style value mapped from the scene's progress (for one-off effects). */
export function useMap<T>(input: number[], output: T[], own?: MotionValue<number>): MotionValue<T> {
  const scene = useScene();
  return useTransform(own ?? scene, input, output);
}

/** Page-level scroll in pixels, for parallax. Still with reduced motion. */
export function useDrift(range: [number, number], move: [number, number]): MotionValue<number> {
  const calm = useCalm();
  const { scrollY } = useScroll();
  const v = useTransform(scrollY, range, move);
  return calm ? STILL : v;
}
const STILL = motionValue(0);

export { motion };
