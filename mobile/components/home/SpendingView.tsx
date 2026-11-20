import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { Bar, Card, EmptyCard, formatMoney, useAccent } from '@/components/ui';
import { CategoryIcon, Donut } from '@/components/CategoryIcon';
import { Habits } from '@/components/Outlook';
import { api, getActiveSpace } from '@/lib/api';
import { PREVIEW, useSession } from '@/lib/session';
import type { Summary } from '@/lib/summary';
import { TourTarget } from '@/lib/tour';
import { OTHER, useChartTints } from '@/theme/palette';
import { font, space, type, useColors, useIsDark, fs } from '@/theme/tokens';
import { Insights } from './Overview';

interface BudgetCat { id: string; name: string; icon: string | null; spentMinor: number; planMinor: number | null }
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (m: number) => formatMoney(m, { cents: false });
// Kept for the session, per person and space, so it never shows across accounts.
let lastCats: { owner: string; cats: BudgetCat[]; period: Period | null } | null = null;
type Period = { start: string; end: string };

/**
 * Spending: where this month's money went, against the plan for each category,
 * how it compares with earlier months, and what repeats. Tap a category to see
 * its purchases in Activity.
 */
export function SpendingView({ d, onCategory }: { d: Summary; onCategory: (id: string, name: string, period: Period | null) => void }) {
  const c = useColors();
  const a = useAccent();
  const dark = useIsDark();
  const tints = useChartTints();
  // The last categories seen are kept for the session, so coming back to Spending
  // draws the wheel straight away; the fresh numbers then update it in place.
  const { me } = useSession();
  const owner = `${me?.email ?? ''}:${getActiveSpace() ?? ''}`;
  const [cats, setCats] = useState<BudgetCat[] | null>(PREVIEW ? d.spending.categories.map((x) => ({ id: x.id, name: x.name, icon: x.icon, spentMinor: x.amountMinor, planMinor: x.budgetMinor })) : lastCats?.owner === owner ? lastCats.cats : null);
  // The dates the budget counts over (the calendar month, or since payday), so a
  // tapped row opens exactly the purchases its figure adds up.
  const [period, setPeriod] = useState<Period | null>(lastCats?.owner === owner ? lastCats.period : null);
  const load = useCallback(async () => {
    if (PREVIEW) return;
    try {
      const r = await api<{ categories: BudgetCat[]; period?: Period }>('/api/mobile/budget');
      lastCats = { owner, cats: r.categories, period: r.period ?? null };
      setCats(r.categories); setPeriod(r.period ?? null);
    } catch { setCats((was) => was ?? []); }
  }, [owner]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const spent = d.spending.spentMinor;
  const prev = d.month?.prevSpentSoFarMinor ?? d.month?.prevSpentMinor ?? null;
  const delta = prev ? spent - prev : null;
  const used = (cats ?? []).filter((x) => x.spentMinor > 0).sort((x, y) => y.spentMinor - x.spentMinor);
  const top = used.slice(0, 5);
  const restMinor = used.slice(5).reduce((t, x) => t + x.spentMinor, 0);
  const color = tints(top.map((x) => x.name));
  const parts = [...top.map((x) => ({ key: x.id, value: x.spentMinor, color: color.get(x.name)! })), ...(restMinor ? [{ key: 'other', value: restMinor, color: dark ? OTHER.dark : OTHER.light }] : [])];
  const planned = (cats ?? []).filter((x) => x.planMinor !== null && x.planMinor > 0);
  const history = d.history ?? [];
  const maxMonth = Math.max(1, ...history.map((h) => h.spentMinor));
  const recurring = (d.plan?.bills ?? []).filter((b) => b.kind !== 'saving').sort((x, y) => y.monthlyMinor - x.monthlyMinor);

  return (
    <View style={{ gap: space.lg }}>
      {/* Where it went */}
      <Card style={{ paddingVertical: 20 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
          <View style={{ alignItems: 'center', justifyContent: 'center' }}>
            <Donut parts={parts} size={128} stroke={18} bg={c.surface} />
            <View style={{ position: 'absolute', alignItems: 'center' }}>
              <Text style={[type.footnote, { fontSize: fs(11), color: c.textMuted }]}>Spent</Text>
              <Text style={{ fontFamily: font.bold, fontSize: fs(18), color: c.text }}>{money(spent)}</Text>
            </View>
          </View>
          <View style={{ flex: 1, gap: 7 }}>
            {cats === null ? [0, 1, 2, 3].map((i) => (
              // Still loading: quiet placeholder rows, not "nothing spent".
              <View key={i} accessible={false} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 18 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.surface2 }} />
                <View style={{ height: 9, borderRadius: 5, backgroundColor: c.surface2, width: `${70 - i * 12}%` }} />
              </View>
            )) : top.length ? top.map((x) => (
              <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: color.get(x.name) }} />
                <Text style={[type.footnote, { color: c.text, flex: 1 }]} numberOfLines={2}>{x.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{Math.round((x.spentMinor / Math.max(1, spent)) * 100)}%</Text>
              </View>
            )) : <Text style={[type.footnote, { color: c.textMuted }]}>Nothing spent yet this month.</Text>}
          </View>
        </View>
        {delta !== null ? (
          <View style={{ alignSelf: 'flex-start', marginTop: 16, paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: 'center', backgroundColor: delta <= 0 ? a.soft : c.surface2 }}>
            <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold }]}>{money(Math.abs(delta))} {delta <= 0 ? 'less' : 'more'} than by this time last month</Text>
          </View>
        ) : null}
      </Card>

      {/* Budgets: planned against actual */}
      <Animated.View entering={FadeInDown.delay(120).duration(380)}>
      <TourTarget id="spendTools">
        <Card style={{ paddingTop: 18, paddingBottom: 8 }}>
          {/* The whole header opens the budget, not just the word on the right. */}
          <Pressable onPress={() => router.push('/budget')} accessibilityRole="button" accessibilityLabel={planned.length ? 'Open your budget' : 'Set up your budget'}
            style={({ pressed }) => ({ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Text style={[type.headline, { color: c.text }]}>Budgets</Text>
            <Text style={[type.label, { color: a.accent }]}>{planned.length ? 'Open ›' : 'Set up ›'}</Text>
          </Pressable>
          {cats === null ? <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Loading…</Text>
            : !planned.length && !used.length ? (
              <Pressable onPress={() => router.push('/budget')} accessibilityRole="button">
                <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>No budget yet. Pockit can suggest one from your pay, bills and savings.</Text>
              </Pressable>
            )
            : [...planned, ...used.filter((x) => !planned.includes(x)).slice(0, 4)].map((x, i, all) => {
              const plan = x.planMinor ?? 0;
              const over = plan > 0 && x.spentMinor > plan;
              const v = plan > 0 ? x.spentMinor / plan : 0;
              return (
                <Pressable key={x.id} onPress={() => onCategory(x.id, x.name, period)} accessibilityRole="button"
                  style={({ pressed }) => ({ paddingVertical: 12, borderBottomWidth: i < all.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <CategoryIcon name={x.name} size={34} />
                    <Text style={[type.body, { color: c.text, flex: 1 }]} numberOfLines={2}>{x.name}</Text>
                    <Text style={[type.footnote, { color: over ? c.negative : c.textMuted, fontVariant: ['tabular-nums'] }]}>
                      {plan > 0 ? `${money(x.spentMinor)} of ${money(plan)}` : `${money(x.spentMinor)} · no budget`}
                    </Text>
                  </View>
                  {plan > 0 ? (
                    <View style={{ marginTop: 10, marginLeft: 46 }}><Bar value={v} color={over ? c.negative : v > 0.85 ? c.warning : a.accent} /></View>
                  ) : null}
                </Pressable>
              );
            })}
        </Card>
      </TourTarget>
      </Animated.View>

      {/* Month by month */}
      {history.length > 1 ? (
        <Card style={{ paddingVertical: 18 }}>
          <Text style={[type.headline, { color: c.text }]}>Month by month</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 120, marginTop: 16 }} accessibilityLabel="Spending in each of the last months">
            {history.map((h, i) => {
              const now = i === history.length - 1;
              return (
                <View key={h.month} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
                  <Text style={[type.footnote, { fontSize: fs(10), color: c.textMuted }]} numberOfLines={1}>{h.spentMinor >= 100_000 ? `${Math.round(h.spentMinor / 100_000)}k` : Math.round(h.spentMinor / 100)}</Text>
                  <Animated.View entering={FadeInDown.delay(200 + i * 60).duration(420)} style={{ width: '100%', height: Math.max(4, (h.spentMinor / maxMonth) * 80), borderRadius: 6, backgroundColor: now ? a.accent : c.surface2 }} />
                  <Text style={[type.footnote, { fontSize: fs(11), color: now ? c.text : c.textMuted, fontFamily: now ? font.bold : font.regular }]}>{MON[Number(h.month.slice(5, 7)) - 1]}</Text>
                </View>
              );
            })}
          </View>
        </Card>
      ) : null}

      {/* What repeats */}
      <Card style={{ paddingTop: 18, paddingBottom: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[type.headline, { color: c.text }]}>Recurring</Text>
          <Pressable onPress={() => router.push('/bills')} hitSlop={8} accessibilityRole="button"><Text style={[type.label, { color: a.accent }]}>Manage</Text></Pressable>
        </View>
        {recurring.length ? recurring.slice(0, 6).map((b, i, all) => (
          <View key={`${b.name}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderBottomWidth: i < all.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
            <CategoryIcon name={b.kind === 'debt' ? 'debt' : b.name} size={32} />
            <Text style={[type.body, { color: c.text, flex: 1 }]} numberOfLines={2}>{b.name}</Text>
            <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{money(b.monthlyMinor)}/mo</Text>
          </View>
        )) : <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>No bills or subscriptions found yet.</Text>}
        {recurring.length ? (
          <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 10 }]}>{money(recurring.reduce((t, b) => t + b.monthlyMinor, 0))} a month in total</Text>
        ) : null}
      </Card>

      <Habits />
      <Insights d={d} />
      {!used.length && cats !== null ? <EmptyCard title="Nothing spent yet" body="Purchases show up here as they come in from your bank or when you add them." /> : null}
    </View>
  );
}
