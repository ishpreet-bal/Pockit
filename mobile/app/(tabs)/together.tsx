import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { router, useFocusEffect } from 'expo-router';
import { Card, formatMoney, HeaderActions, Loading, Screen, SectionHeader } from '@/components/ui';
import { Press } from '@/components/Press';
import { GuestBanner } from '@/components/GuestBanner';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { listSpaces, switchSpace, type Space } from '@/lib/spaces';
import { useSummary } from '@/lib/summary';
import { TourTarget } from '@/lib/tour';
import { soft, useToolTint } from '@/theme/palette';
import { font, radius, space, type, useColors, useIsDark } from '@/theme/tokens';

interface Person { key: string; name: string; netMinor: number; owesYouMinor: number; youOweMinor: number; items: unknown[] }
interface Friends { people: Person[]; owesYouMinor: number; youOweMinor: number }

const PREVIEW_FRIENDS: Friends = {
  people: [
    { key: 'sam', name: 'Sam', netMinor: 3200, owesYouMinor: 3200, youOweMinor: 0, items: [1] },
    { key: 'priya', name: 'Priya', netMinor: -1300, owesYouMinor: 3200, youOweMinor: 4500, items: [1, 2] },
  ],
  owesYouMinor: 6400, youOweMinor: 4500,
};
const PREVIEW_SPACES: Space[] = [
  { id: 'p1', name: 'Personal', kind: 'personal', role: 'owner', members: [{ name: 'You', you: true }] },
  { id: 'h1', name: 'Apartment', kind: 'household', role: 'owner', members: [{ name: 'You', you: true }, { name: 'Sam', you: false }] },
];

/**
 * Together: the money you share with people, in one place. Friends you split with
 * (both ways), and shared spaces you budget in with a partner or roommates.
 */
export default function Together() {
  const c = useColors();
  const a = c.section.spending;
  const tool = useToolTint();
  const dark = useIsDark();
  const { refresh: refreshSummary } = useSummary();
  const [friends, setFriends] = useState<Friends | null>(PREVIEW ? PREVIEW_FRIENDS : null);
  const [spaces, setSpaces] = useState<Space[] | null>(PREVIEW ? PREVIEW_SPACES : null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    setRefreshing(true);
    try {
      const [f, s] = await Promise.all([api<Friends>('/api/mobile/friends'), listSpaces().catch(() => ({ spaces: [] as Space[] }))]);
      setFriends(f); setSpaces(s.spaces); setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load this.'); }
    finally { setRefreshing(false); }
  }, []);
  // Fresh every time the tab opens: a split made on another screen shows up here.
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const shared = (spaces ?? []).filter((s) => s.kind === 'household');
  // Shared goals and budgets live in a shared space: switch into it, then open the screen.
  const inShared = async (path: '/new-goal' | '/budget') => {
    const sp = shared[0];
    if (!sp) { router.push('/spaces'); return; }
    if (!PREVIEW) { await switchSpace(sp.id); await refreshSummary(); }
    router.push(path);
  };
  const net = friends ? friends.owesYouMinor - friends.youOweMinor : 0;

  return (
    <Screen section="spending" title="Together" onRefresh={load} refreshing={refreshing} right={<HeaderActions />}>
      <GuestBanner />
      {!friends ? <Loading error={error} /> : (
        <View style={{ gap: space.lg }}>
          <TourTarget id="together">
            <Press onPress={() => router.push('/friends')} accessibilityRole="button" accessibilityLabel="Who owes who" depth={0.985}
              style={{ backgroundColor: c.surface, borderRadius: 22, padding: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
              <Text style={[type.eyebrow, { color: c.textMuted }]}>{net > 0 ? 'Coming back to you' : net < 0 ? 'You owe' : 'Balance with friends'}</Text>
              <Text style={{ fontFamily: font.serifBold, fontSize: 34, color: net < 0 ? c.negative : c.text, fontVariant: ['tabular-nums'] }}>{formatMoney(Math.abs(net), { cents: false })}</Text>
              <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.md }}>
                <Pill label="Owed to you" value={friends.owesYouMinor} color={c.positive} />
                <Pill label="You owe" value={friends.youOweMinor} color={friends.youOweMinor ? c.negative : c.textMuted} />
              </View>
            </Press>
          </TourTarget>

          <View style={{ gap: 10 }}>
            {pairs([
              { icon: 'list.bullet', label: 'Split a purchase', color: tool('purchases'), go: () => router.navigate({ pathname: '/', params: { view: 'activity' } }) },
              { icon: 'arrow.uturn.left', label: 'I owe someone', color: tool('add'), go: () => router.push({ pathname: '/friends', params: { add: '1' } }) },
              { icon: 'target', label: 'Shared goal', color: tool('budget'), go: () => void inShared('/new-goal') },
              { icon: 'chart.bar', label: 'Shared budget', color: tool('bills'), go: () => void inShared('/budget') },
              { icon: 'person.2', label: 'Invite someone', color: tool('friends'), go: () => router.push('/spaces') },
              { icon: 'checkmark', label: 'Paid back', color: tool('trip'), go: () => router.push('/owed') },
            ]).map((row, r) => (
              <View key={r} style={{ flexDirection: 'row', gap: 10 }}>
                {row.map((x) => (
                  <Press key={x.label} onPress={x.go} accessibilityRole="button" depth={0.97}
                    style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 60, borderRadius: 18, backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
                    <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: soft(x.color, dark) }}>
                      <Icon name={x.icon} size={17} color={x.color} />
                    </View>
                    <Text style={[type.label, { color: c.text, flex: 1 }]} numberOfLines={2}>{x.label}</Text>
                  </Press>
                ))}
              </View>
            ))}
          </View>

          <View style={{ gap: 6 }}>
            <SectionHeader title="Shared spaces" action="Manage" onAction={() => router.push('/spaces')} />
            {shared.length ? (
              <Card>
                {shared.map((sp, i) => (
                  <Press key={sp.id} onPress={() => router.push('/spaces')} accessibilityRole="button" depth={0.985}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: i === shared.length - 1 ? 0 : StyleSheet.hairlineWidth, borderBottomColor: c.border }}>
                    <Faces names={sp.members.map((m) => (m.you ? 'You' : m.name))} />
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{sp.name}</Text>
                      <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>Shared budget, bills and goals · {sp.members.length} {sp.members.length === 1 ? 'person' : 'people'}</Text>
                    </View>
                    <Icon name="chevron.right" size={12} color={c.textSubtle} />
                  </Press>
                ))}
              </Card>
            ) : (
              <Press onPress={() => router.push('/spaces')} accessibilityRole="button" depth={0.985}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, backgroundColor: a.soft }}>
                <Icon name="house" size={20} color={a.accent} />
                <View style={{ flex: 1 }}>
                  <Text style={[type.headline, { color: c.text }]}>Start a shared space</Text>
                  <Text style={[type.footnote, { color: c.textMuted }]}>Budgets, bills and goals with a partner or roommates</Text>
                </View>
                <Icon name="chevron.right" size={12} color={c.textMuted} />
              </Press>
            )}
          </View>

          <View style={{ gap: 6 }}>
            <SectionHeader title="People" action={friends.people.length ? 'See all' : undefined} onAction={() => router.push('/friends')} />
            {friends.people.length ? (
              <Card>
                {friends.people.slice(0, 5).map((p, i, list) => <PersonRow key={p.key} p={p} last={i === list.length - 1} />)}
              </Card>
            ) : (
              <Card style={{ paddingVertical: 18 }}>
                <Text style={[type.footnote, { color: c.textMuted }]}>No one yet. Open a purchase and tap Split.</Text>
              </Card>
            )}
          </View>
        </View>
      )}
    </Screen>
  );
}

