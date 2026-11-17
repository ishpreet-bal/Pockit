import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Bar, Card, formatMoney, friendlyDate, Shortcuts, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Icon } from '@/components/Icon';
import { TourTarget } from '@/lib/tour';
import { PREVIEW, useSession } from '@/lib/session';
import type { Summary } from '@/lib/summary';
import { useToolTint } from '@/theme/palette';
import { font, space, type, useColors, useIsDark } from '@/theme/tokens';
import { BalanceCard, ConnectBankCard } from './Setup';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const shortDate = (iso: string) => `${MON[at(iso).getUTCMonth()]} ${at(iso).getUTCDate()}`;
const money = (m: number) => formatMoney(m, { cents: false });

/** Colours for the parts of the allowance, used by the bar and by the plan. */
export function useAllowanceColors() {
  const c = useColors();
  const dark = useIsDark();
  return {
    cards: dark ? '#ff8a7a' : '#e5604d',
    bills: dark ? '#f0b45a' : '#d98a1c',
    savings: c.section.home.accent,
    planned: dark ? '#6cb8ff' : '#2f87d8',
    available: c.positive,
  };
}

/** Overview: what you can spend, this month at a glance, what's coming, the latest purchases. */
export function Overview({ d, onSeeActivity }: { d: Summary; onSeeActivity: () => void }) {
  const { me } = useSession();
  const guest = Boolean(me?.guest);
  const tool = useToolTint();
  return (
    <View style={{ gap: space.lg }}>
      <TourTarget id="hero"><AllowanceCard d={d} /></TourTarget>

      <TourTarget id="shortcuts">
        <Shortcuts items={[
          { icon: 'plus', label: 'Add', color: tool('add'), onPress: () => router.push('/add') },
          { icon: 'chart.pie', label: 'Plan', color: tool('budget'), onPress: () => router.push('/plan') },
          { icon: 'calendar', label: 'Bills', color: tool('bills'), onPress: () => router.push('/bills') },
          { icon: 'car', label: 'Trip', color: tool('trip'), onPress: () => router.push('/trip') },
        ]} />
      </TourTarget>

      {!d.home.nextIncome && !PREVIEW ? <PlanPrompt /> : null}
      {d.bank?.available && !d.bank.connected && !PREVIEW && !guest ? <ConnectBankCard /> : !d.hasBalance && !PREVIEW ? <BalanceCard /> : null}

      <Animated.View entering={FadeInDown.delay(80).duration(380)}><ThisMonth d={d} /></Animated.View>
      <Animated.View entering={FadeInDown.delay(160).duration(380)}><TourTarget id="upcoming"><ComingUp d={d} /></TourTarget></Animated.View>
      <Animated.View entering={FadeInDown.delay(240).duration(380)}><Recent d={d} onSeeAll={onSeeActivity} /></Animated.View>
      <Animated.View entering={FadeInDown.delay(320).duration(380)}><Insights d={d} /></Animated.View>
    </View>
  );
}

/**
 * Available to spend, always labelled an estimate, with the bank balance on its
 * own line beside it. The bar shows how the bank money is spoken for.
 */
