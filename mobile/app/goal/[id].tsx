import { useCallback, useEffect, useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '@/components/Text';
import { Icon } from '@/components/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useSharedValue, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { Card, EmptyCard, formatMoney, friendlyDate, Screen, SectionHeader, useAccent } from '@/components/ui';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { Stepper } from '../plan';
import { monthLabel } from '../(tabs)/goals';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { useTint } from '@/theme/palette';
import { font, space, type, useColors, fs } from '@/theme/tokens';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function Ring({ value, color, size = 140 }: { value: number; color: string; size?: number }) {
  const c = useColors();
  const r = size / 2 - 9, circ = 2 * Math.PI * r;
  const grow = useSharedValue(0);
  useEffect(() => { grow.value = withTiming(Math.min(1, value), { duration: 900, easing: Easing.out(Easing.cubic) }); }, [value]);
  const fill = useAnimatedProps(() => ({ strokeDasharray: `${circ * grow.value} ${circ}` }));
  return (
    <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
      <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.surface2} strokeWidth={11} fill="none" />
      <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={11} fill="none" strokeLinecap="round" animatedProps={fill} />
    </Svg>
  );
}

const money = (m: number) => formatMoney(m, { cents: false });
const longDate = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : null);
type G = NonNullable<ReturnType<typeof useSummary>['data']>['goals'][number];
interface Contribution { id: string; date: string; amountMinor: number; source: string; note: string | null }

/** One goal: progress, its monthly amount, one-off money in or out, its history, and edit / pause / delete. */
export default function Goal() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, refresh } = useSummary();
  const goal = data?.goals.find((g) => g.id === id);
  return (
    <Screen section="goals" title={goal?.name ?? 'Goal'} back>
      {goal ? <Body goal={goal} refresh={refresh} today={data!.today} /> : <EmptyCard title="Goal not found" body="It may have been deleted." />}
    </Screen>
  );
}

