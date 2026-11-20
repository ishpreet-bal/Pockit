import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { formatMoney } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { font, space, type, useColors, useIsDark, fs } from '@/theme/tokens';

type Confidence = 'confirmed' | 'estimated' | 'pending' | 'missing' | 'assumed';
type Screen = 'home' | 'plan' | 'budget' | 'bills' | 'goals' | 'accounts' | 'spending';
interface Evidence { label: string; minor?: number; text?: string; confidence: Confidence; link?: { screen: Screen; id?: string } }
interface Action { kind: string; label: string; params: Record<string, unknown>; preview: { label: string; beforeMinor: number; afterMinor: number }[]; note: string }
interface Insight {
  id: string; kind: string; group?: string; tone: 'act' | 'watch' | 'idea' | 'good' | 'info'; title: string; why: string; recommendation: string;
  steps: string[]; next: { label: string; screen: Screen; id?: string }; evidence: Evidence[]; because: string; action?: Action;
}
interface Data { insights: Insight[]; dismissed: { id: string; title: string }[]; unseen: number }

const ROUTE: Record<Screen, string> = { home: '/', plan: '/plan', budget: '/budget', bills: '/bills', goals: '/goals', accounts: '/accounts', spending: '/transactions' };
/** The most specific place for a link: a goal opens that goal. */
const href = (l: { screen: Screen; id?: string }) => (l.screen === 'goals' && l.id ? `/goal/${l.id}` : ROUTE[l.screen]);
const GROUP: Record<string, string> = { 'this-month': 'This month', cards: 'Cards', savings: 'Saving', subscriptions: 'Subscriptions', accounts: 'Your accounts', 'getting-started': 'Getting started' };
/** Cards under their group, groups in the order of their most pressing card. */
export function grouped<T extends { group?: string }>(items: T[]): [string, T[]][] {
  const out = new Map<string, T[]>();
  for (const i of items) { const g = i.group ?? 'other'; out.set(g, [...(out.get(g) ?? []), i]); }
  return [...out];
}
const TONE: Record<Insight['tone'], string> = { act: 'Needs attention', watch: 'Keep an eye on', idea: 'Idea', good: 'Going well', info: 'Good to know' };
const SURE: Record<Confidence, string> = { confirmed: 'Confirmed', estimated: 'Estimated', pending: 'Pending', missing: 'Missing', assumed: 'Assumed' };
const money = (m: number) => formatMoney(m, { cents: Math.abs(m) < 10_000 });

/**
 * Pock's insight cards, inside Pock: what's happening, why it matters, what to do,
 * and where. Short by default; "Why" opens the records each rests on, each marked
 * confirmed, estimated, pending or missing. An action shows its effect first and
 * runs only when confirmed; nothing moves money. Opening Pock clears the dot.
 */
export function InsightsPanel() {
  const c = useColors();
  const { refresh } = useSummary();
  const [d, setD] = useState<Data | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setD(await api<Data>('/api/mobile/insights')); } catch { /* the chat still works */ }
  }, []);
  useEffect(() => {
    void (async () => {
      await load();
      if (!PREVIEW) { await api('/api/mobile/insights', { body: { action: 'seen' } }).catch(() => null); void refresh(); }
    })();
  }, [load, refresh]);

  const post = async (action: 'dismiss' | 'restore', id: string) => {
    void Haptics.selectionAsync();
    await api('/api/mobile/insights', { body: { action, id } }).catch(() => null);
    await load();
  };

  if (!d || (!d.insights.length && !d.dismissed.length)) return null;
  return (
    <View style={{ gap: space.sm }}>
      <Text style={[type.label, { color: c.textMuted, paddingHorizontal: 4 }]}>For you</Text>
      {grouped(d.insights).map(([g, items]) => (
        <View key={g} style={{ gap: space.sm }}>
          {d.insights.length > 2 ? <Text style={[type.caption, { color: c.textSubtle, paddingHorizontal: 4, marginTop: 4 }]}>{(GROUP[g] ?? '').toUpperCase()}</Text> : null}
          {items.map((i) => <Card key={i.id} insight={i} index={d.insights.indexOf(i)} onDismiss={() => void post('dismiss', i.id)} onDone={async () => { await Promise.all([load(), refresh()]); }} />)}
        </View>
      ))}
      {d.dismissed.length ? (
        <Pressable onPress={() => setShowDismissed(!showDismissed)} accessibilityRole="button" hitSlop={6} style={{ paddingHorizontal: 4, paddingVertical: 4 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>{showDismissed ? 'Hide' : 'Show'} {d.dismissed.length} dismissed</Text>
        </Pressable>
      ) : null}
      {showDismissed ? d.dismissed.map((x) => (
        <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 4 }}>
          <Text style={[type.footnote, { color: c.textMuted, flex: 1 }]}>{x.title}</Text>
          <Pressable onPress={() => void post('restore', x.id)} accessibilityRole="button" hitSlop={8}><Text style={[type.label, { color: c.section.home.accent }]}>Bring back</Text></Pressable>
        </View>
      )) : null}
    </View>
  );
}

