import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, Platform } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { Card, formatMoney, Loading, Screen, SectionHeader, SegmentedPill, useAccent } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { Icon } from '@/components/Icon';
import { Breakdown } from '@/components/Money';
import { useAllowanceColors } from '@/components/home/Overview';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary, type Summary } from '@/lib/summary';
import { font, space, type, useColors, fs } from '@/theme/tokens';

const money = (m: number) => formatMoney(m, { cents: false });
const STEP = 2500; // $25 a tap
const OFTEN: [string, string][] = [['Every 2 weeks', 'biweekly'], ['Weekly', 'weekly'], ['Twice a month', 'semimonthly'], ['Monthly', 'monthly']];

const EXPLAIN: Record<string, string> = {
  bank: 'The money in the accounts you spend from. Choose which ones count below.',
  cards: 'Everything on your credit cards, including new and pending purchases. It’s already spent.',
  bills: 'Bills and subscriptions due before your next pay (or the rest of this month).',
  savings: 'What your goals still need this month: their monthly amounts, less what you’ve already put in.',
  planned: 'Category budgets you haven’t spent yet this month, kept for what they’re meant for.',
  available: 'What’s left after all of the above. An estimate from your real balances, not money the bank shows you.',
};

/**
 * Your plan. Two parts:
 *  1. Right now: how "available to spend" is worked out, line by line.
 *  2. Each month: income − bills − debt − budgets − savings = free. Savings are
 *     split across goals with − and + (or by typing). Every change shows at once,
 *     here and in what you'd have available, and saves when you tap Save.
 */
export default function Plan() {
  const { data, error } = useSummary();
  if (!data) return <Screen section="home" title="Your plan" back><Loading error={error} /></Screen>;
  return <PlanBody d={data} />;
}

