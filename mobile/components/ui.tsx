import { useSummary } from '@/lib/summary';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { Press } from './Press';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { radius, space, type, useColors, useIsDark, type Section, fs } from '@/theme/tokens';
import { soft } from '@/theme/palette';
import { Icon } from './Icon';
import { PockMark } from './Pock';
import { useSession } from '@/lib/session';

const SectionContext = createContext<Section>('home');

/** Lets something inside a page (the tour) scroll that page to bring itself into view. */
export interface ScreenScroll { scrollBy: (dy: number) => void }
const ScrollContext = createContext<ScreenScroll | null>(null);
export const useScreenScroll = () => useContext(ScrollContext);

/** The current section's accent pair, for anything inside a <Screen>. */
export function useAccent() {
  const c = useColors();
  return c.section[useContext(SectionContext)];
}

/**
 * A page. A big friendly title across the top with an optional line under it,
 * content below, clear of the notch and the tab bar.
 */
/** Desktop and tablet: wide enough for a sidebar and two columns. */
export const WIDE = 1024;
export function useWide() { return useWindowDimensions().width >= WIDE; }
/** Content never stretches edge to edge on a big screen: one readable column, centred. */
const MAX_CONTENT = 1080;

export function Screen({
  section, eyebrow, title, right, children, onRefresh, refreshing = false, back, small = false, floating,
}: { floating?: ReactNode; section: Section; eyebrow?: string; title: string; right?: ReactNode; children: ReactNode; onRefresh?: () => void; refreshing?: boolean; back?: boolean;
  /** A quiet title ("Hi Ish") when the page's big number is the real headline. */
  small?: boolean }) {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const ref = useRef<ScrollView>(null);
  const offset = useRef(0);
  const scroll = useMemo<ScreenScroll>(() => ({
    scrollBy: (dy) => ref.current?.scrollTo({ y: Math.max(0, offset.current + dy), animated: true }),
  }), []);
  const [scrolled, setScrolled] = useState(false);
  const { width } = useWindowDimensions();
  // On a wide window the column is centred, with the same edges for header and content.
  // Tab screens sit beside the sidebar; detail screens (with Back) are a narrower reading column.
  const gutter = Math.max(space.xl, (width - (width >= WIDE && !back ? 232 : 0) - (back ? 760 : MAX_CONTENT)) / 2);
  return (
    <SectionContext.Provider value={section}>
     <ScrollContext.Provider value={scroll}>
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        {/* The header stays put while the page scrolls under it: back and actions are always one tap away. */}
        <View style={[s.titleRow, { paddingTop: insets.top + space.md, paddingHorizontal: gutter, paddingBottom: space.md, marginBottom: 0, backgroundColor: c.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: scrolled ? c.border : 'transparent', zIndex: 2 }]}>
          {back ? (
            <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back"
              style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginRight: space.md, backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
              <Icon name="chevron.left" size={16} color={c.text} />
            </Pressable>
          ) : null}
          <View style={{ flex: 1 }}>
            <Text style={[small ? type.headline : type.title2, { color: c.text }, small && { fontSize: fs(17) }]} accessibilityRole="header" numberOfLines={1}>{title}</Text>
            {eyebrow ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]} numberOfLines={1}>{eyebrow}</Text> : null}
          </View>
          {right}
        </View>
        <ScrollView
          ref={ref}
          onScroll={(e) => { offset.current = e.nativeEvent.contentOffset.y; const past = offset.current > 4; if (past !== scrolled) setScrolled(past); }}
          scrollEventThrottle={32}
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingTop: space.sm, paddingBottom: width >= WIDE ? 48 : 120, paddingHorizontal: gutter }}
          contentInsetAdjustmentBehavior="never"
          refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.section[section].accent} /> : undefined}
        >
          {/* Every page eases in, so moving around feels like one continuous app. */}
          <Animated.View entering={FadeInDown.duration(320)}>{children}</Animated.View>
        </ScrollView>
        {floating}
      </View>
     </ScrollContext.Provider>
    </SectionContext.Provider>
  );
}

