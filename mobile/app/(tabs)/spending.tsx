import { Text, View } from 'react-native';
import { Habits } from '@/components/Outlook';
import { AddFab, Card, ProgressBar, Shortcuts, EmptyCard, Loading, formatMoney, friendlyDate, PreviewBadge, Row, Screen, SectionHeader, StaleNote, useAccent } from '@/components/ui';
import { PREVIEW } from '@/lib/session';
import { useSummary, type Summary } from '@/lib/summary';
import { font, space, type, useColors } from '@/theme/tokens';
import { useTint, useToolTint } from '@/theme/palette';
import { router } from 'expo-router';
import { TourTarget } from '@/lib/tour';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Spending: how much this month, against the plan, by category, and the latest few. */
export default function Spending() {
  const { data, error, refreshing, refresh } = useSummary();
  return (
    <Screen section="spending" title="Spending" eyebrow={data ? MONTHS[Number(data.today.slice(5, 7)) - 1]! : undefined} onRefresh={refresh} refreshing={refreshing} floating={<AddFab />}>
      {PREVIEW ? <PreviewBadge /> : null}
      <StaleNote message={data ? error : null} />
      {data ? <Body d={data} /> : <Loading error={error} />}
    </Screen>
  );
}

function Body({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const s = d.spending;
  const left = s.budgetMinor !== null ? s.budgetMinor - s.spentMinor : null;
  const tool = useToolTint();
  const tint = useTint();
  const end = s.periodEnd ?? d.today;
  const daysLeft = Math.max(0, Math.round((new Date(`${end}T12:00:00Z`).getTime() - new Date(`${d.today}T12:00:00Z`).getTime()) / 86_400_000));

  return (
    <>
      <View style={{ alignItems: 'center', paddingTop: space.lg }}>
        <Text style={[type.subhead, { color: c.textMuted }]}>Spent this month</Text>
        <Text style={{ fontFamily: font.serifBold, fontSize: 56, lineHeight: 64, letterSpacing: -2, color: c.text, marginTop: 2, fontVariant: ['tabular-nums'] }}>{formatMoney(s.spentMinor, { cents: false })}</Text>
        <Text style={[type.subhead, { color: c.textMuted, textAlign: 'center' }]}>
          {left !== null ? <Text style={{ color: left >= 0 ? a.accent : c.negative, fontFamily: font.semibold }}>{`${formatMoney(Math.abs(left), { cents: false })} ${left >= 0 ? 'left' : 'over'} · `}</Text> : null}
          {`${daysLeft} day${daysLeft === 1 ? '' : 's'} to go`}
        </Text>
        {s.spentDeltaMinor !== null ? (
          <View style={{ marginTop: space.md, paddingHorizontal: 14, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: s.spentDeltaMinor <= 0 ? a.soft : c.surface }}>
            <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold }]}>{formatMoney(Math.abs(s.spentDeltaMinor), { cents: false })} {s.spentDeltaMinor <= 0 ? 'less' : 'more'} than last month</Text>
          </View>
        ) : null}
      </View>

      <TourTarget id="spendTools">
        <Shortcuts items={[
          { icon: 'plus', label: 'Add', color: tool('add'), onPress: () => router.push('/add') },
          { icon: 'chart.bar', label: 'Budget', color: tool('budget'), onPress: () => router.push('/budget') },
          { icon: 'calendar', label: 'Bills', color: tool('bills'), onPress: () => router.push('/bills') },
          { icon: 'chart.line.uptrend.xyaxis', label: 'Trends', color: tool('lessons'), onPress: () => router.push('/trends') },
          { icon: 'list.bullet', label: 'Purchases', color: tool('purchases'), onPress: () => router.push('/transactions') },
        ]} />
      </TourTarget>

      <SectionHeader title="By category" action={s.budgetMinor ? 'Plan' : 'Make a plan'} onAction={() => router.push('/budget')} />
      {s.categories.length ? (
        <Card>
          {s.categories.map((cat, i) => {
            const over = cat.budgetMinor !== null && cat.amountMinor > cat.budgetMinor;
            return (
              <View key={cat.id} style={{ paddingVertical: 12, borderBottomWidth: i < s.categories.length - 1 ? 0.5 : 0, borderBottomColor: c.border }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint(cat.name), marginRight: 10 }} />
                <Text style={[type.body, { color: c.text, flex: 1 }]} numberOfLines={1}>{cat.name}</Text>
                <Text style={[type.body, { color: over ? c.negative : c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(cat.amountMinor, { cents: false }).replace('$', '')}</Text>
                <Text style={[type.body, { color: c.textMuted, width: 64, textAlign: 'right', fontVariant: ['tabular-nums'] }]}>
                  {cat.budgetMinor ? `/${Math.round(cat.budgetMinor / 100)}` : `${Math.round((cat.amountMinor / Math.max(1, s.spentMinor)) * 100)}%`}
                </Text>
              </View>
              <View style={{ marginTop: 8, marginLeft: 20 }}><ProgressBar color={tint(cat.name)} height={4} value={cat.budgetMinor ? cat.amountMinor / cat.budgetMinor : cat.amountMinor / Math.max(1, s.spentMinor)} /></View>
              </View>
            );
          })}
        </Card>
      ) : (
        <EmptyCard title="Nothing spent yet this month" body="Tap + to add a purchase, or import a bank statement, and it’ll be sorted into categories here." />
      )}

      <SectionHeader title="Day by day" />
      <Card style={{ paddingVertical: space.md }}><MonthGrid d={d} /></Card>

      <Habits />

      {/* Always reachable — at the start of a month there's nothing recent yet, but last month's list matters. */}
      <SectionHeader title="Lately" action="See all" onAction={() => router.push('/transactions')} />
      {s.recent.length ? (
        <Card>
          {s.recent.map((t, i) => (
            <Row key={t.id} icon="cart" color={tint(t.category)} title={t.name} detail={`${friendlyDate(t.date, d.today)}${t.category ? ` · ${t.category}` : ''}`} value={formatMoney(t.amountMinor, { signed: true })} valueColor={t.amountMinor > 0 ? c.positive : undefined} last={i === s.recent.length - 1} onPress={() => router.push(`/txn/${t.id}`)} />
          ))}
        </Card>
      ) : (
        <EmptyCard title="Nothing yet this month" body="Tap See all to look back at last month, or + to add a purchase." />
      )}
    </>
  );
}