function PlanBody({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const col = useAllowanceColors();
  const { refresh } = useSummary();
  const plan = d.plan;
  const al = d.allowance;
  const goals = d.goals.filter((g) => !g.achieved);
  const original = useMemo(() => Object.fromEntries(goals.map((g) => [g.id, g.plannedMinor ?? 0])), [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [draft, setDraft] = useState<Record<string, number>>(original);
  useEffect(() => { setDraft(original); }, [original]);
  const [open, setOpen] = useState<string | null>(null);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const paused = new Set(goals.filter((g) => g.paused).map((g) => g.id));
  const draftSavings = goals.reduce((t, g) => t + (paused.has(g.id) ? 0 : draft[g.id] ?? 0), 0);
  const originalSavings = goals.reduce((t, g) => t + (paused.has(g.id) ? 0 : original[g.id] ?? 0), 0);
  const otherSavings = (plan?.bills ?? []).filter((b) => b.kind === 'saving').reduce((t, b) => t + b.monthlyMinor, 0);
  const savings = draftSavings + otherSavings;
  const income = plan?.incomeMinor ?? 0;
  const bills = plan?.billsMinor ?? 0;
  const debt = plan?.debtMinor ?? 0;
  const budgets = plan?.budgetsMinor ?? 0;
  const free = income - bills - debt - budgets - savings;
  const [which, setWhich] = useState<'This month' | 'Next month'>('This month');
  const shown = free;
  // What "available now" would become: more saving this month takes more off.
  const savingsLeftNow = goals.reduce((t, g) => t + (paused.has(g.id) ? 0 : Math.max(0, (draft[g.id] ?? 0) - Math.max(0, g.contributedThisMonthMinor ?? 0))), 0);
  const availableNow = al ? al.availableMinor + al.savingsLeftMinor - savingsLeftNow : d.home.safeToSpendMinor;
  const dirty = goals.some((g) => (draft[g.id] ?? 0) !== (original[g.id] ?? 0));

  const set = (id: string, minor: number) => { setDraft({ ...draft, [id]: Math.max(0, minor) }); setSaved(false); void Haptics.selectionAsync(); };

  async function save() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        for (const g of goals) {
          if ((draft[g.id] ?? 0) !== (original[g.id] ?? 0)) await api(`/api/mobile/goals/${g.id}`, { method: 'PATCH', body: { monthly: (draft[g.id] ?? 0) / 100 } });
        }
        await refresh();
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }

  const segments = [
    { key: 'bills', label: 'Bills', minor: bills, color: col.bills },
    { key: 'debt', label: 'Debt', minor: debt, color: col.cards },
    { key: 'budgets', label: 'Budgets', minor: budgets, color: col.planned },
    { key: 'savings', label: 'Savings', minor: savings, color: col.savings },
    { key: 'free', label: 'Free', minor: Math.max(0, free), color: col.available },
  ].filter((s) => s.minor > 0);
  const whole = Math.max(1, segments.reduce((t, s) => t + s.minor, 0));

  return (
    <Screen section="home" title="Your plan" back>
      {/* ---------- Right now ---------- */}
      <Card style={{ paddingVertical: 18 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
          <Text style={[type.headline, { color: c.text }]}>Available to spend</Text>
          <Text style={[type.footnote, { color: c.textMuted }]}>{al?.payday ? 'until payday' : 'this month'} · estimate</Text>
        </View>
        <Text style={{ fontFamily: font.serifBold, fontSize: fs(34), color: availableNow < 0 ? c.negative : c.text, marginTop: 4, fontVariant: ['tabular-nums'] }}>
          {availableNow < 0 ? '−' : ''}{money(Math.abs(availableNow))}
        </Text>
        <View style={{ marginTop: 10 }}>
          {(al?.lines ?? []).map((l) => {
            const color = l.key === 'bank' ? c.text : l.key === 'available' ? col.available : col[l.key as 'cards' | 'bills' | 'savings' | 'planned'];
            const minor = l.key === 'savings' ? -savingsLeftNow : l.key === 'available' ? availableNow : l.minor;
            const last = l.key === 'available';
            return (
              <View key={l.key}>
                <Pressable onPress={() => setOpen(open === l.key ? null : l.key)} accessibilityRole="button" accessibilityHint="Explains this line"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, borderTopWidth: last ? 1 : 0, borderTopColor: c.border }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
                  <Text style={[last ? type.bodyStrong : type.body, { color: c.text, flex: 1 }]}>{l.label}</Text>
                  <Text style={[last ? type.bodyStrong : type.body, { color: last && minor < 0 ? c.negative : c.text, fontVariant: ['tabular-nums'] }]}>
                    {minor < 0 ? '−' : ''}{money(Math.abs(minor))}
                  </Text>
                  <Icon name="chevron.right" size={11} color={c.textSubtle} />
                </Pressable>
                {open === l.key ? <LineDetail k={l.key} d={d} draft={draft} paused={paused} onAccounts={() => setAccountsOpen(true)} /> : null}
              </View>
            );
          })}
        </View>
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 8 }]}>Tap a line to see what’s in it and change it.</Text>
      </Card>
      <Breakdown d={d} open={accountsOpen} onClose={() => setAccountsOpen(false)} />
      <MoneyIn d={d} />

      {/* ---------- Each month ---------- */}
      <View style={{ marginTop: space.xl, marginBottom: space.sm }}>
        <SegmentedPill options={['This month', 'Next month'] as const} value={which} onChange={setWhich} />
      </View>
      {which === 'Next month' ? <NextMonthCard d={d} savingsMinor={draftSavings} /> : (
      <Card style={{ paddingVertical: 18 }}>
        {income > 0 ? (
          <>
            <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 }}>
              {segments.map((s) => <View key={s.key} style={{ flex: s.minor / whole, backgroundColor: s.color }} />)}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 10 }}>
              {segments.map((s) => (
                <View key={s.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: s.color }} />
                  <Text style={[type.footnote, { color: c.textMuted }]}>{s.label}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}
        <PlanRow label="Income" value={income} sign="+" onPress={() => router.push('/bills')} detail={plan?.income.map((i) => i.name).join(', ') || 'Add your pay below'} />
        <PlanRow label="Bills & subscriptions" value={bills} sign="−" onPress={() => router.push('/bills')} detail={`${(plan?.bills ?? []).filter((b) => b.kind === 'bill').length} recurring`} />
        {debt ? <PlanRow label="Debt payments" value={debt} sign="−" onPress={() => router.push('/bills')} /> : null}
        <PlanRow label="Budgets" value={budgets} sign="−" onPress={() => router.push('/budget')} detail={budgets ? 'Groceries, eating out and the rest' : 'Set amounts per category'} />
        <PlanRow label="Savings & goals" value={savings} sign="−" detail={`${goals.filter((g) => !paused.has(g.id) && (draft[g.id] ?? 0) > 0).length} goals`} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, marginTop: 4, borderTopWidth: 1, borderTopColor: c.border }}>
          <Text style={[type.bodyStrong, { color: c.text }]}>Free each month</Text>
          <Text style={[type.bodyStrong, { color: shown < 0 ? c.negative : c.positive, fontVariant: ['tabular-nums'] }]}>{shown < 0 ? '−' : ''}{money(Math.abs(shown))}</Text>
        </View>
        {free < 0 && income ? <Text style={[type.footnote, { color: c.negative, marginTop: 6 }]}>The plan uses more than comes in. Lower a savings amount or a budget.</Text> : null}
      </Card>
      )}

      {!income ? <PayForm /> : null}

      {/* ---------- Savings split across goals ---------- */}
      <SectionHeader title="Split your savings" action="New goal" onAction={() => router.push('/new-goal')} />
      <Card style={{ paddingVertical: 8 }}>
        {goals.length ? goals.map((g, i) => {
          const minor = draft[g.id] ?? 0;
          const isPaused = paused.has(g.id);
          return (
            <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 66, borderBottomWidth: i < goals.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: isPaused ? 0.5 : 1 }}>
              <CategoryIcon name={g.name} size={34} color={a.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{g.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{isPaused ? 'Paused' : `${money(g.currentMinor)} of ${money(g.targetMinor)}`}</Text>
              </View>
              <Stepper value={minor} disabled={isPaused} onChange={(v) => set(g.id, v)} label={g.name} />
            </View>
          );
        }) : (
          <Pressable onPress={() => router.push('/new-goal')} style={{ paddingVertical: 18 }} accessibilityRole="button">
            <Text style={[type.body, { color: a.accent }]}>Add a goal to start saving toward it</Text>
          </Pressable>
        )}
        {otherSavings ? <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 10 }]}>Plus {money(otherSavings)} a month in saving transfers.</Text> : null}
      </Card>
      {goals.length ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingHorizontal: 4 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Monthly savings</Text>
          <Text style={[type.footnote, { color: c.text, fontFamily: font.semibold }]}>{money(draftSavings)}{draftSavings !== originalSavings ? ` (was ${money(originalSavings)})` : ''}</Text>
        </View>
      ) : null}

      <View style={{ marginTop: space.lg, gap: 8 }}>
        <FormError message={error} />
        {saved && !dirty ? <Text style={[type.footnote, { color: c.positive, textAlign: 'center' }]}>Saved. Goals and what you can spend are updated.</Text> : null}
        {dirty ? <Button label="Save plan" accent={a.accent} loading={busy} onPress={save} /> : null}
        {dirty ? <Button label="Undo changes" variant="plain" accent={a.accent} onPress={() => setDraft(original)} /> : null}
      </View>
    </Screen>
  );
}