function Pill({ label, value, color }: { label: string; value: number; color: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: c.surface }}>
      <Text style={[type.footnote, { color: c.textMuted }]}>{label}</Text>
      <Text style={[type.footnote, { color, fontWeight: '700', fontVariant: ['tabular-nums'] }]}>{formatMoney(value, { cents: false })}</Text>
    </View>
  );
}

function PersonRow({ p, last }: { p: Person; last: boolean }) {
  const c = useColors();
  const a = c.section.spending;
  const owesYou = p.netMinor >= 0;
  return (
    <Press onPress={() => router.push('/friends')} accessibilityRole="button" depth={0.985}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: last ? 0 : 0.5, borderBottomColor: c.border }}>
      <Faces names={[p.name]} />
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{p.name}</Text>
        <Text style={[type.footnote, { color: c.textMuted }]}>{p.netMinor === 0 ? 'even' : owesYou ? 'owes you' : 'you owe'}</Text>
      </View>
      <Text style={[type.bodyStrong, { color: p.netMinor === 0 ? c.textMuted : owesYou ? a.accent : c.negative, fontVariant: ['tabular-nums'] }]}>
        {p.netMinor === 0 ? '—' : formatMoney(Math.abs(p.netMinor))}
      </Text>
    </Press>
  );
}

/** Round initials, overlapping a little when there's more than one person. */
function Faces({ names }: { names: string[] }) {
  const c = useColors();
  const a = c.section.spending;
  const shown = names.slice(0, 3);
  return (
    <View style={{ flexDirection: 'row', width: 36 + (shown.length - 1) * 14 }}>
      {shown.map((n, i) => (
        <View key={`${n}-${i}`} style={{ width: 36, height: 36, borderRadius: 18, marginLeft: i ? -22 : 0, backgroundColor: a.soft, borderWidth: 2, borderColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[type.footnote, { color: a.accent, fontWeight: '700' }]}>{n.slice(0, 1).toUpperCase()}</Text>
        </View>
      ))}
    </View>
  );
}

/** Two to a row, so the buttons stay side by side on any width. */
function pairs<T>(xs: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += 2) out.push(xs.slice(i, i + 2));
  return out;
}