/** A progress bar that grows into place. */
export function Bar({ value, color, height = 6, track }: { value: number; color: string; height?: number; track?: string }) {
  const c = useColors();
  const w = useSharedValue(0);
  useEffect(() => { w.value = withTiming(Math.max(0, Math.min(1, value)), { duration: 650, easing: Easing.out(Easing.cubic) }); }, [value]);
  const style = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: track ?? c.surface2, overflow: 'hidden' }}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: color }, style]} />
    </View>
  );
}

export function Card({ children, style, onPress }: { children: ReactNode; style?: ViewStyle; onPress?: () => void }) {
  const c = useColors();
  const base = [s.card, { backgroundColor: c.surface }, style];
  // Cards arrive with a short fade, so data landing after a load eases in rather than popping.
  if (!onPress) return <Animated.View entering={FadeIn.duration(260)} style={base}>{children}</Animated.View>;
  return (
    <Animated.View entering={FadeIn.duration(260)}>
      <Press onPress={() => { void Haptics.selectionAsync(); onPress(); }} style={base}>
        {children}
      </Press>
    </Animated.View>
  );
}

export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  const c = useColors();
  const a = useAccent();
  return (
    <View style={s.sectionHeader}>
      <Text style={[type.label, { color: c.textMuted }]}>{title}</Text>
      {action ? (
        <Pressable onPress={onAction} hitSlop={10} accessibilityRole="button">
          <Text style={[type.label, { color: a.accent }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** One line in a list: title and detail on the left, the figure on the right. No icons. */
export function Row({
  icon, emoji, title, detail, value, valueColor, last, onPress, color,
}: {
  icon: string; emoji?: string | null; title: string; detail?: string; value?: string; valueColor?: string; last?: boolean; onPress?: () => void;
  /** A category colour: shows a small round badge with the first letter. */
  color?: string;
}) {
  const c = useColors();
  const dark = useIsDark();
  void icon; void emoji;
  return (
    <Press
      disabled={!onPress}
      depth={onPress ? 0.985 : 1} dim={onPress ? 0.7 : 1}
      onPress={onPress ? () => { void Haptics.selectionAsync(); onPress(); } : undefined}
      style={[s.row, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}
    >
      {color ? (
        <View style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: soft(color, dark), alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[type.headline, { color, fontSize: fs(14) }]}>{title.trim().charAt(0).toUpperCase()}</Text>
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{title}</Text>
        {detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 1 }]}>{detail}</Text> : null}
      </View>
      {value ? <Text style={[type.bodyStrong, { color: valueColor ?? c.text, fontVariant: ['tabular-nums'] }]}>{value}</Text> : null}
    </Press>
  );
}

export function ProgressBar({ value, height = 6, color }: { value: number; height?: number; color?: string }) {
  const c = useColors();
  const a = useAccent();
  return (
    <View style={{ height: Math.min(height, 6), borderRadius: 6, backgroundColor: c.surface2, overflow: 'hidden' }}>
      <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', borderRadius: 6, backgroundColor: value > 1 ? c.negative : color ?? a.accent }} />
    </View>
  );
}

/** Small pill switcher (1W / 1M / 3M …, This month / Last month). */
export function Segmented<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable
            key={o}
            onPress={() => { void Haptics.selectionAsync(); onChange(o); }}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            style={{ paddingVertical: 6, marginRight: 14, borderBottomWidth: 1.5, borderBottomColor: on ? c.section.home.accent : 'transparent' }}
          >
            <Text style={[type.label, { color: on ? c.text : c.textMuted }]}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function useSegment<T extends string>(initial: T) {
  return useState<T>(initial);
}

/** Minor units in, a formatted amount out. Never a float on the way through. */
export function formatMoney(minor: number, opts: { signed?: boolean; cents?: boolean; currency?: string } = {}): string {
  if (opts.currency) {
    const currency = opts.currency.toUpperCase();
    const exponent = new Intl.NumberFormat('en-CA', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    return new Intl.NumberFormat('en-CA', { style: 'currency', currency, currencyDisplay: 'code', maximumFractionDigits: opts.cents === false ? 0 : exponent, minimumFractionDigits: opts.cents === false ? 0 : exponent, signDisplay: opts.signed ? 'exceptZero' : 'auto' }).format(minor / 10 ** exponent);
  }
  const negative = minor < 0;
  // Whole-dollar display rounds to the nearest dollar ($11.99 reads as $12, not $11).
  const abs = opts.cents === false ? Math.round(Math.abs(minor) / 100) * 100 : Math.abs(Math.round(minor));
  const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const cents = (abs % 100).toString().padStart(2, '0');
  const body = opts.cents === false ? `$${dollars}` : `$${dollars}.${cents}`;
  if (negative) return `−${body}`;
  return opts.signed ? `+${body}` : body;
}

/**
 * Says plainly that the figures are placeholders until the screens are wired to
 * the server; a made-up balance must never be mistaken for someone's money.
 */
export function PreviewBadge() {
  const c = useColors();
  const { demo, exitDemo } = useSession();
  if (demo) {
    return (
      <View style={[s.previewBadge, { flexDirection: 'row', alignItems: 'center', gap: 14 }]}>
        <Text style={[type.label, { color: c.section.home.accent }]}>Demo · sample data</Text>
        <Pressable onPress={() => { exitDemo(); router.replace('/welcome'); }} hitSlop={8} accessibilityRole="button">
          <Text style={[type.label, { color: c.text, textDecorationLine: 'underline' }]}>Exit demo</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={[s.previewBadge, { backgroundColor: c.surface2 }]}>
      <Text style={[type.caption, { color: c.textMuted }]}>Design preview · sample figures</Text>
    </View>
  );
}

const s = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 30, marginBottom: space.xl },
  // Soft rounded cards: friendly, and they hold a group together without lines.
  card: { borderRadius: radius.card, paddingHorizontal: space.lg, overflow: 'hidden' },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 36, marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 14 },
  iconTile: { width: 36, height: 36, borderRadius: radius.tile, alignItems: 'center', justifyContent: 'center' },
  previewBadge: { alignSelf: 'flex-start', paddingVertical: 4, marginBottom: space.md },
});

/** "Today", "Tomorrow", "Yesterday", or "Oct 3" — dates the way people say them. */
export function friendlyDate(iso: string, today: string): string {
  const d = new Date(`${iso}T12:00:00Z`), t = new Date(`${today}T12:00:00Z`);
  const days = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return 'Yesterday';
  return d.toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/** A calm card for "nothing here yet", with one thing to do about it. */
export function EmptyCard({ title, body }: { title: string; body: string }) {
  const c = useColors();
  return (
    <View style={[s.card, { backgroundColor: c.surface, paddingVertical: space.xl }]}>
      <Text style={[type.headline, { color: c.text }]}>{title}</Text>
      <Text style={[type.footnote, { color: c.textMuted, marginTop: 6, lineHeight: 20 }]}>{body}</Text>
    </View>
  );
}

/** Shown above the content when a refresh failed but older numbers are still on screen. */
export function StaleNote({ message }: { message: string | null }) {
  const c = useColors();
  if (!message) return null;
  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 12, padding: 10, marginBottom: space.md }}>
      <Text style={[type.footnote, { color: c.textMuted }]}>{message}</Text>
    </View>
  );
}