function PlanRow({ label, value, sign, detail, onPress }: { label: string; value: number; sign: '+' | '−'; detail?: string; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]}>{label}</Text>
        {detail ? <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{detail}</Text> : null}
      </View>
      <Text style={[type.body, { color: sign === '+' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{value ? `${sign}${money(value)}` : '—'}</Text>
      {onPress ? <Icon name="chevron.right" size={11} color={c.textSubtle} /> : <View style={{ width: 11 }} />}
    </Pressable>
  );
}

/** − amount + : tap to step by $25, or tap the amount to type one. */
export function Stepper({ value, onChange, disabled, label }: { value: number; onChange: (minor: number) => void; disabled?: boolean; label: string }) {
  const c = useColors();
  const a = useAccent();
  const [text, setText] = useState<string | null>(null);
  const btn = (icon: string, delta: number, name: string) => (
    <Pressable onPress={() => onChange(value + delta)} disabled={disabled || (delta < 0 && value <= 0)} accessibilityRole="button" accessibilityLabel={`${name} ${label}`}
      style={({ pressed }) => ({ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft, opacity: pressed ? 0.6 : 1 })}>
      <Text style={{ fontFamily: font.bold, fontSize: fs(18), color: a.accent, lineHeight: 20 }}>{icon}</Text>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {btn('−', -STEP, 'Less for')}
      <TextInput value={text ?? String(Math.round(value / 100))} editable={!disabled} keyboardType="number-pad" accessibilityLabel={`Monthly amount for ${label}`}
        onFocus={() => setText(String(Math.round(value / 100)))} onChangeText={setText}
        onBlur={() => { const n = toMinor(text ?? ''); if (n !== null) onChange(n); setText(null); }}
        style={{ width: 64, textAlign: 'center', fontFamily: font.bold, fontSize: fs(15), color: c.text, paddingVertical: 6, borderRadius: 10, backgroundColor: c.surface2, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}) }} />
      {btn('+', STEP, 'More for')}
    </View>
  );
}