/** The month as a grid of days: the brighter the square, the more went out that day. */
function MonthGrid({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const start = d.spending.periodStart ?? `${d.today.slice(0, 8)}01`;
  const end = d.spending.periodEnd ?? d.today;
  const byDay = new Map((d.spending.daily ?? []).map((x) => [x.date, x.amountMinor]));
  const max = Math.max(1, ...byDay.values());
  const days: string[] = [];
  for (let t = new Date(`${start}T12:00:00Z`); t <= new Date(`${end}T12:00:00Z`) && days.length < 42; t = new Date(t.getTime() + 86_400_000)) days.push(t.toISOString().slice(0, 10));
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -2 }} accessibilityLabel="Spending by day this month">
      {days.map((day) => {
        const amt = byDay.get(day) ?? 0;
        const future = day > d.today;
        const level = amt ? 0.25 + 0.75 * (amt / max) : 0;
        return (
          <View key={day} style={{ width: `${100 / 7}%`, padding: 2 }}>
            <View style={{ height: 34, borderRadius: 8, padding: 4, backgroundColor: future ? 'transparent' : c.surface2, borderWidth: future ? 0.5 : 0, borderColor: c.border, overflow: 'hidden' }}>
              {level ? <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: a.accent, opacity: level }} /> : null}
              <Text style={[type.caption, { fontSize: 10, letterSpacing: 0, color: level > 0.6 ? '#fff' : day === d.today ? c.text : c.textMuted }]}>{Number(day.slice(8))}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}