/** First load: a spinner, or the error with how to retry. */
/**
 * While a page loads: soft shapes where the content will be, breathing gently,
 * instead of a spinner and then everything popping in at once.
 */
export function Loading({ error }: { error: string | null }) {
  const c = useColors();
  const pulse = useSharedValue(0.55);
  useEffect(() => { pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true); }, [pulse]);
  const breathe = useAnimatedStyle(() => ({ opacity: pulse.value }));
  if (error) {
    return (
      <View style={{ paddingVertical: 80, alignItems: 'center' }}>
        <Text style={[type.subhead, { color: c.textMuted, textAlign: 'center' }]}>{error}{'\n'}Pull down to try again.</Text>
      </View>
    );
  }
  const block = (h: number, w: number | `${number}%` = '100%', r = 14) => ({ height: h, width: w, borderRadius: r, backgroundColor: c.surface2 });
  return (
    <Animated.View style={[{ gap: space.md, paddingTop: space.sm }, breathe]} accessibilityLabel="Loading" accessibilityRole="progressbar">
      <View style={block(44, '55%', 12)} />
      <View style={block(14, '70%', 7)} />
      <View style={{ flexDirection: 'row', gap: space.md, marginTop: space.md }}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={[block(52, 52, 18), { flex: 0 }]} />)}
      </View>
      <View style={[block(150), { marginTop: space.md }]} />
      <View style={block(96)} />
    </Animated.View>
  );
}


