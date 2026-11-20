import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

/**
 * Pockit's design system: "Daylight".
 *
 * Mostly white, with soft grey surfaces, one friendly indigo for actions and
 * focus, and colour carried by the categories themselves. Green is kept for money
 * coming in, red for money short. Dark mode is charcoal with the same roles.
 * Headings stay modest; numbers do the talking.
 */

export type Section = 'home' | 'spending' | 'goals' | 'invest' | 'more';

const ACCENT_DARK = '#7b7df2';
const ACCENT_LIGHT = '#4f4fd6';
const sections = (accent: string, soft: string) => ({
  home: { accent, soft }, spending: { accent, soft }, goals: { accent, soft }, invest: { accent, soft }, more: { accent, soft },
});

const dark = {
  bg: '#121316',
  surface: '#1c1d22',
  surface2: '#26282e',
  border: '#2c2e35',
  text: '#f2f3f6',
  textMuted: '#a4a8b3',
  textSubtle: '#777c88',
  positive: '#4cc38a',
  negative: '#ff7b86',
  warning: '#f0b45a',
  section: sections(ACCENT_DARK, '#25264a'),
};

const light: typeof dark = {
  bg: '#f6f7f9',
  surface: '#ffffff',
  surface2: '#eef0f3',
  border: '#e5e7ec',
  text: '#15171c',
  textMuted: '#5b6170',
  textSubtle: '#6f7584',
  positive: '#1a8a57',
  negative: '#d2394a',
  warning: '#a8670d',
  section: sections(ACCENT_LIGHT, '#ececfd'),
};

export type Palette = typeof light;

/** Light, dark, or follow the phone. Set from Settings; 'system' unless the person chose otherwise. */
export type Appearance = 'system' | 'light' | 'dark';
// Pockit follows the phone (light or dark) unless the person picks one in Settings.
let appearance: Appearance = 'system';
const listeners = new Set<() => void>();
export function setAppearance(next: Appearance) { appearance = next; listeners.forEach((l) => l()); }
export function useAppearance(): Appearance {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => appearance, () => appearance);
}

export function useIsDark() {
  const system = useColorScheme();
  const chosen = useAppearance();
  return chosen === 'system' ? system === 'dark' : chosen === 'dark';
}

/* ---------- Accent colour (Settings): Pockit indigo unless the person picks another. ---------- */
// A hue from 0 to 360, or null for Pockit's own indigo. The light theme gets a deeper
// shade and the dark theme a brighter one, so text on it stays readable in both.
let accentHue: number | null = null;
const hueListeners = new Set<() => void>();
export function setAccentHue(next: number | null) { accentHue = next; hueListeners.forEach((l) => l()); }
export function useAccentHue(): number | null {
  return useSyncExternalStore((l) => { hueListeners.add(l); return () => { hueListeners.delete(l); }; }, () => accentHue, () => accentHue);
}
export function hsl(h: number, s: number, l: number): string {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const tinted = new Map<string, Palette>();
function withHue(base: Palette, isDark: boolean, hue: number): Palette {
  const key = `${isDark ? 'd' : 'l'}${hue}`;
  let p = tinted.get(key);
  if (!p) {
    p = { ...base, section: sections(isDark ? hsl(hue, 85, 62) : hsl(hue, 78, 40), isDark ? hsl(hue, 45, 16) : hsl(hue, 70, 92)) };
    tinted.set(key, p);
  }
  return p;
}

/* ---------------- Accessibility: text size, contrast, motion ---------------- */

export type TextSize = 'small' | 'default' | 'large' | 'xlarge';
export type Motion = 'standard' | 'reduced' | 'off';
/**
 * The default is what used to be Small: on a phone it fits names, amounts and notes
 * side by side without squeezing. The other sizes step out from it evenly.
 */
export const TEXT_SCALE: Record<TextSize, number> = { small: 0.85, default: 0.92, large: 1.06, xlarge: 1.2 };
let a11y = { textSize: 'default' as TextSize, highContrast: false, motion: 'standard' as Motion, version: 0 };
const a11yListeners = new Set<() => void>();
/** Text at the chosen size: every hard-coded size goes through this. */
export const fs = (n: number) => Math.round(n * TEXT_SCALE[a11y.textSize]);
export function setA11y(next: Partial<Omit<typeof a11y, 'version'>>) {
  a11y = { ...a11y, ...next, version: a11y.version + 1 };
  applyTextScale();
  a11yListeners.forEach((l) => l());
}
export function useA11y() {
  return useSyncExternalStore((l) => { a11yListeners.add(l); return () => { a11yListeners.delete(l); }; }, () => a11y, () => a11y);
}
/** True when animations should be skipped (Reduce motion, or motion off). */
export const useMotionOff = () => useA11y().motion !== 'standard';

/** Stronger text, borders and accent for High contrast: well past WCAG AA on every surface. */
function contrasted(base: Palette, isDark: boolean): Palette {
  return {
    ...base,
    textMuted: isDark ? '#e4e5ea' : '#2c2e36',
    textSubtle: isDark ? '#c8cad2' : '#454853',
    border: isDark ? '#8a8d99' : '#6b6f7b',
    section: sections(isDark ? '#b3b5ff' : '#2f2fb0', isDark ? '#2a2b55' : '#e2e2fb'),
  };
}

export function useColors(): Palette {
  const isDark = useIsDark();
  const hue = useAccentHue();
  // Reading the accessibility settings here means every screen re-renders when one changes.
  const { highContrast } = useA11y();
  const base = isDark ? dark : light;
  const tinted = hue === null ? base : withHue(base, isDark, hue);
  return highContrast ? contrasted(tinted, isDark) : tinted;
}

/**
 * One rounded, friendly sans for everything. The heavy weight carries the big
 * numbers; the old `serif` names point at it so every screen picks it up.
 */
export const font = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  italic: 'PlusJakartaSans_400Regular_Italic',
  serif: 'PlusJakartaSans_700Bold',
  serifBold: 'PlusJakartaSans_800ExtraBold',
  serifItalic: 'PlusJakartaSans_500Medium_Italic',
};

