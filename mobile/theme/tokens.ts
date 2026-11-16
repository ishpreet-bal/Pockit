import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

/**
 * Pockit's design system: "Mint".
 *
 * One number that matters, and Pock to ask about the rest. A soft mint ground,
 * white cards, one friendly green, and a single rounded sans (Plus Jakarta Sans)
 * for everything: big bold numbers, plain sentence-case labels. Dark mode is
 * the same idea on deep green-black.
 *
 * Every section shares the one accent: colour means "this matters", never
 * "which tab you're on".
 */

export type Section = 'home' | 'spending' | 'goals' | 'invest' | 'more';

const ACCENT_DARK = '#45cf8f';
const ACCENT_LIGHT = '#17784f';
const sections = (accent: string, soft: string) => ({
  home: { accent, soft }, spending: { accent, soft }, goals: { accent, soft }, invest: { accent, soft }, more: { accent, soft },
});

const dark = {
  // Deep green-black, with cards a step lighter so they read as soft shapes.
  bg: '#0b1510',
  surface: '#13221a',
  surface2: '#1b2e23',
  border: '#24392d',
  text: '#e8f2ec',
  textMuted: '#9db3a6',
  textSubtle: '#6b8377',
  positive: '#4fd59a',
  negative: '#ff6b78',
  warning: '#e8b04a',
  section: sections(ACCENT_DARK, '#153424'),
};

const light: typeof dark = {
  // A plain, barely-green off-white, with white cards on top.
  bg: '#f4f7f5',
  surface: '#ffffff',
  surface2: '#e8efea',
  border: '#dde7e1',
  text: '#11261c',
  textMuted: '#4d6157',
  textSubtle: '#6f8278',
  positive: '#1d8a5b',
  negative: '#c42e3d',
  warning: '#8f6410',
  section: sections(ACCENT_LIGHT, '#cdebd9'),
};

export type Palette = typeof light;

/** Light, dark, or follow the phone. Set from Settings; 'system' unless the person chose otherwise. */
export type Appearance = 'system' | 'light' | 'dark';
// Pockit opens in mint (light); dark and "match phone" are a choice in Settings.
let appearance: Appearance = 'light';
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

/* ---------- Accent colour (Settings): Pockit green unless the person picks another. ---------- */
// A hue from 0 to 360, or null for Pockit's own green. The light theme gets a deeper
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

export function useColors(): Palette {
  const isDark = useIsDark();
  const hue = useAccentHue();
  const base = isDark ? dark : light;
  return hue === null ? base : withHue(base, isDark, hue);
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

export const type = {
  hero: { fontFamily: font.serifBold, fontSize: 44, letterSpacing: -1.8, lineHeight: 52, fontVariant: ['tabular-nums' as const] },
  largeTitle: { fontFamily: font.serifBold, fontSize: 32, letterSpacing: -0.8 },
  title2: { fontFamily: font.serifBold, fontSize: 26, letterSpacing: -0.5 },
  title3: { fontFamily: font.bold, fontSize: 19, letterSpacing: -0.2 },
  headline: { fontFamily: font.semibold, fontSize: 16, letterSpacing: -0.1 },
  body: { fontFamily: font.regular, fontSize: 16 },
  bodyStrong: { fontFamily: font.medium, fontSize: 16 },
  subhead: { fontFamily: font.regular, fontSize: 15 },
  footnote: { fontFamily: font.regular, fontSize: 13 },
  /** Small spaced capitals: dates, labels. Pass text already upper-cased or use `label`. */
  caption: { fontFamily: font.medium, fontSize: 11, letterSpacing: 0.8 },
  /** Section and screen labels: plain sentence case, never shouty capitals. */
  label: { fontFamily: font.semibold, fontSize: 14, letterSpacing: 0 },
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 22, xxl: 28 };
export const radius = { control: 16, tile: 14, card: 22, pill: 999 };