/**
 * A row of round shortcuts under a page's headline — the doors from one page
 * into the tools that belong with it (Instagram-style: explore from where you are).
 */
export function Shortcuts({ items }: { items: { icon: string; label: string; onPress: () => void; color?: string }[] }) {
  const c = useColors();
  const a = useAccent();
  const dark = useIsDark();
  // Round coloured tiles with a word under each: easy to spot, one tap to the tool.
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xl }}>
      {items.map((it) => (
        <Press key={it.label} accessibilityRole="button" accessibilityLabel={it.label} depth={0.92}
          onPress={() => { void Haptics.selectionAsync(); it.onPress(); }}
          style={{ alignItems: 'center', gap: 7, width: `${100 / items.length}%` }}>
          <View style={{ width: 56, height: 56, borderRadius: 20, backgroundColor: it.color ? soft(it.color, dark) : c.surface, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={it.icon} size={23} color={it.color ?? a.accent} />
          </View>
          <Text style={[type.footnote, { fontSize: fs(13), color: c.text }]} numberOfLines={1}>{it.label}</Text>
        </Press>
      ))}
    </View>
  );
}

/** "+ Add" floating above the tab bar, bottom right: where a thumb already is. */
export function AddFab({ label = 'Add' }: { label?: string }) {
  const c = useColors();
  const a = useAccent();
  const onAccent = useIsDark() ? c.bg : '#fff';
  return (
    <Press accessibilityRole="button" accessibilityLabel="Add a purchase" depth={0.94}
      onPress={() => { void Haptics.selectionAsync(); router.push('/add'); }}
      style={{ position: 'absolute', right: space.xl, bottom: 104, flexDirection: 'row', alignItems: 'center', gap: 8, height: 54, paddingHorizontal: 20, borderRadius: 27, backgroundColor: a.accent, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6 }}>
      <Icon name="plus" size={20} color={onAccent} />
      <Text style={[type.headline, { color: onAccent }]}>{label}</Text>
    </Press>
  );
}

/** A pill segmented control: the chosen option sits in a white (or lighter) pill. */
export function SegmentedPill<T extends string>({ options, value, onChange }: { options: readonly T[]; value: T; onChange: (v: T) => void }) {
  const c = useColors();
  const dark = useIsDark();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', backgroundColor: c.surface2, borderRadius: 14, padding: 3 }}>
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable key={o} onPress={() => { void Haptics.selectionAsync(); onChange(o); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={{ flex: 1, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? (dark ? c.border : c.surface) : 'transparent', shadowColor: '#000', shadowOpacity: on && !dark ? 0.06 : 0, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } }}>
            <Text style={[type.label, { color: on ? c.text : c.textMuted }]}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** The header's right side on every main screen: Ask Pock, then your profile. */
export function HeaderActions() {
  const c = useColors();
  const a = c.section.home;
  const { me } = useSession();
  const initial = me?.name?.trim()[0]?.toUpperCase();
  // A small dot when Pock has something new to show (an insight card), never a count or a pop-up.
  const fresh = useSummary().data?.guidance?.unseen ?? 0;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Pressable onPress={() => router.push('/pock')} accessibilityRole="button" accessibilityLabel={fresh ? `Ask Pock, ${fresh} new insight${fresh === 1 ? '' : 's'}` : 'Ask Pock'} hitSlop={6}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.6 : 1 })}>
        <PockMark size={20} color={a.accent} />
        {fresh ? <View testID="pock-dot" style={{ position: 'absolute', top: 6, right: 6, width: 9, height: 9, borderRadius: 5, backgroundColor: a.accent, borderWidth: 1.5, borderColor: c.surface }} /> : null}
      </Pressable>
      <Pressable onPress={() => router.push('/me')} accessibilityRole="button" accessibilityLabel="Profile and settings" hitSlop={6}
        style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft, opacity: pressed ? 0.6 : 1 })}>
        {initial ? <Text style={[type.headline, { color: a.accent }]}>{initial}</Text> : <Icon name="person.crop.circle" size={20} color={a.accent} />}
      </Pressable>
    </View>
  );
}
