import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import { Bar, Card, formatMoney, HeaderActions, Loading, PreviewBadge, Row, Screen, StaleNote, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Icon } from '@/components/Icon';
import { TourTarget } from '@/lib/tour';
import { PREVIEW } from '@/lib/session';
import { useSummary, type Summary } from '@/lib/summary';
import { useTint } from '@/theme/palette';
import { font, space, type, useColors, fs } from '@/theme/tokens';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (m: number) => formatMoney(m, { cents: false });
export const monthLabel = (ym: string) => `${MON[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** Goals: your monthly savings and how it's split, then each goal with progress and when it'll be done. */
export default function Goals() {
  const { data, error, refreshing, refresh } = useSummary();
  return (
    <Screen section="goals" title="Goals" onRefresh={refresh} refreshing={refreshing} right={<HeaderActions />}>
      {PREVIEW ? <PreviewBadge /> : null}
      <StaleNote message={data ? error : null} />
      <TourTarget id="goals">{data ? <Body d={data} /> : <Loading error={error} />}</TourTarget>
    </Screen>
  );
}

function Body({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const tint = useTint();
  const active = d.goals.filter((g) => !g.achieved);
  const done = d.goals.filter((g) => g.achieved);
  // A goal that starts in a later month isn't part of this month's saving.
  const monthly = active.filter((g) => !g.paused && !g.startsOn).reduce((t, g) => t + (g.plannedMinor ?? 0), 0);
  const saved = d.goals.reduce((t, g) => t + g.currentMinor, 0);
  const thisMonth = d.month?.savedMinor ?? 0;
  const withAmount = active.filter((g) => !g.paused && !g.startsOn && (g.plannedMinor ?? 0) > 0);

  return (
    <View style={{ gap: space.lg }}>
      {/* Monthly savings and its split */}
      <Pressable onPress={() => router.push('/plan')} accessibilityRole="button" accessibilityHint="Change how your savings are split"
        style={({ pressed }) => ({ backgroundColor: c.surface, borderRadius: 22, padding: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.9 : 1 })}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <View>
            <Text style={[type.eyebrow, { color: c.textMuted }]}>Saving each month</Text>
            <Text style={{ fontFamily: font.serifBold, fontSize: fs(32), color: c.text, fontVariant: ['tabular-nums'] }}>{money(monthly)}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[type.eyebrow, { color: c.textMuted }]}>Saved so far</Text>
            <Text style={{ fontFamily: font.bold, fontSize: fs(20), color: c.text, marginTop: 6, fontVariant: ['tabular-nums'] }}>{money(saved)}</Text>
          </View>
        </View>
        {withAmount.length ? (
          <>
            <View style={{ flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, marginTop: 14 }}>
              {withAmount.map((g) => <View key={g.id} style={{ flex: g.plannedMinor ?? 0, backgroundColor: tint(g.name) }} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
              {withAmount.map((g) => (
                <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tint(g.name) }} />
                  <Text style={[type.footnote, { color: c.textMuted }]}>{g.name} {money(g.plannedMinor ?? 0)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>{money(thisMonth)} put in this month</Text>
          <Text style={{ fontFamily: font.semibold, fontSize: fs(13), color: a.accent }}>{monthly ? 'Change the split ›' : 'Set monthly amounts ›'}</Text>
        </View>
      </Pressable>

      {active.length ? (
        <View style={{ gap: 10 }}>
          {active.map((g) => <GoalCard key={g.id} g={g} color={tint(g.name)} />)}
        </View>
      ) : (
        <Card style={{ paddingVertical: 24, alignItems: 'center', gap: 6 }}>
          <Text style={[type.headline, { color: c.text }]}>No goals yet</Text>
          <Text style={[type.footnote, { color: c.textMuted, textAlign: 'center' }]}>A safety net, a trip, a car. Pick one and give it a monthly amount.</Text>
        </Card>
      )}

      <Pressable onPress={() => router.push('/new-goal')} accessibilityRole="button"
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, paddingVertical: 4, borderRadius: 26, backgroundColor: a.accent, opacity: pressed ? 0.85 : 1 })}>
        <Icon name="plus" size={18} color="#fff" />
        <Text style={[type.headline, { color: '#fff' }]}>New goal</Text>
      </Pressable>

      {done.length ? (
        <View style={{ gap: 6 }}>
          <Text style={[type.label, { color: c.textMuted, paddingHorizontal: 4 }]}>Reached</Text>
          <Card>
            {done.map((g, i) => <Row key={g.id} icon="" title={g.name} detail={`${money(g.targetMinor)} saved`} value="›" valueColor={c.textSubtle} last={i === done.length - 1} onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })} />)}
          </Card>
        </View>
      ) : null}

      <Card>
        <Row icon="car" title="Plan a trip" detail="Gas and cost for a drive" value="›" valueColor={c.textSubtle} last onPress={() => router.push('/trip')} />
      </Card>
    </View>
  );
}

function GoalCard({ g, color }: { g: Summary['goals'][number]; color: string }) {
  const c = useColors();
  const v = g.targetMinor ? Math.min(1, g.currentMinor / g.targetMinor) : 0;
  const planned = g.plannedMinor ?? 0;
  const line = g.paused ? 'Paused'
    : g.startsOn ? `${planned ? `${money(planned)}/mo ` : ''}from ${monthLabel(g.startsOn.slice(0, 7))}${g.projected ? ` · done ${monthLabel(g.projected)}` : ''}`
    : planned ? `${money(planned)}/mo${g.projected ? ` · done ${monthLabel(g.projected)}` : ''}`
    : 'No monthly amount yet';
  const behind = !g.paused && g.status === 'behind';
  return (
    <Pressable onPress={() => router.push({ pathname: '/goal/[id]', params: { id: g.id } })} accessibilityRole="button"
      accessibilityLabel={`${g.name}, ${money(g.currentMinor)} of ${money(g.targetMinor)}, ${line}`}
      style={({ pressed }) => ({ backgroundColor: c.surface, borderRadius: 20, padding: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.85 : g.paused ? 0.6 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <CategoryIcon name={g.name} size={40} color={color} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.text }]}>{g.name}</Text>
          <Text style={[type.footnote, { color: behind ? c.warning : c.textMuted }]}>{behind ? `A little behind · ${line}` : line}</Text>
        </View>
        <Text style={{ fontFamily: font.bold, fontSize: fs(15), color: c.text }}>{Math.round(v * 100)}%</Text>
      </View>
      <View style={{ marginTop: 14 }}><Bar value={v} color={color} height={8} /></View>
      <Text style={[type.footnote, { color: c.textMuted, marginTop: 8 }]}>{money(g.currentMinor)} of {money(g.targetMinor)}</Text>
    </Pressable>
  );
}