function Card({ insight: i, index, onDismiss, onDone }: { insight: Insight; index: number; onDismiss: () => void; onDone: () => Promise<void> }) {
  const c = useColors();
  const a = c.section.home;
  const onAccent = useIsDark() ? c.bg : '#fff';
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const tint = i.tone === 'act' ? c.negative : i.tone === 'good' ? c.positive : a.accent;

  async function confirm() {
    if (!i.action) return;
    setState('busy');
    try {
      await api('/api/pock/act', { body: { kind: i.action.kind, params: i.action.params } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setState('done'); setConfirming(false);
      await onDone();
    } catch { setState('error'); }
  }

  return (
    <Animated.View entering={FadeInUp.delay(index * 40).duration(240)} style={{ padding: 16, borderRadius: 20, backgroundColor: c.surface, gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tint }} />
        <Text style={[type.caption, { color: c.textMuted, flex: 1 }]}>{TONE[i.tone]}</Text>
        <Pressable onPress={onDismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Dismiss: ${i.title}`}>
          <Icon name="xmark" size={12} color={c.textSubtle} />
        </Pressable>
      </View>
      <Text style={[type.bodyStrong, { color: c.text }]}>{i.title}</Text>
      <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>{i.why}</Text>
      <Text style={[type.subhead, { color: c.text, lineHeight: 20 }]}>{i.recommendation}</Text>
      {i.steps.length ? (
        <View style={{ gap: 6 }}>
          {i.steps.map((s, n) => (
            <View key={n} style={{ flexDirection: 'row', gap: 8 }}>
              <Text style={[type.footnote, { color: a.accent, fontFamily: font.bold, width: 14 }]}>{i.kind === 'short-before-payday' ? `${n + 1}` : '·'}</Text>
              <Text style={[type.footnote, { color: c.text, flex: 1, lineHeight: 19 }]}>{s}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {open ? (
        <View style={{ gap: 6, paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
          <Text style={[type.caption, { color: c.textMuted }]}>Why you’re seeing this: {i.because}</Text>
          {i.evidence.map((e, n) => (
            <Pressable key={n} disabled={!e.link} onPress={() => e.link && router.push(href(e.link) as never)} accessibilityRole={e.link ? 'link' : undefined}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={[type.footnote, { color: c.text, flex: 1 }]}>{e.label}</Text>
              <Text style={[type.footnote, { color: c.text, fontVariant: ['tabular-nums'] }]}>{e.minor !== undefined ? money(e.minor) : e.text ?? ''}</Text>
              <View style={{ paddingHorizontal: 6, paddingVertical: 1, borderRadius: 7, borderWidth: 1, borderColor: e.confidence === 'missing' ? c.negative : c.border }}>
                <Text style={[type.caption, { fontSize: fs(10), color: e.confidence === 'missing' ? c.negative : c.textMuted }]}>{SURE[e.confidence]}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {i.action && state !== 'done' ? (
        confirming ? (
          <View style={{ gap: 8, padding: 12, borderRadius: 14, backgroundColor: a.soft }}>
            {i.action.preview.map((p, n) => (
              <View key={n} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={[type.footnote, { color: c.text, flex: 1 }]}>{p.label}</Text>
                <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{money(p.beforeMinor)}</Text>
                <Icon name="chevron.right" size={9} color={c.textMuted} />
                <Text style={[type.footnote, { color: c.text, fontFamily: font.bold, fontVariant: ['tabular-nums'] }]}>{money(p.afterMinor)}</Text>
              </View>
            ))}
            <Text style={[type.caption, { color: c.textMuted }]}>{i.action.note}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => void confirm()} disabled={state === 'busy'} accessibilityRole="button"
                style={({ pressed }) => ({ paddingHorizontal: 16, minHeight: 40, justifyContent: 'center', borderRadius: 20, backgroundColor: a.accent, opacity: pressed || state === 'busy' ? 0.75 : 1 })}>
                <Text style={{ fontFamily: font.bold, color: onAccent }}>{state === 'busy' ? 'One moment…' : 'Confirm'}</Text>
              </Pressable>
              <Pressable onPress={() => setConfirming(false)} accessibilityRole="button" style={{ paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' }}>
                <Text style={[type.label, { color: c.textMuted }]}>Cancel</Text>
              </Pressable>
            </View>
            {state === 'error' ? <Text style={[type.caption, { color: c.negative }]}>That couldn’t be done. Try again from {i.next.label.toLowerCase()}.</Text> : null}
          </View>
        ) : null
      ) : null}
      {state === 'done' ? <Text style={[type.footnote, { color: c.positive, fontFamily: font.semibold }]}>Done. You can change it any time.</Text> : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {i.action && !confirming && state !== 'done' ? (
          <Pressable onPress={() => setConfirming(true)} accessibilityRole="button"
            style={({ pressed }) => ({ paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: a.accent, opacity: pressed ? 0.75 : 1 })}>
            <Text style={{ fontFamily: font.semibold, color: onAccent, fontSize: fs(14) }}>{i.action.label}</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={() => router.push(href(i.next) as never)} accessibilityRole="link"
          style={({ pressed }) => ({ paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: a.soft, opacity: pressed ? 0.75 : 1 })}>
          <Text style={{ fontFamily: font.semibold, color: a.accent, fontSize: fs(14) }}>{i.next.label}</Text>
        </Pressable>
        <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" hitSlop={6} style={{ paddingHorizontal: 6, minHeight: 36, justifyContent: 'center' }}>
          <Text style={[type.label, { color: c.textMuted }]}>{open ? 'Less' : 'Why?'}</Text>
        </Pressable>
      </View>
    </Animated.View>
  );
}