export const type: Record<'hero' | 'largeTitle' | 'title2' | 'title3' | 'headline' | 'body' | 'bodyStrong' | 'subhead' | 'footnote' | 'caption' | 'eyebrow' | 'label', { fontFamily: string; fontSize: number; letterSpacing?: number; lineHeight?: number; fontVariant?: 'tabular-nums'[] }> = {
  hero: { fontFamily: font.serifBold, fontSize: 40, letterSpacing: -1.4, lineHeight: 48, fontVariant: ['tabular-nums' as const] },
  largeTitle: { fontFamily: font.serifBold, fontSize: 28, letterSpacing: -0.6 },
  title2: { fontFamily: font.bold, fontSize: 22, letterSpacing: -0.3 },
  title3: { fontFamily: font.bold, fontSize: 17, letterSpacing: -0.1 },
  headline: { fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.1 },
  body: { fontFamily: font.regular, fontSize: 16 },
  bodyStrong: { fontFamily: font.medium, fontSize: 16 },
  subhead: { fontFamily: font.regular, fontSize: 15 },
  footnote: { fontFamily: font.regular, fontSize: 13 },
  /** Small spaced capitals: dates, labels. Pass text already upper-cased or use `label`. */
  caption: { fontFamily: font.medium, fontSize: 11, letterSpacing: 0.8 },
  /** Small label over a figure. */
  eyebrow: { fontFamily: font.semibold, fontSize: 13, letterSpacing: 0.2 },
  /** Section and screen labels: plain sentence case, never shouty capitals. */
  label: { fontFamily: font.semibold, fontSize: 14, letterSpacing: 0 },
};

// The sizes above are the default; the chosen text size scales them in place.
const BASE_TYPE = Object.fromEntries(Object.entries(type).map(([k, v]) => [k, { fontSize: v.fontSize, lineHeight: v.lineHeight }]));
function applyTextScale() {
  const m = TEXT_SCALE[a11y.textSize];
  for (const [k, v] of Object.entries(type)) {
    const b = BASE_TYPE[k]!;
    v.fontSize = Math.round(b.fontSize * m);
    if (b.lineHeight) v.lineHeight = Math.round(b.lineHeight * m);
  }
}
// The default size isn't 1×, so the styles start at it rather than waiting for a change.
applyTextScale();

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 22, xxl: 28 };
export const radius = { control: 14, tile: 14, card: 20, pill: 999 };