/** With no pay known the plan has nothing to start from: add it right here. */
function PayForm() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [pay, setPay] = useState('');
  const [often, setOften] = useState('biweekly');
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        const start = next ?? todayIso();
        await api('/api/schedules', { body: { name: 'Pay', amount: String(toMinor(pay)! / 100), cadence: often, startDate: start, direction: 'inflow', ...(often === 'monthly' ? { dayOfMonth: Number(start.slice(8)) } : {}) } });
        await refresh();
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }
  return (
    <Card style={{ paddingVertical: space.lg, gap: space.md, marginTop: space.lg }}>
      <Text style={[type.headline, { color: c.text }]}>Your pay</Text>
      <Field label="Each payday, after tax" prefix="$" value={pay} onChangeText={setPay} keyboardType="decimal-pad" placeholder="1,800" />
      <ChipRow>{OFTEN.map(([label, v]) => <Chip key={v} section="home" label={label} selected={often === v} onPress={() => setOften(v)} />)}</ChipRow>
      <DatePicker label="Next payday" value={next} onChange={setNext} min={todayIso()} />
      <FormError message={error} />
      <Button label="Add pay" accent={a.accent} loading={busy} disabled={!toMinor(pay) || !next} onPress={save} />
    </Card>
  );
}

/**
 * What's in one line of the calculation, and where to change it. Money in your
 * accounts → which accounts count; cards → each card's statement and what's on
 * next month's bill; bills → the bills screen; savings → each goal; budgets → the
 * budget.
 */