function Body({ goal, refresh, today }: { goal: G; refresh: () => Promise<void>; today: string }) {
  const c = useColors();
  const a = useAccent();
  const color = useTint()(goal.name);
  const [mode, setMode] = useState<'view' | 'add' | 'edit'>('view');
  const [out, setOut] = useState(false);
  const [had, setHad] = useState(false);
  const [entry, setEntry] = useState<Contribution | null>(null);
  const [amount, setAmount] = useState('');
  const [monthly, setMonthly] = useState(goal.plannedMinor ?? 0);
  const [name, setName] = useState(goal.name);
  const [target, setTarget] = useState(String(goal.targetMinor / 100 || ''));
  const [by, setBy] = useState<string | null>(goal.targetDate);
  const [history, setHistory] = useState<Contribution[] | null>(PREVIEW ? [] : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setMonthly(goal.plannedMinor ?? 0); }, [goal.plannedMinor]);

  const loadHistory = useCallback(async () => {
    if (PREVIEW) return;
    try { setHistory((await api<{ contributions: Contribution[] }>(`/api/mobile/goals/${goal.id}`)).contributions); } catch { setHistory([]); }
  }, [goal.id]);
  useEffect(() => { void loadHistory(); }, [loadHistory, goal.currentMinor]);

  const v = goal.targetMinor ? goal.currentMinor / goal.targetMinor : 0;
  const left = Math.max(0, goal.targetMinor - goal.currentMinor);
  const needed = goal.targetDate ? goal.neededMinor ?? null : null;
  const projectedMonths = monthly > 0 && left > 0 ? Math.ceil(left / monthly) : null;
  // A goal that starts later counts its months from the month before it starts.
  const from = goal.startsOn ? (() => { const d = new Date(`${goal.startsOn.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })() : today.slice(0, 7);
  const projected = projectedMonths ? (() => { const d = new Date(`${from}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + projectedMonths); return d.toISOString().slice(0, 7); })() : null;
  const nextMonthStart = (() => { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); })();

  async function patch(body: Record<string, unknown>, after?: () => void) {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) { await api(`/api/mobile/goals/${goal.id}`, { method: 'PATCH', body }); await refresh(); }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      after?.();
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }

  async function remove() {
    const go = async () => {
      if (!PREVIEW) { await api(`/api/mobile/goals/${goal.id}`, { method: 'DELETE' }); await refresh(); }
      router.back();
    };
    if (Platform.OS === 'web') { if (globalThis.confirm?.(`Delete “${goal.name}”? The money you saved isn’t touched.`)) await go(); return; }
    Alert.alert(`Delete “${goal.name}”?`, 'The money you’ve saved isn’t touched; only the goal is removed.', [
      { text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => void go() },
    ]);
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', marginTop: space.sm }}>
        <View style={{ alignItems: 'center', justifyContent: 'center' }}>
          <Ring value={v} color={color} />
          <View style={{ position: 'absolute', alignItems: 'center' }}>
            <Text style={{ fontFamily: font.bold, fontSize: fs(26), color: c.text }}>{goal.targetMinor ? `${Math.round(v * 100)}%` : '—'}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]}>{goal.achieved ? 'Reached' : goal.paused ? 'Paused' : 'saved'}</Text>
          </View>
        </View>
        <Text style={{ fontFamily: font.serifBold, fontSize: fs(30), color: c.text, marginTop: space.md }}>{money(goal.currentMinor)}</Text>
        <Text style={[type.subhead, { color: c.textMuted }]}>of {money(goal.targetMinor)}{goal.targetDate ? ` by ${longDate(goal.targetDate)}` : ''}</Text>
      </View>

      {/* Monthly amount: part of the plan */}
      {!goal.achieved ? (
        <Card style={{ paddingVertical: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <View style={{ flexGrow: 1, flexShrink: 1, minWidth: 140 }}>
              <Text style={[type.headline, { color: c.text }]}>Each month</Text>
              <Text style={[type.footnote, { color: c.textMuted }]}>
                {goal.paused ? 'Paused: nothing set aside' : projected ? `Done around ${monthLabel(projected)}` : left ? 'Set an amount to see when it’s done' : 'Reached'}
              </Text>
            </View>
            <Stepper value={monthly} onChange={setMonthly} disabled={goal.paused} label={goal.name} />
          </View>
          {needed && goal.targetDate && !goal.paused ? (
            <Text style={[type.footnote, { color: monthly >= needed ? c.positive : c.warning }]}>
              {monthly >= needed ? 'On pace for your date.' : `About ${money(needed)} a month would reach it by ${longDate(goal.targetDate)}.`}
            </Text>
          ) : null}
          {monthly !== (goal.plannedMinor ?? 0) ? (
            <Button label={`Save ${money(monthly)} a month`} accent={a.accent} loading={busy} onPress={() => patch({ monthly: monthly / 100 })} />
          ) : null}
          <Text style={[type.footnote, { color: c.textMuted }]}>{goal.startsOn ? `Starts ${monthLabel(goal.startsOn.slice(0, 7))}: nothing comes off your plan before then.` : 'Part of your monthly plan: it comes off what you can spend.'}</Text>
          {!goal.paused ? (
            <View style={{ gap: 6 }}>
              <Text style={[type.footnote, { color: c.textMuted }]}>Start saving</Text>
              <ChipRow>
                <Chip section="goals" label="Now" selected={!goal.startsOn} onPress={() => void patch({ startsOn: null })} />
                <Chip section="goals" label="Next month" selected={goal.startsOn === nextMonthStart} onPress={() => void patch({ startsOn: nextMonthStart })} />
              </ChipRow>
              <DatePicker label="Or pick a month" value={goal.startsOn ?? null} onChange={(d) => void patch({ startsOn: d ? `${d.slice(0, 7)}-01` : null })} min={todayIso()} clearable placeholder="Now" />
            </View>
          ) : null}
        </Card>
      ) : null}

      {/* One-time money in or out */}
      {mode === 'add' ? (
        <Card style={{ paddingVertical: space.lg, gap: space.md }}>
          <ChipRow>
            <Chip section="goals" label="Put money in" selected={!out} onPress={() => setOut(false)} />
            <Chip section="goals" label="Take money out" selected={out} onPress={() => setOut(true)} />
          </ChipRow>
          {!out ? <ChipRow>{[25, 50, 100, 250].map((n) => <Chip section="goals" key={n} label={`$${n}`} selected={amount === String(n)} onPress={() => setAmount(String(n))} />)}</ChipRow> : null}
          <Field section="goals" label="Amount" prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
          {!out ? (
            <Pressable onPress={() => setHad(!had)} accessibilityRole="checkbox" accessibilityState={{ checked: had }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: had ? a.accent : c.border, backgroundColor: had ? a.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {had ? <Text style={{ color: '#fff', fontFamily: font.bold, fontSize: fs(13) }}>✓</Text> : null}
              </View>
              <Text style={[type.footnote, { color: c.text, flex: 1 }]}>Money I already had (not this month’s saving)</Text>
            </Pressable>
          ) : null}
          <FormError message={error} />
          <Button label={toMinor(amount) ? `${out ? 'Take out' : 'Put in'} ${formatMoney(toMinor(amount)!)}` : out ? 'Take out' : 'Put in'} accent={a.accent} loading={busy} disabled={!toMinor(amount)}
            onPress={() => patch({ add: ((out ? -1 : 1) * toMinor(amount)!) / 100, ...(had && !out ? { alreadyHad: true } : {}) }, () => { setMode('view'); setAmount(''); setHad(false); })} />
          <Button label="Cancel" variant="plain" accent={a.accent} onPress={() => setMode('view')} />
        </Card>
      ) : mode === 'edit' ? (
        <Card style={{ paddingVertical: space.lg, gap: space.md }}>
          <Field section="goals" label="Name" value={name} onChangeText={setName} />
          <Field section="goals" label="Target" prefix="$" value={target} onChangeText={setTarget} keyboardType="decimal-pad" />
          <DatePicker label="Finish by" value={by} onChange={setBy} min={todayIso()} clearable placeholder="No date" />
          <FormError message={error} />
          <Button label="Save changes" accent={a.accent} loading={busy} disabled={!toMinor(target) || !name.trim()}
            onPress={() => patch({ name: name.trim(), target: toMinor(target)! / 100, targetDate: by }, () => setMode('view'))} />
          <Button label="Cancel" variant="plain" accent={a.accent} onPress={() => setMode('view')} />
        </Card>
      ) : (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[
            { label: 'Add', on: () => { setOut(false); setMode('add'); } },
            { label: 'Edit', on: () => setMode('edit') },
            { label: goal.paused ? 'Resume' : 'Pause', on: () => void patch({ paused: !goal.paused }) },
          ].map((b, i) => (
            <Pressable key={b.label} onPress={b.on} accessibilityRole="button"
              style={({ pressed }) => ({ flex: 1, minHeight: 48, paddingVertical: 4, paddingHorizontal: 8, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: i === 0 ? a.accent : c.surface, borderWidth: i === 0 ? 0 : StyleSheet.hairlineWidth, borderColor: c.border, opacity: pressed ? 0.8 : 1 })}>
              <Text style={[type.headline, { color: i === 0 ? '#fff' : c.text }]}>{b.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* History */}
      <View>
        <SectionHeader title="History" />
        <Card>
          {history === null ? <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Loading…</Text>
            : !history.length ? <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>No money in yet.</Text>
            : history.map((h, i) => (
              <Pressable key={h.id} onPress={() => setEntry(h)} accessibilityRole="button" accessibilityHint="Change or remove this entry"
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 54, borderBottomWidth: i < history.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
                <View style={{ flex: 1 }}>
                  <Text style={[type.body, { color: c.text }]}>{h.source === 'opening' ? 'Already had' : h.amountMinor >= 0 ? 'Put in' : 'Taken out'}</Text>
                  <Text style={[type.footnote, { color: c.textMuted }]}>{friendlyDate(h.date, today)}{h.note && h.note !== 'Already saved' ? ` · ${h.note}` : ''}</Text>
                </View>
                <Text style={[type.body, { color: h.amountMinor >= 0 ? c.positive : c.text, fontVariant: ['tabular-nums'] }]}>{h.amountMinor >= 0 ? '+' : '−'}{formatMoney(Math.abs(h.amountMinor))}</Text>
                <Icon name="chevron.right" size={11} color={c.textSubtle} />
              </Pressable>
            ))}
        </Card>
      </View>

      {entry ? <EntryEditor goalId={goal.id} entry={entry} onDone={async () => { setEntry(null); await refresh(); await loadHistory(); }} onCancel={() => setEntry(null)} /> : null}

      <Button label="Ask Pock about this goal" variant="plain" accent={a.accent} onPress={() => router.push({ pathname: '/pock', params: { goalId: goal.id, goalName: goal.name } })} />
      <Pressable onPress={remove} style={{ alignItems: 'center', padding: space.md }} accessibilityRole="button">
        <Text style={[type.subhead, { color: c.negative }]}>Delete goal</Text>
      </Pressable>
    </View>
  );
}

/** Change one history entry: its amount, date, or that it was money you already had; or remove it. */
function EntryEditor({ goalId, entry, onDone, onCancel }: { goalId: string; entry: Contribution; onDone: () => Promise<void>; onCancel: () => void }) {
  const c = useColors();
  const a = useAccent();
  const [amount, setAmount] = useState((Math.abs(entry.amountMinor) / 100).toFixed(2));
  const [date, setDate] = useState<string | null>(entry.date);
  const [had, setHad] = useState(entry.source === 'opening');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const sign = entry.amountMinor < 0 ? -1 : 1;
  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError(null);
    try { if (!PREVIEW) await fn(); await onDone(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onCancel}>
      <Pressable onPress={onCancel} style={{ flex: 1, backgroundColor: 'rgba(10,12,20,0.32)' }} accessibilityLabel="Close" />
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: space.xl, gap: space.md }}>
        <Text style={[type.title3, { color: c.text }]}>Change this entry</Text>
        <Field section="goals" label={sign < 0 ? 'Taken out' : 'Amount'} prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
        <DatePicker label="Date" value={date} onChange={setDate} max={todayIso()} />
        {sign > 0 ? (
          <Pressable onPress={() => setHad(!had)} accessibilityRole="checkbox" accessibilityState={{ checked: had }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: had ? a.accent : c.border, backgroundColor: had ? a.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
              {had ? <Text style={{ color: '#fff', fontFamily: font.bold, fontSize: fs(13) }}>✓</Text> : null}
            </View>
            <Text style={[type.footnote, { color: c.text, flex: 1 }]}>Money I already had (not this month’s saving)</Text>
          </Pressable>
        ) : null}
        <FormError message={error} />
        <Button label="Save" accent={a.accent} loading={busy} disabled={!toMinor(amount) || !date}
          onPress={() => void run(() => api(`/api/mobile/goals/${goalId}/contributions/${entry.id}`, { method: 'PATCH', body: { amount: (sign * toMinor(amount)!) / 100, date, alreadyHad: had } }))} />
        <Button label="Remove from history" variant="plain" accent={c.negative} onPress={() => void run(() => api(`/api/mobile/goals/${goalId}/contributions/${entry.id}`, { method: 'DELETE' }))} />
      </View>
    </Modal>
  );
}