function AllowanceCard({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const col = useAllowanceColors();
  const al = d.allowance;
  const available = al?.availableMinor ?? d.home.safeToSpendMinor;
  const bank = al?.bankMinor ?? 0;
  const payday = al?.payday ?? d.home.nextIncome?.date ?? null;
  const parts = al ? [
    { key: 'cards', minor: al.cardsMinor, color: col.cards },
    { key: 'bills', minor: al.billsMinor, color: col.bills },
    { key: 'savings', minor: al.savingsLeftMinor, color: col.savings },
    { key: 'planned', minor: al.plannedLeftMinor, color: col.planned },
    { key: 'available', minor: Math.max(0, available), color: col.available },
  ].filter((p) => p.minor > 0) : [];
  const whole = parts.reduce((t, p) => t + p.minor, 0);
  return (
    <Pressable onPress={() => router.push('/plan')} accessibilityRole="button" accessibilityHint="Opens your plan and the full calculation"
      style={({ pressed }) => ({ backgroundColor: c.surface, borderRadius: 22, padding: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.9 : 1 })}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={[type.eyebrow, { color: c.textMuted }]}>Available to spend</Text>
        <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, backgroundColor: c.surface2 }}>
          <Text style={[type.footnote, { fontSize: 11, color: c.textMuted }]}>Estimate</Text>
        </View>
      </View>
      <Text style={{ fontFamily: font.serifBold, fontSize: 40, lineHeight: 48, letterSpacing: -1.4, color: available < 0 ? c.negative : c.text, marginTop: 4, fontVariant: ['tabular-nums'] }}
        accessibilityLabel={`Available to spend, estimate: ${available < 0 ? 'short by ' : ''}${money(Math.abs(available))}`}>
        {available < 0 ? '−' : ''}{money(Math.abs(available))}
      </Text>
      <Text style={[type.footnote, { color: c.textMuted }]}>
        {payday ? `until payday · ${DAY[at(payday).getUTCDay()]}, ${shortDate(payday)}` : 'for the rest of this month'}
      </Text>

      {whole > 0 ? (
        <View style={{ flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', marginTop: 16, gap: 2 }}>
          {parts.map((p) => <View key={p.key} style={{ flex: p.minor, backgroundColor: p.color }} />)}
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14 }}>
        <Text style={[type.footnote, { color: c.textMuted }]}>In your accounts <Text style={{ fontFamily: font.bold, color: c.text }}>{money(bank)}</Text></Text>
        <Text style={{ fontFamily: font.semibold, fontSize: 13, color: a.accent }}>How it’s worked out ›</Text>
      </View>
    </Pressable>
  );
}

function PlanPrompt() {
  const c = useColors();
  const a = useAccent();
  return (
    <Pressable onPress={() => router.push('/plan')} accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, backgroundColor: a.soft, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="sparkles" size={20} color={a.accent} />
      <View style={{ flex: 1 }}>
        <Text style={[type.headline, { color: c.text }]}>Set up your plan</Text>
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Pay, bills and savings. About a minute.</Text>
      </View>
      <Icon name="chevron.right" size={14} color={c.textMuted} />
    </Pressable>
  );
}

/** Money in, money out, and saving against the plan, this month. */
function ThisMonth({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const m = d.month;
  if (!m) return null;
  const target = d.plan?.savingsMinor ?? 0;
  const max = Math.max(1, m.incomeMinor, m.spentMinor);
  const bar = (minor: number, color: string) => <View style={{ marginTop: 8 }}><Bar value={minor / max} color={color} /></View>;
  const spentDelta = m.prevSpentMinor ? m.spentMinor - m.prevSpentMinor : null;
  return (
    <Card style={{ paddingVertical: 18 }}>
      <Text style={[type.headline, { color: c.text }]}>This month</Text>
      <View style={{ flexDirection: 'row', gap: 16, marginTop: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Money in</Text>
          <Text style={{ fontFamily: font.bold, fontSize: 20, color: c.text, fontVariant: ['tabular-nums'] }}>{money(m.incomeMinor)}</Text>
          {bar(m.incomeMinor, c.positive)}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Money out</Text>
          <Text style={{ fontFamily: font.bold, fontSize: 20, color: c.text, fontVariant: ['tabular-nums'] }}>{money(m.spentMinor)}</Text>
          {bar(m.spentMinor, c.negative)}
        </View>
      </View>
      {spentDelta !== null ? (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 10 }]}>{money(Math.abs(spentDelta))} {spentDelta <= 0 ? 'less' : 'more'} spent than last month so far</Text>
      ) : null}
      <Pressable onPress={() => router.navigate('/goals')} accessibilityRole="button" style={{ marginTop: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Saving this month</Text>
          <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold }]}>
            {!target ? `${money(m.savedMinor)} put in` : m.savedMinor >= target ? `${money(target)} planned · done ✓` : `${money(m.savedMinor)} put in · ${money(target - m.savedMinor)} to go`}
          </Text>
        </View>
        <View style={{ marginTop: 8 }}><Bar value={target ? m.savedMinor / target : 0} color={a.accent} /></View>
        {!target ? <Text style={[type.footnote, { color: a.accent, marginTop: 8, fontFamily: font.semibold }]}>Set a monthly savings amount ›</Text> : null}
      </Pressable>
    </Card>
  );
}