function LineDetail({ k, d, draft, paused, onAccounts }: { k: string; d: Summary; draft: Record<string, number>; paused: Set<string>; onAccounts: () => void }) {
  const c = useColors();
  const a = useAccent();
  const link = (label: string, go: () => void) => (
    <Pressable onPress={go} accessibilityRole="button" hitSlop={6} style={{ alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 12, height: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: a.soft }}>
      <Text style={[type.label, { color: a.accent }]}>{label}</Text>
    </Pressable>
  );
  const sub = (label: string, minor: number, key: string) => (
    <View key={key} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text style={[type.footnote, { color: c.textMuted, flex: 1 }]} numberOfLines={1}>{label}</Text>
      <Text style={[type.footnote, { color: c.text, fontVariant: ['tabular-nums'] }]}>{money(minor)}</Text>
    </View>
  );
  const parts = d.home.parts ?? [];
  return (
    <View style={{ paddingLeft: 18, paddingBottom: 12 }}>
      <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>{EXPLAIN[k]}</Text>
      {k === 'bank' ? <>{parts.filter((p) => p.role === 'spending').map((p) => sub(p.name, p.minor, p.id))}{link('Choose accounts', onAccounts)}</> : null}
      {k === 'cards' ? (
        <>
          {parts.filter((p) => p.role === 'card').map((p) => {
            const cd = d.cardDetail?.find((x) => x.id === p.id);
            const rows: [string, string][] = [];
            // Three figures that are easy to mix up, kept apart.
            if (cd?.onItsWayMinor) rows.push([`Payment on its way (taken off here)`, `−${money(cd.onItsWayMinor)}`]);
            if (cd?.statementBalanceMinor !== null && cd?.statementBalanceMinor !== undefined) rows.push(['Last statement balance', money(cd.statementBalanceMinor)]);
            if (cd?.stillDueMinor !== null && cd?.stillDueMinor !== undefined) rows.push([`Still due${cd.dueDate ? ` by ${cd.dueDate.slice(5)}` : ''}`, money(cd.stillDueMinor)]);
            if (cd?.minimumMinor) rows.push(['Minimum payment', money(cd.minimumMinor)]);
            if (cd?.sinceStatementMinor !== null && cd?.sinceStatementMinor !== undefined) rows.push([`${cd.sinceStatementCount} purchase${cd.sinceStatementCount === 1 ? '' : 's'} since the statement`, money(cd.sinceStatementMinor)]);
            return (
              <View key={p.id} style={{ paddingVertical: 4 }}>
                {sub(`${p.name} · owed now${p.onItsWayMinor ? ', after the payment on its way' : ''}`, p.minor, `${p.id}-t`)}
                {rows.map(([l, v]) => (
                  <View key={l} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 12, marginTop: 2 }}>
                    <Text style={[type.footnote, { color: c.textMuted }]}>{l}</Text>
                    <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{v}</Text>
                  </View>
                ))}
                {cd?.statementDate ? link('See purchases since the statement', () => router.push({ pathname: '/', params: { view: 'activity', account: p.id, from: cd.statementDate! } })) : null}
              </View>
            );
          })}
          <Text style={[type.footnote, { color: c.textMuted, marginTop: 6 }]}>The amount owed comes from your bank, including purchases still pending. All of it is taken off here, so it isn’t taken off again next month.</Text>
          {link('Card due dates', () => router.push('/accounts'))}
        </>
      ) : null}
      {k === 'bills' ? <>{d.home.upcoming.filter((u) => !d.allowance?.payday || u.date < d.allowance.payday).slice(0, 6).map((u, i) => sub(`${u.name} · ${u.date.slice(5)}`, u.amountMinor, `${u.name}${i}`))}{link('Bills & due dates', () => router.push('/bills'))}</> : null}
      {k === 'savings' ? (
        <>
          {d.goals.filter((g) => !g.achieved && !paused.has(g.id) && (draft[g.id] ?? 0) > 0).map((g) => sub(g.name, Math.max(0, (draft[g.id] ?? 0) - Math.max(0, g.contributedThisMonthMinor ?? 0)), g.id))}
          <Text style={[type.footnote, { color: c.textMuted, marginTop: 4 }]}>Change the amounts under “Split your savings” below.</Text>
        </>
      ) : null}
      {k === 'planned' ? link('Change budgets', () => router.push('/budget')) : null}
    </View>
  );
}

/**
 * Next month, from what's scheduled in it: the paydays that fall in it, the bills
 * that fall in it, your budgets and your savings. Tap a line to see what's in it.
 */
