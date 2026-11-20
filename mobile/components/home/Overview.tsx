import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Bar, Card, formatMoney, friendlyDate, Shortcuts, useAccent, useWide } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { Icon } from '@/components/Icon';
import { TourTarget } from '@/lib/tour';
import { PREVIEW, useSession } from '@/lib/session';
import type { Summary } from '@/lib/summary';
import { useToolTint } from '@/theme/palette';
import { font, space, type, useColors, useIsDark, fs } from '@/theme/tokens';
import { BalanceCard, ConnectBankCard } from './Setup';
import { CardPayments } from '@/components/CardPayments';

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
  const wide = useWide();
  const left = (
    <>
      <TourTarget id="hero"><AllowanceCard d={d} /></TourTarget>
      <TourTarget id="shortcuts">
        <Shortcuts items={[
          { icon: 'plus', label: 'Add', color: tool('add'), onPress: () => router.push('/add') },
          { icon: 'chart.pie', label: 'Plan', color: tool('budget'), onPress: () => router.push('/plan') },
          { icon: 'calendar', label: 'Bills', color: tool('bills'), onPress: () => router.push('/bills') },
          { icon: 'car', label: 'Trip', color: tool('trip'), onPress: () => router.push('/trip') },
        ]} />
      </TourTarget>
      {!guest && !PREVIEW ? <Checklist d={d} /> : !d.home.nextIncome && !PREVIEW ? <PlanPrompt /> : null}
      <CardPayments d={d} />
      <FocusCards d={d} />
      {d.bank?.available && !d.bank.connected && !PREVIEW && !guest ? <ConnectBankCard /> : !d.hasBalance && !PREVIEW ? <BalanceCard /> : null}
      <Animated.View entering={FadeInDown.delay(80).duration(380)}><ThisMonth d={d} /></Animated.View>
    </>
  );
  const right = (
    <>
      <Animated.View entering={FadeInDown.delay(160).duration(380)}><TourTarget id="upcoming"><ComingUp d={d} /></TourTarget></Animated.View>
      <Animated.View entering={FadeInDown.delay(240).duration(380)}><Recent d={d} onSeeAll={onSeeActivity} /></Animated.View>
      <Animated.View entering={FadeInDown.delay(320).duration(380)}><Insights d={d} /></Animated.View>
    </>
  );
  // A wide screen gets two columns: the number and this month on the left, what's coming and recent on the right.
  if (wide) {
    return (
      <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
        <View style={{ flex: 1.15, gap: space.lg, minWidth: 0 }}>{left}</View>
        <View style={{ flex: 1, gap: space.lg, minWidth: 0 }}>{right}</View>
      </View>
    );
  }
  return (
    <View style={{ gap: space.lg }}>
      {left}
      {right}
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
          <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>Estimate</Text>
        </View>
      </View>
      <Text style={{ fontFamily: font.serifBold, fontSize: fs(40), lineHeight: 48, letterSpacing: -1.4, color: available < 0 ? c.negative : c.text, marginTop: 4, fontVariant: ['tabular-nums'] }}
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
        <Text style={{ fontFamily: font.semibold, fontSize: fs(13), color: a.accent }}>How it’s worked out ›</Text>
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
  // Against the same days of last month (an older server sends only the whole month).
  const prevSoFar = m.prevSpentSoFarMinor ?? m.prevSpentMinor;
  const spentDelta = prevSoFar ? m.spentMinor - prevSoFar : null;
  return (
    <Card style={{ paddingVertical: 18 }}>
      <Text style={[type.headline, { color: c.text }]}>This month</Text>
      <View style={{ flexDirection: 'row', gap: 16, marginTop: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Money in</Text>
          <Text style={{ fontFamily: font.bold, fontSize: fs(20), color: c.text, fontVariant: ['tabular-nums'] }}>{money(m.incomeMinor)}</Text>
          {bar(m.incomeMinor, c.positive)}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Money out</Text>
          <Text style={{ fontFamily: font.bold, fontSize: fs(20), color: c.text, fontVariant: ['tabular-nums'] }}>{money(m.spentMinor)}</Text>
          {bar(m.spentMinor, c.negative)}
        </View>
      </View>
      {spentDelta !== null ? (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 10 }]}>{money(Math.abs(spentDelta))} {spentDelta <= 0 ? 'less' : 'more'} spent than by this time last month</Text>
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
            <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>{it.date === d.today ? 'TODAY' : MON[at(it.date).getUTCMonth()]!.toUpperCase()}</Text>
            <Text style={{ fontFamily: font.bold, fontSize: fs(17), color: c.text }}>{it.date === d.today ? '•' : at(it.date).getUTCDate()}</Text>
          </View>
          <View style={{ width: 3, height: 28, borderRadius: 2, backgroundColor: color(it.kind) }} />
          <View style={{ flex: 1 }}>
            <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{it.name}</Text>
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
            <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{t.name}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={2}>{friendlyDate(t.date, d.today)}{t.category ? ` · ${t.category}` : ''}</Text>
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
            <Text style={[type.bodyStrong, { color: c.text, lineHeight: 21 }]}>{i.headline}</Text>
            {/* The figures as labelled parts, easier to scan than one long sentence. */}
            {i.parts?.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 8, marginTop: 10 }}>
                {i.parts.map((p) => (
                  <View key={`${p.label}${p.value}`} style={{ minWidth: 72 }}>
                    <Text style={[type.footnote, { color: c.textMuted }]}>{p.label}</Text>
                    <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold, fontVariant: ['tabular-nums'] }]}>{p.value}</Text>
                  </View>
                ))}
              </View>
            ) : i.detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2, lineHeight: 18 }]}>{i.detail}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Getting set up, a step at a time. Each item is ticked from real data (not from
 * having seen a screen), so it reflects what Pockit actually knows. Hides itself
 * when everything's done, or for good when dismissed.
 */