/** The next few things on the money calendar: pay, bills and goal money. */
function ComingUp({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const col = useAllowanceColors();
  const items = (d.calendar ?? []).slice(0, 5);
  const color = (k: string) => k === 'income' ? c.positive : k === 'goal' || k === 'saving' ? col.savings : col.bills;
  return (
    <Card style={{ paddingTop: 18, paddingBottom: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[type.headline, { color: c.text }]}>Coming up</Text>
        <Pressable onPress={() => router.push('/calendar')} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>Calendar</Text></Pressable>
      </View>
      {items.length ? items.map((it, i) => (
        <View key={`${it.name}-${it.date}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, borderBottomWidth: i < items.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
          <View style={{ width: 44, alignItems: 'center' }}>
            <Text style={[type.footnote, { fontSize: 11, color: c.textMuted }]}>{it.date === d.today ? 'TODAY' : MON[at(it.date).getUTCMonth()]!.toUpperCase()}</Text>
            <Text style={{ fontFamily: font.bold, fontSize: 17, color: c.text }}>{it.date === d.today ? '•' : at(it.date).getUTCDate()}</Text>
          </View>
          <View style={{ width: 3, height: 28, borderRadius: 2, backgroundColor: color(it.kind) }} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{it.name}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]}>{it.kind === 'income' ? 'Pay' : it.kind === 'goal' ? 'Goal · still to put aside this month' : it.kind === 'saving' ? 'Saving' : 'Bill'}</Text>
          </View>
          <Text style={[type.body, { color: it.kind === 'income' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{it.kind === 'income' ? '+' : ''}{money(it.amountMinor)}</Text>
        </View>
      )) : <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Nothing in the next few weeks. Add your pay and bills in your plan.</Text>}
    </Card>
  );
}

function Recent({ d, onSeeAll }: { d: Summary; onSeeAll: () => void }) {
  const c = useColors();
  const a = useAccent();
  const list = d.spending.recent.slice(0, 5);
  return (
    <Card style={{ paddingTop: 18, paddingBottom: 6 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={[type.headline, { color: c.text }]}>Recent</Text>
        <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>See all</Text></Pressable>
      </View>
      {list.length ? list.map((t, i) => (
        <Pressable key={t.id} onPress={() => router.push(`/txn/${t.id}`)} accessibilityRole="button"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderBottomWidth: i < list.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
          <CategoryIcon name={t.category} size={36} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{t.name}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{friendlyDate(t.date, d.today)}{t.category ? ` · ${t.category}` : ''}</Text>
          </View>
          <Text style={[type.body, { color: t.amountMinor > 0 ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(t.amountMinor, { signed: t.amountMinor > 0 })}</Text>
        </Pressable>
      )) : <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>No purchases yet this month.</Text>}
    </Card>
  );
}

/** Up to two observations from your own numbers. Nothing when there's nothing to say. */
export function Insights({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const list = (d.insights ?? []).slice(0, 2);
  if (!list.length) return null;
  return (
    <View style={{ gap: 10 }}>
      {list.map((i) => (
        <View key={i.key} style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 18, backgroundColor: i.severity === 'attention' ? c.surface2 : a.soft }}>
          <Icon name="sparkles" size={18} color={a.accent} />
          <View style={{ flex: 1 }}>
            <Text style={[type.bodyStrong, { color: c.text }]}>{i.headline}</Text>
            {i.detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2, lineHeight: 18 }]}>{i.detail}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}
