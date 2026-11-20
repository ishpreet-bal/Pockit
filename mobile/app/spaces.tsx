import { useCallback, useEffect, useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { FormError } from '@/components/form';
import { Card, Loading, Screen, SectionHeader } from '@/components/ui';
import { getActiveSpace } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { createSpace, joinSpace, leaveSpace, listSpaces, switchSpace, type Space, type Split } from '@/lib/spaces';
import { SpaceDetail } from '@/components/SpaceDetail';
import { soft, useTint } from '@/theme/palette';
import { font, type, useColors, useIsDark, fs } from '@/theme/tokens';

/**
 * Shared spaces: a household budget you run with a partner or roommates. Each
 * person sees the same bills, budget and purchases; Pockit splits the spending
 * evenly and shows who owes whom.
 */

const DEMO = {
  active: 'h1',
  spaces: [
    { id: 'p1', name: 'Personal', kind: 'personal', role: 'owner', members: [{ name: 'Alex', you: true }] },
    { id: 'h1', name: 'Apartment', kind: 'household', role: 'owner', members: [{ name: 'Alex', you: true }, { name: 'Sam', you: false }] },
  ] as Space[],
  split: { totalMinor: 64_000, shareMinor: 32_000, people: [{ id: 'a', name: 'You', paidMinor: 41_000, balanceMinor: 9_000 }, { id: 'b', name: 'Sam', paidMinor: 23_000, balanceMinor: -9_000 }], settle: [{ from: 'Sam', to: 'You', amountMinor: 9_000 }] } as Split,
};

export default function Spaces() {
  const c = useColors();
  const dark = useIsDark();
  const tint = useTint();
  const { refresh } = useSummary();
  const [data, setData] = useState<{ active: string; spaces: Space[]; split: Split | null } | null>(PREVIEW ? DEMO : null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try {
      const first = await listSpaces();
      const active = first.spaces.find((s) => s.id === first.active);
      setData(active?.kind === 'household' ? await listSpaces(active.id) : first);
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t load your spaces.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function run(fn: () => Promise<void>) {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work. Try again.'); }
    finally { setBusy(false); }
  }
  const use = (s: Space) => run(async () => {
    if (PREVIEW) { setData((d) => d && { ...d, active: s.id }); return; }
    await switchSpace(s.kind === 'personal' && data?.spaces[0]?.id === s.id ? null : s.id);
    void Haptics.selectionAsync();
    await refresh(); await load();
  });

  if (!data) return <Screen section="more" title="Shared spaces" back><Loading error={error} /></Screen>;
  const active = data.spaces.find((s) => s.id === (getActiveSpace() ?? data.active)) ?? data.spaces.find((s) => s.id === data.active);

  return (
    <Screen section="more" title="Shared spaces" back>
      <SectionHeader title="Your spaces" />
      <Card>
        {data.spaces.map((s, i) => {
          const on = s.id === active?.id;
          return (
            <Pressable key={s.id} onPress={() => void use(s)} accessibilityRole="button" accessibilityState={{ selected: on }}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: i < data.spaces.length - 1 ? 0.5 : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: soft(tint(s.name), dark), alignItems: 'center', justifyContent: 'center' }}>
                <Text style={[type.headline, { color: tint(s.name) }]}>{s.name.charAt(0)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: c.text }]}>{s.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted }]}>{s.members.length > 1 ? s.members.map((m) => (m.you ? 'You' : m.name)).join(', ') : 'Just you'}</Text>
              </View>
              <Text style={[type.label, { color: on ? c.section.home.accent : c.textSubtle }]}>{on ? 'Using' : 'Switch'}</Text>
            </Pressable>
          );
        })}
      </Card>

      {active?.kind === 'household' && !PREVIEW ? (
        <SpaceDetail key={active.id} id={active.id} onLeave={() => void run(async () => { await leaveSpace(active.id); await switchSpace(null); await refresh(); router.back(); })} />
      ) : null}

      <SectionHeader title="Start a shared space" />
      <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 6 }}>
        <TextInput value={newName} onChangeText={setNewName} placeholder="e.g. Apartment, Family" placeholderTextColor={c.textSubtle} maxLength={40} accessibilityLabel="Shared space name"
          style={{ flex: 1, height: 46, fontFamily: font.regular, fontSize: fs(16), color: c.text }} />
        <Pressable disabled={!newName.trim() || busy} onPress={() => void run(async () => {
          if (PREVIEW) return;
          const { id } = await createSpace(newName.trim()); setNewName('');
          await switchSpace(id); await refresh(); await load();
        })} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: newName.trim() ? c.section.home.accent : c.textSubtle }]}>Create</Text></Pressable>
      </Card>

      <SectionHeader title="Join with a code or link" />
      <Card style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 6 }}>
        <TextInput value={code} onChangeText={(t) => setCode(t.includes('/') ? t.trim() : t.toUpperCase())} placeholder="8-letter code, or paste the link" placeholderTextColor={c.textSubtle} autoCapitalize="none" maxLength={300} accessibilityLabel="Invite code or link"
          style={{ flex: 1, height: 46, fontFamily: font.medium, fontSize: fs(16), letterSpacing: code && !code.includes('/') ? 3 : 0, color: c.text }} />
        <Pressable disabled={code.length < 6 || busy} onPress={() => void run(async () => {
          if (PREVIEW) return;
          const { id } = await joinSpace(code); setCode('');
          await switchSpace(id); await refresh(); await load();
        })} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: code.length >= 6 ? c.section.home.accent : c.textSubtle }]}>Join</Text></Pressable>
      </Card>
      <FormError message={error} />
    </Screen>
  );
}