let checklistHidden = false;
let explainerSeen = false;
function Checklist({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const { me } = useSession();
  const [hidden, setHidden] = useState(checklistHidden);
  const irregular = Boolean(me?.personalization?.irregularIncome);
  const items = [
    { done: (d.plan?.incomeMinor ?? 0) > 0 || irregular, title: 'Add your income and payday', href: '/plan' },
    { done: (d.plan?.bills ?? []).some((b) => b.kind === 'bill'), title: 'Add your recurring bills', href: '/bills' },
    { done: (d.plan?.savingsMinor ?? 0) > 0, title: 'Set a monthly savings amount', href: '/plan' },
    { done: d.goals.length > 0, title: 'Create your first goal', href: '/new-goal' },
  ];
  const left = items.filter((i) => !i.done);
  if (hidden || !left.length) return null;
  return (
    <Card style={{ paddingVertical: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={[type.headline, { color: c.text }]}>Finish setting up</Text>
        <Text style={[type.footnote, { color: c.textMuted }]}>{items.length - left.length} of {items.length} done</Text>
      </View>
      <Bar value={(items.length - left.length) / items.length} color={a.accent} />
      {items.map((i) => (
        <Pressable key={i.title} onPress={() => router.push(i.href as never)} disabled={i.done} accessibilityRole="button" accessibilityState={{ checked: i.done, disabled: i.done }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 }}>
          <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: i.done ? c.positive : 'transparent', borderWidth: i.done ? 0 : 2, borderColor: c.border }}>
            {i.done ? <Icon name="checkmark" size={12} color="#fff" /> : null}
          </View>
          <Text style={[type.body, { color: i.done ? c.textMuted : c.text, flex: 1, textDecorationLine: i.done ? 'line-through' : 'none' }]}>{i.title}</Text>
          {i.done ? null : <Icon name="chevron.right" size={11} color={c.textSubtle} />}
        </Pressable>
      ))}
      <Pressable onPress={() => { checklistHidden = true; setHidden(true); }} accessibilityRole="button" hitSlop={6} style={{ alignSelf: 'flex-start' }}>
        <Text style={[type.label, { color: c.textMuted }]}>Hide for now</Text>
      </Pressable>
    </Card>
  );
}

/**
 * What they said they came for, first. Saving → their goals at a glance; spending →
 * the budgets closest to running out; debt → the debt payments in the plan.
 */
