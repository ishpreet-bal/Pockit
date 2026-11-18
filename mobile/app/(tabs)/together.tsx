import { useCallback, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from '@/components/Icon';
import { router, useFocusEffect } from 'expo-router';
import { Card, EmptyCard, formatMoney, HeaderActions, Loading, Screen, SectionHeader } from '@/components/ui';
import { Press } from '@/components/Press';
import { GuestBanner } from '@/components/GuestBanner';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { createSpace, inviteToSpace, joinSpace, listSpaces, switchSpace, type Space } from '@/lib/spaces';
import { useSummary } from '@/lib/summary';
import { TourTarget } from '@/lib/tour';
import { soft, useToolTint } from '@/theme/palette';
import { font, space, type, useColors, useIsDark, fs } from '@/theme/tokens';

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
  const openIn = async (sp: Space, path: '/new-goal' | '/budget' | '/') => {
    if (!PREVIEW) { await switchSpace(sp.id); await refreshSummary(); }
    router.push(path);
  };
  const net = friends ? friends.owesYouMinor - friends.youOweMinor : 0;

  return (
    <Screen section="spending" title="Together" onRefresh={load} refreshing={refreshing} right={<HeaderActions />}>
      <GuestBanner />
      {!friends ? <Loading error={error} /> : (
        <View style={{ gap: space.xl }}>
          {/* Who owes who, at a glance */}
          <TourTarget id="together">
            <Press onPress={() => router.push('/friends')} accessibilityRole="button" accessibilityLabel={`Balance with friends: ${net >= 0 ? 'coming back to you' : 'you owe'} ${formatMoney(Math.abs(net))}`} depth={0.985}
              style={{ backgroundColor: c.surface, borderRadius: 22, padding: 18, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
              <Text style={[type.eyebrow, { color: c.textMuted }]}>{net > 0 ? 'Coming back to you' : net < 0 ? 'You owe overall' : 'All square'}</Text>
              <Text style={{ fontFamily: font.serifBold, fontSize: fs(32), color: net < 0 ? c.negative : c.text, fontVariant: ['tabular-nums'] }}>{formatMoney(Math.abs(net), { cents: false })}</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                <Stat label="Owed to you" value={friends.owesYouMinor} color={c.positive} />
                <Stat label="You owe" value={friends.youOweMinor} color={friends.youOweMinor ? c.negative : c.textMuted} />
              </View>
            </Press>
          </TourTarget>

          {/* Splitting with friends */}
          <View style={{ gap: 8 }}>
            <SectionHeader title="Split with friends" />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[
                { icon: 'list.bullet', label: 'Split a purchase', color: tool('purchases'), go: () => router.push('/split') },
                { icon: 'arrow.uturn.left', label: 'I owe someone', color: tool('add'), go: () => router.push({ pathname: '/friends', params: { add: '1' } }) },
                { icon: 'checkmark', label: 'Settle up', color: tool('trip'), go: () => router.push('/owed') },
              ].map((x) => (
                <Press key={x.label} onPress={x.go} accessibilityRole="button" accessibilityLabel={x.label} depth={0.97}
                  style={{ flex: 1, alignItems: 'flex-start', gap: 10, padding: 12, minHeight: 96, borderRadius: 18, backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
                  <View style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: soft(x.color, dark) }}>
                    <Icon name={x.icon} size={18} color={x.color} />
                  </View>
                  <Text style={[type.label, { color: c.text }]} numberOfLines={2}>{x.label}</Text>
                </Press>
              ))}
            </View>
          </View>

          {/* Shared money: a space with a partner or roommates */}
          <View style={{ gap: 8 }}>
            <SectionHeader title="Shared money" action={shared.length ? 'Manage' : undefined} onAction={() => router.push('/spaces')} />
            {shared.length ? shared.map((sp) => <SpaceCard key={sp.id} sp={sp} onOpen={(path) => void openIn(sp, path)} />)
              : <StartSpace onDone={() => void load()} />}
          </View>

          {/* People */}
          <View style={{ gap: 8 }}>
            <SectionHeader title="People" action={friends.people.length ? 'See all' : undefined} onAction={() => router.push('/friends')} />
            {friends.people.length ? (
              <Card>
                {friends.people.slice(0, 5).map((p, i, list) => <PersonRow key={p.key} p={p} last={i === list.length - 1} />)}
              </Card>
            ) : <EmptyCard title="No one yet" body="Split a purchase and the people you split with show up here." />}
          </View>
        </View>
      )}
    </Screen>
  );
}

function Stat({ label, value, color }: { label: string; value: number; color: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: c.bg }}>
      <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{label}</Text>
      <Text style={[type.headline, { color, fontVariant: ['tabular-nums'] }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(value, { cents: false })}</Text>
    </View>
  );
}