function NextMonthCard({ d, savingsMinor }: { d: Summary; savingsMinor: number }) {
  const c = useColors();
  const a = useAccent();
  const [open, setOpen] = useState<string | null>(null);
  const nm = d.nextMonth;
  if (!nm) return <Card style={{ paddingVertical: 18 }}><Text style={[type.footnote, { color: c.textMuted }]}>Next month isn’t available yet.</Text></Card>;
  // Savings follow the split being edited below, so the number moves as you change it.
  const scheduledSaving = (nm.lines.find((l) => l.key === 'savings')?.items ?? []).filter((i) => i.date).reduce((t, i) => t + i.minor, 0);
  const lines = nm.lines.map((l) => l.key === 'savings' ? { ...l, minor: savingsMinor + scheduledSaving } : l);
  if (!lines.some((l) => l.key === 'savings') && savingsMinor > 0) lines.push({ key: 'savings', label: 'Savings and goals', minor: savingsMinor, items: [] });
  const income = lines.find((l) => l.key === 'income')?.minor ?? 0;
  const free = income - lines.filter((l) => l.key !== 'income').reduce((t, l) => t + l.minor, 0);
  const monthName = new Date(`${nm.month}-01T12:00:00Z`).toLocaleString('en', { month: 'long', timeZone: 'UTC' });
  return (
    <Card style={{ paddingVertical: 18 }}>
      <Text style={[type.footnote, { color: c.textMuted, marginBottom: 6 }]}>{monthName}: an estimate from your pay schedule, bills and plan. It doesn’t include money you already have.</Text>
      {lines.map((l) => (
        <View key={l.key}>
          <Pressable onPress={() => setOpen(open === l.key ? null : l.key)} accessibilityRole="button" accessibilityState={{ expanded: open === l.key }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: c.text }]}>{l.label}</Text>
              <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>
                {l.key === 'income' && !l.items.length ? 'No payday found for this month' : l.items.length ? `${l.items.length} item${l.items.length === 1 ? '' : 's'}` : ''}
              </Text>
            </View>
            <Text style={[type.body, { color: l.key === 'income' ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{l.key === 'income' ? '+' : '−'}{money(l.minor)}</Text>
            <View style={{ transform: [{ rotate: open === l.key ? '90deg' : '0deg' }] }}><Icon name="chevron.right" size={11} color={c.textSubtle} /></View>
          </Pressable>
          {open === l.key ? (
            <View style={{ paddingLeft: 12, paddingBottom: 8, gap: 4 }}>
              {l.items.map((i, n) => (
                <View key={`${i.name}${n}`} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={[type.footnote, { color: c.textMuted, flex: 1 }]} numberOfLines={1}>{i.name}{i.date ? ` · ${i.date.slice(5)}` : ''}{i.note ? ` · ${i.note}` : ''}</Text>
                  <Text style={[type.footnote, { color: c.textMuted, fontVariant: ['tabular-nums'] }]}>{money(i.minor)}</Text>
                </View>
              ))}
              {l.key === 'income' ? <Pressable onPress={() => router.push('/bills')} accessibilityRole="button"><Text style={[type.label, { color: a.accent, marginTop: 4 }]}>{l.items.length ? 'Change pay' : 'Add your payday'}</Text></Pressable> : null}
              {l.key === 'bills' ? <Pressable onPress={() => router.push('/bills')} accessibilityRole="button"><Text style={[type.label, { color: a.accent, marginTop: 4 }]}>Bills & recurring</Text></Pressable> : null}
              {l.key === 'budgets' ? <Pressable onPress={() => router.push('/budget')} accessibilityRole="button"><Text style={[type.label, { color: a.accent, marginTop: 4 }]}>Change budgets</Text></Pressable> : null}
            </View>
          ) : null}
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 14, marginTop: 4, borderTopWidth: 1, borderTopColor: c.border }}>
        <Text style={[type.bodyStrong, { color: c.text }]}>Expected to be free in {monthName}</Text>
        <Text style={[type.bodyStrong, { color: free < 0 ? c.negative : c.positive, fontVariant: ['tabular-nums'] }]}>{free < 0 ? '−' : ''}{money(Math.abs(free))}</Text>
      </View>
      {nm.missing.includes('payday') ? <Text style={[type.footnote, { color: c.warning, marginTop: 6 }]}>No pay is scheduled for {monthName}, so this can’t be worked out yet. Add your payday.</Text> : null}
      {nm.cardPaymentsMinor > 0 ? (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 8 }]}>Card payments of {money(nm.cardPaymentsMinor)} due in {monthName} aren’t taken off here. That money is already set aside in Available to spend.</Text>
      ) : null}
    </Card>
  );
}

/**
 * Money in this month: what has actually arrived and what's still expected, with
 * paydays and their deposits matched so nothing counts twice. Tap a deposit to
 * say what it is (pay, extra income, a refund, or a move between your accounts).
 */