function FocusCards({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const { me } = useSession();
  const focus = me?.personalization?.focus ?? [];
  const experience = me?.personalization?.experience ?? null;
  const cards: React.ReactNode[] = [];
  const [explained, setExplained] = useState(explainerSeen);
  // New to budgeting, or finds money stressful: say plainly what the big number is, once.
  if (!explained && (experience === 'new' || me?.personalization?.comfort === 'stressful')) {
    cards.push(
      <Card key="explain" style={{ paddingVertical: 16, gap: 8, backgroundColor: a.soft }}>
        <Text style={[type.headline, { color: c.text }]}>What “Available to spend” means</Text>
        <Text style={[type.footnote, { color: c.text }]}>It’s the money in your accounts minus what’s already spoken for: your card balance, bills before payday, savings you planned, and what’s left in your budgets. Spend up to this and the rest is covered.</Text>
        <View style={{ flexDirection: 'row', gap: 16 }}>
          <Pressable onPress={() => router.push('/plan')} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>See each line</Text></Pressable>
          <Pressable onPress={() => { explainerSeen = true; setExplained(true); }} accessibilityRole="button"><Text style={[type.label, { color: c.textMuted }]}>Got it</Text></Pressable>
        </View>
      </Card>,
    );
  }

  const comfort = me?.personalization?.comfort ?? null;
  // From setup: wanting "more left over" puts savings here too, and spending that
  // "gets away" puts the budgets closest to running out here (Pock said it would).
  if (focus.some((f) => f === 'save' || f === 'emergency' || f === 'purchase') || comfort === 'better_saving') {
    const active = d.goals.filter((g) => !g.achieved).slice(0, 3);
    cards.push(
      <Pressable key="goals" onPress={() => router.navigate('/goals')} accessibilityRole="button">
        <Card style={{ paddingVertical: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.headline, { color: c.text }]}>Your savings</Text>
            <Text style={[type.label, { color: a.accent }]}>{active.length ? 'Goals' : 'Add a goal'}</Text>
          </View>
          {active.length ? active.map((g) => (
            <View key={g.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[type.footnote, { color: c.text }]} numberOfLines={2}>{g.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{formatMoney(g.currentMinor, { cents: false })} of {formatMoney(g.targetMinor, { cents: false })}</Text>
              </View>
              <Bar value={g.targetMinor ? g.currentMinor / g.targetMinor : 0} color={a.accent} />
            </View>
          )) : <Text style={[type.footnote, { color: c.textMuted }]}>Start with an amount and a date. Pockit works out how much a month.</Text>}
        </Card>
      </Pressable>,
    );
  }

  if (focus.includes('spending') || experience === 'struggle' || comfort === 'struggle_spending') {
    const tight = d.spending.categories.filter((x) => x.budgetMinor).map((x) => ({ ...x, v: x.amountMinor / Math.max(1, x.budgetMinor!) })).sort((p, q) => q.v - p.v).slice(0, 3);
    cards.push(
      <Pressable key="budgets" onPress={() => router.push(tight.length ? { pathname: '/', params: { view: 'spending' } } : '/budget')} accessibilityRole="button">
        <Card style={{ paddingVertical: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.headline, { color: c.text }]}>Budgets to watch</Text>
            <Text style={[type.label, { color: a.accent }]}>{tight.length ? 'Spending' : 'Set budgets'}</Text>
          </View>
          {tight.length ? tight.map((x) => (
            <View key={x.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={[type.footnote, { color: c.text }]} numberOfLines={2}>{x.name}</Text>
                <Text style={[type.footnote, { color: x.v > 1 ? c.negative : c.textMuted, fontVariant: ['tabular-nums'] }]}>
                  {x.v > 1 ? `${formatMoney(x.amountMinor - x.budgetMinor!, { cents: false })} over` : `${formatMoney(x.budgetMinor! - x.amountMinor, { cents: false })} left`}
                </Text>
              </View>
              <Bar value={Math.min(1, x.v)} color={x.v > 1 ? c.negative : x.v > 0.85 ? c.warning : a.accent} />
            </View>
          )) : <Text style={[type.footnote, { color: c.textMuted }]}>Give a few categories a monthly amount and Pockit warns you before one runs out.</Text>}
        </Card>
      </Pressable>,
    );
  }

  if (focus.includes('debt')) {
    const debts = (d.plan?.bills ?? []).filter((b) => b.kind === 'debt');
    cards.push(
      <Pressable key="debt" onPress={() => router.push('/bills')} accessibilityRole="button">
        <Card style={{ paddingVertical: 16, gap: 6 }}>
          <Text style={[type.headline, { color: c.text }]}>Debt payments</Text>
          {debts.length ? debts.map((x, i) => (
            <View key={`${x.name}${i}`} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.footnote, { color: c.text }]} numberOfLines={2}>{x.name}</Text>
              <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{formatMoney(x.monthlyMinor, { cents: false })}/mo</Text>
            </View>
          )) : <Text style={[type.footnote, { color: c.textMuted }]}>Add your loan payments so they’re counted in your plan.</Text>}
        </Card>
      </Pressable>,
    );
  }

  if (me?.personalization?.irregularIncome) {
    cards.push(
      <Card key="irregular" style={{ paddingVertical: 14 }}>
        <Text style={[type.footnote, { color: c.textMuted }]}>Your income varies, so Pockit doesn’t guess paydays. Add pay when it arrives and Available to spend updates.</Text>
      </Card>,
    );
  }
  return cards.length ? <View style={{ gap: space.lg }}>{cards}</View> : null;
}