/** One shared space: who's in it, and its budget, goals and invite in one tap each. */
function SpaceCard({ sp, onOpen }: { sp: Space; onOpen: (path: '/new-goal' | '/budget' | '/') => void }) {
  const c = useColors();
  const a = c.section.spending;
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invite = async () => {
    setBusy(true); setError(null);
    try { setCode(PREVIEW ? 'GB9VNEJH' : (await inviteToSpace(sp.id)).code); }
    catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t make an invite code.'); }
    finally { setBusy(false); }
  };
  const btn = (label: string, go: () => void) => (
    <Pressable onPress={go} accessibilityRole="button" disabled={busy}
      style={({ pressed }) => ({ flex: 1, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft, opacity: pressed ? 0.7 : 1 })}>
      <Text style={[type.label, { color: a.accent }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
  return (
    <Card style={{ paddingVertical: 16, gap: 12 }}>
      <Pressable onPress={() => onOpen('/')} accessibilityRole="button" accessibilityHint="Opens this shared space" style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Faces names={sp.members.map((m) => (m.you ? 'You' : m.name))} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{sp.name}</Text>
          <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{sp.members.map((m) => (m.you ? 'You' : m.name)).join(', ')}</Text>
        </View>
        <Icon name="chevron.right" size={12} color={c.textSubtle} />
      </Pressable>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {btn('Budget', () => onOpen('/budget'))}
        {btn('New goal', () => onOpen('/new-goal'))}
        {btn('Invite', () => void invite())}
      </View>
      {code ? (
        <View style={{ alignItems: 'center', paddingVertical: 10, borderRadius: 14, backgroundColor: c.bg }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Invite code · works once, for 7 days</Text>
          <Text selectable style={{ fontFamily: font.bold, fontSize: fs(26), letterSpacing: 5, color: c.text, marginTop: 2 }}>{code}</Text>
          <Pressable onPress={() => void Share.share({ message: `Join "${sp.name}" on Pockit: open Together, tap Join with a code, and enter ${code}` })} hitSlop={8} accessibilityRole="button">
            <Text style={[type.label, { color: a.accent, marginTop: 6 }]}>Share code</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? <Text style={[type.footnote, { color: c.negative }]}>{error}</Text> : null}
    </Card>
  );
}

/** No shared space yet: start one, or join someone else's with their code. */
function StartSpace({ onDone }: { onDone: () => void }) {
  const c = useColors();
  const a = c.section.spending;
  const { refresh } = useSummary();
  const [mode, setMode] = useState<'start' | 'join'>('start');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = mode === 'start' ? text.trim().length > 0 : text.trim().length >= 6;
  const go = async () => {
    if (!ok || busy) return;
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        const { id } = mode === 'start' ? await createSpace(text.trim()) : await joinSpace(text.trim().toUpperCase());
        await switchSpace(id); await refresh();
      }
      setText(''); onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <Card style={{ paddingVertical: 16, gap: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft }}><Icon name="house" size={20} color={a.accent} /></View>
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.text }]}>{mode === 'start' ? 'Share a budget' : 'Join a shared budget'}</Text>
          <Text style={[type.footnote, { color: c.textMuted }]}>Bills, budget and goals with a partner or roommates</Text>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TextInput value={text} onChangeText={(t) => setText(mode === 'join' ? t.toUpperCase() : t)} onSubmitEditing={() => void go()}
          placeholder={mode === 'start' ? 'Name it, e.g. Apartment' : '8-letter code'} placeholderTextColor={c.textSubtle}
          autoCapitalize={mode === 'join' ? 'characters' : 'words'} maxLength={mode === 'join' ? 12 : 40}
          accessibilityLabel={mode === 'start' ? 'Shared space name' : 'Invite code'}
          style={{ flex: 1, minWidth: 0, height: 44, borderRadius: 12, paddingHorizontal: 12, backgroundColor: c.bg, color: c.text, fontFamily: font.regular, fontSize: fs(16) }} />
        <Pressable onPress={() => void go()} disabled={!ok || busy} accessibilityRole="button"
          style={{ height: 44, flexShrink: 0, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: ok ? a.accent : c.surface2 }}>
          <Text style={[type.label, { color: ok ? '#fff' : c.textSubtle }]}>{busy ? '…' : mode === 'start' ? 'Create' : 'Join'}</Text>
        </Pressable>
      </View>
      <Pressable onPress={() => { setMode(mode === 'start' ? 'join' : 'start'); setText(''); setError(null); }} accessibilityRole="button" hitSlop={6}>
        <Text style={[type.label, { color: a.accent }]}>{mode === 'start' ? 'Have a code? Join instead' : 'Start your own instead'}</Text>
      </Pressable>
      {error ? <Text style={[type.footnote, { color: c.negative }]}>{error}</Text> : null}
    </Card>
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