function MoneyIn({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const m = d.incomeMonth;
  if (!m) return null;
  const received = m.receivedPayMinor + m.extraMinor;
  const nothing = !received && !m.upcomingMinor && !m.notSeen.length;
  const short = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const row = (key: string, name: string, sub: string, minor: number, tone: 'in' | 'expected' | 'muted', id?: string) => (
    <Pressable key={key} disabled={!id} onPress={() => id && router.push(`/txn/${id}`)} accessibilityRole={id ? 'button' : 'text'}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, opacity: pressed ? 0.6 : 1 })}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{name}</Text>
        <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{sub}</Text>
      </View>
      <Text style={[type.body, { color: tone === 'in' ? c.positive : tone === 'expected' ? c.textMuted : c.textMuted, fontVariant: ['tabular-nums'] }]}>{tone === 'in' ? '+' : ''}{money(minor)}</Text>
      {id ? <Icon name="chevron.right" size={11} color={c.textSubtle} /> : null}
    </Pressable>
  );
  return (
    <Card style={{ paddingVertical: 18, marginTop: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <Text style={[type.headline, { color: c.text }]}>Money in this month</Text>
        <Text style={[type.footnote, { color: c.textMuted }]}>{money(received)} so far</Text>
      </View>
      {nothing ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 8 }]}>Nothing has come in yet this month, and no payday is scheduled. Add your pay under Bills.</Text> : null}
      {m.receivedPay.length || m.extra.length ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 10, fontFamily: font.semibold }]}>ARRIVED</Text> : null}
      {m.receivedPay.map((x) => row(x.id, x.name, `Pay · ${short(x.date)}${x.forDate && x.forDate !== x.date ? ` (for the ${short(x.forDate)} payday)` : ''}`, x.amountMinor, 'in', x.id))}
      {m.extra.map((x) => row(x.id, x.name, `Extra income · ${short(x.date)}`, x.amountMinor, 'in', x.id))}
      {m.extra.length ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Not extra income? Tap it to say what it is.</Text> : null}
      {m.upcoming.length ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 10, fontFamily: font.semibold }]}>STILL EXPECTED · ESTIMATE</Text> : null}
      {m.upcoming.map((x, i) => row(`u${i}`, x.name, `Expected ${short(x.date)}`, x.amountMinor, 'expected'))}
      {m.notSeen.map((x, i) => (
        <Text key={`n${i}`} style={[type.footnote, { color: c.warning, marginTop: 8, lineHeight: 19 }]}>
          {x.name} was expected {short(x.date)} ({money(x.amountMinor)}) and hasn’t shown up yet, so it isn’t counted. If it came in under another name, tap that deposit and mark it as Pay.
        </Text>
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12, marginTop: 8, borderTopWidth: 1, borderTopColor: c.border }}>
        <Text style={[type.bodyStrong, { color: c.text }]}>This month, all in</Text>
        <Text style={[type.bodyStrong, { color: c.text, fontVariant: ['tabular-nums'] }]}>{money(m.projectedMinor)}</Text>
      </View>
      <Text style={[type.footnote, { color: c.textMuted, marginTop: 4, lineHeight: 18 }]}>
        {money(received)} arrived{m.upcomingMinor ? ` + ${money(m.upcomingMinor)} expected` : ''}. A payday counts once: when its deposit lands it moves from expected to arrived.
      </Text>
      {m.refundsMinor || m.transfersInMinor ? (
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 6, lineHeight: 18 }]}>
          Not counted as income: {[m.refundsMinor ? `${money(m.refundsMinor)} in refunds` : '', m.transfersInMinor ? `${money(m.transfersInMinor)} moved in from your own accounts` : ''].filter(Boolean).join(' and ')}.
        </Text>
      ) : null}
      {m.extra.length || m.receivedPay.length ? (
        <Pressable onPress={() => router.push('/transactions')} accessibilityRole="button"><Text style={[type.label, { color: a.accent, marginTop: 8 }]}>See all money in</Text></Pressable>
      ) : null}
    </Card>
  );
}
