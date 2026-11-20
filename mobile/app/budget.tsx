import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, Switch, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { getPref, setPref } from '@/lib/prefs';
import { askForNotifications } from '@/lib/reminders';
import { Icon } from '@/components/Icon';
import { useTint } from '@/theme/palette';
import { Button, FormError, toMinor } from '@/components/form';
import { Card, Loading, ProgressBar, Screen, SectionHeader, Segmented, formatMoney, useAccent } from '@/components/ui';
import { Projection } from '@/components/Outlook';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { font, space, type, useColors, fs } from '@/theme/tokens';

/**
 * Budget that adapts to what you save.
 *
 *   expected pay − bills and debt − savings = everyday spending
 *
 * Everyday spending is split across your categories, following how you actually
 * spend when there's history, and a typical split when there isn't. Change the
 * savings target and the everyday budget moves with it, keeping your own split.
 * Goal contributions are part of the savings target, never extra.
 */

interface Line { id: string; name: string; icon: string | null; flexible: boolean; spentMinor: number; planMinor: number | null; carriedMinor: number; averageMinor: number; suggestedMinor: number | null }
interface Plan {
  incomeMinor: number; fixedMinor: number; billsMinor: number; debtMinor: number; savingsMinor: number; savingsTargetMinor: number | null; goalsMinor: number;
  unassignedSavingsMinor: number; goalsOverTargetMinor: number; flexibleMinor: number; shortfallMinor: number; basis: 'history' | 'typical'; incomeKnown: boolean;
  income: { name: string; monthlyMinor: number }[]; bills: { name: string; monthlyMinor: number; kind: string }[]; goals: { id: string; name: string; monthlyMinor: number }[];
}
interface SavingsPlan { startsOn: string | null; oneMonth: { month: string; minor: number } | null; paused: boolean }
interface Data { savings?: { usualMinor: number | null; thisMonthMinor: number | null; plan: SavingsPlan }; hasPlan: boolean; rollover: boolean; resetsOn: 'month' | 'payday'; payday: { name: string; period: string } | null; period: { start: string; end: string } | null; plan: Plan; categories: Line[] }

const money = (m: number) => formatMoney(m, { cents: false });
const STEP = 500;
/** Keep each category's share when the total changes (in $5 steps, exact total). */
function rescale(lines: { id: string; minor: number }[], total: number) {
  const was = lines.reduce((t, l) => t + l.minor, 0);
  if (!lines.length || was <= 0) return lines;
  const rows = lines.map((l) => ({ id: l.id, minor: Math.floor((Math.max(0, total) * l.minor) / was / STEP) * STEP }));
  const biggest = rows.reduce((a, b) => (b.minor > a.minor ? b : a), rows[0]!);
  biggest.minor += Math.max(0, total) - rows.reduce((t, r) => t + r.minor, 0);
  return rows;
}

const DEMO: Data = {
  hasPlan: true, rollover: true, resetsOn: 'month', payday: { name: 'Pay', period: 'biweekly' }, period: { start: '2026-11-01', end: '2026-11-30' },
  plan: { incomeMinor: 400_000, fixedMinor: 120_000, billsMinor: 100_000, debtMinor: 20_000, savingsMinor: 80_000, savingsTargetMinor: 80_000, goalsMinor: 60_000, unassignedSavingsMinor: 20_000, goalsOverTargetMinor: 0, flexibleMinor: 200_000, shortfallMinor: 0, basis: 'history', incomeKnown: true,
    income: [{ name: 'Pay', monthlyMinor: 400_000 }], bills: [{ name: 'Rent', monthlyMinor: 95_000, kind: 'bill' }, { name: 'Phone', monthlyMinor: 5_000, kind: 'bill' }, { name: 'Car loan', monthlyMinor: 20_000, kind: 'debt' }], goals: [{ id: 'g', name: 'Emergency fund', monthlyMinor: 60_000 }] },
  categories: [
    { id: '1', name: 'Food', icon: null, flexible: true, spentMinor: 48_210, planMinor: 70_000, carriedMinor: 0, averageMinor: 68_000, suggestedMinor: 70_000 },
    { id: '2', name: 'Transportation', icon: null, flexible: true, spentMinor: 18_900, planMinor: 32_000, carriedMinor: 0, averageMinor: 30_000, suggestedMinor: 32_000 },
    { id: '3', name: 'Shopping', icon: null, flexible: true, spentMinor: 21_000, planMinor: 30_000, carriedMinor: 0, averageMinor: 28_000, suggestedMinor: 30_000 },
    { id: '4', name: 'Entertainment', icon: null, flexible: true, spentMinor: 9_000, planMinor: 20_000, carriedMinor: 0, averageMinor: 15_000, suggestedMinor: 20_000 },
    { id: '5', name: 'Health', icon: null, flexible: true, spentMinor: 4_000, planMinor: 18_000, carriedMinor: 0, averageMinor: 12_000, suggestedMinor: 18_000 },
    { id: '6', name: 'Other', icon: null, flexible: true, spentMinor: 6_000, planMinor: 30_000, carriedMinor: 0, averageMinor: 20_000, suggestedMinor: 30_000 },
    { id: '7', name: 'Housing', icon: null, flexible: false, spentMinor: 95_000, planMinor: null, carriedMinor: 0, averageMinor: 95_000, suggestedMinor: null },
  ],
};

export default function Budget() {
  const c = useColors();
  const tint = useTint();
  const a = useAccent();
  const { refresh } = useSummary();
  const [data, setData] = useState<Data | null>(PREVIEW ? DEMO : null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [showFixed, setShowFixed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [manage, setManage] = useState<Line | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setData(await api<Data>('/api/mobile/budget')); setError(null); }
    catch { setError('Couldn’t load your budget. Check your connection and try again.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  if (!data) return <Screen section="spending" title="Budget" back><Loading error={error} /></Screen>;

  const { plan } = data;
  const lines = data.categories;
  const planned = lines.filter((l) => l.planMinor);
  const total = planned.reduce((s, l) => s + l.planMinor! + l.carriedMinor, 0);
  const spent = planned.reduce((s, l) => s + l.spentMinor, 0);
  const plannedFlexible = planned.filter((l) => l.flexible).reduce((s, l) => s + l.planMinor!, 0);
  const draftOf = (l: Line) => toMinor(draft[l.id] ?? '') ?? 0;
  const draftFlexible = lines.filter((l) => l.flexible).reduce((s, l) => s + draftOf(l), 0);
  const draftAll = lines.reduce((s, l) => s + draftOf(l), 0);

  function startEditing(useSuggestions: boolean) {
    setDraft(Object.fromEntries(lines.map((l) => {
      const v = useSuggestions && l.flexible ? l.suggestedMinor : l.planMinor;
      return [l.id, v ? String(v / 100) : ''];
    })));
    setEditing(true); setNote(null);
  }

  async function savePlan(next: { id: string; minor: number }[], extra: { savingsTarget?: number | null } = {}, message?: string) {
    setError(null);
    if (PREVIEW) {
      setData({ ...data!, hasPlan: true, categories: lines.map((l) => ({ ...l, planMinor: next.find((n) => n.id === l.id)?.minor || null })) });
      setEditing(false); if (message) setNote(message); return;
    }
    setSaving(true);
    try {
      await api('/api/mobile/budget', { method: 'POST', body: { lines: next.filter((n) => n.minor > 0).map((n) => ({ categoryId: n.id, amount: n.minor / 100 })), rollover: data!.rollover, resetsOn: data!.resetsOn, ...extra } });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setEditing(false); if (message) setNote(message);
      await load(); refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save. Check your connection and try again.'); }
    finally { setSaving(false); }
  }

  const useSuggested = () => void savePlan(lines.filter((l) => l.flexible && l.suggestedMinor).map((l) => ({ id: l.id, minor: l.suggestedMinor! })), {},
    `Budget set: ${money(plan.flexibleMinor)} across ${lines.filter((l) => l.flexible && l.suggestedMinor).length} categories.`);

  return (
    <Screen section="spending" title="Budget" back right={!editing && data.hasPlan ? <TextButton label="Edit" onPress={() => startEditing(false)} /> : undefined}>
      <MonthCard data={data} onSaved={async (target, flexible, before) => {
        // A new savings target: the everyday budget follows, keeping your own split.
        const ownSplit = planned.filter((l) => l.flexible).map((l) => ({ id: l.id, minor: l.planMinor! }));
        const fixedKept = planned.filter((l) => !l.flexible).map((l) => ({ id: l.id, minor: l.planMinor! }));
        const msg = flexible === before ? 'Savings target saved.' : `Savings target saved. Everyday spending ${flexible < before ? 'went down' : 'went up'} from ${money(before)} to ${money(flexible)}${ownSplit.length ? ', spread across your categories the way you had it' : ''}.`;
        await savePlan([...rescale(ownSplit, flexible), ...fixedKept], { savingsTarget: target === null ? null : target / 100 }, msg);
      }} />
      {data.savings?.usualMinor ? <SavingsTiming savings={data.savings} onChanged={load} /> : null}
      {note ? (
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginTop: space.md, padding: space.md, borderRadius: 14, backgroundColor: c.section.home.soft }}>
          <Icon name="checkmark" size={16} color={c.positive} />
          <Text style={[type.footnote, { color: c.text, flex: 1, lineHeight: 19 }]}>{note}</Text>
        </View>
      ) : null}

      {editing ? (
        <>
          <SectionHeader title="Amounts per category" />
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19, marginBottom: space.sm }]}>
            Leave a category blank to skip it. {plan.basis === 'history' ? 'Suggestions follow what you usually spend.' : 'Suggestions use a typical split until Pockit learns how you spend.'}
          </Text>
          <Card>
            {lines.filter((l) => l.flexible || showFixed).map((l, i, all) => (
              <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, borderBottomWidth: i < all.length - 1 ? 0.5 : 0, borderBottomColor: c.border }}>
                <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint(l.name) }} />
                <Pressable style={{ flex: 1 }} onPress={() => setManage(l)} accessibilityRole="button" accessibilityLabel={`${l.name}: rename or delete`}>
                  <Text style={[type.body, { color: c.text }]} numberOfLines={2}>{l.name}</Text>
                  <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={2}>
                    {l.averageMinor > 0 ? `Usually ${money(l.averageMinor)} a month` : l.spentMinor > 0 ? `${money(l.spentMinor)} so far` : l.flexible ? 'No spending yet' : 'Paid by your bills'}
                  </Text>
                </Pressable>
                {l.suggestedMinor && String(l.suggestedMinor / 100) !== (draft[l.id] ?? '') ? (
                  <Pressable onPress={() => setDraft({ ...draft, [l.id]: String(l.suggestedMinor! / 100) })} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Use suggested ${money(l.suggestedMinor)} for ${l.name}`}>
                    <Text style={[type.footnote, { color: a.accent }]}>{money(l.suggestedMinor)}</Text>
                  </Pressable>
                ) : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', width: 112, height: 42, borderRadius: 10, borderWidth: 1, borderColor: c.border, paddingHorizontal: 10, backgroundColor: c.bg }}>
                  <Text style={{ fontFamily: font.medium, color: c.textMuted }}>$</Text>
                  <TextInput accessibilityLabel={`${l.name} budget`} value={draft[l.id] ?? ''} onChangeText={(t) => setDraft({ ...draft, [l.id]: t.replace(/[^\d.]/g, '') })}
                    keyboardType="decimal-pad" placeholder="—" placeholderTextColor={c.textSubtle}
                    style={[{ flex: 1, minWidth: 50, height: 40, textAlign: 'right', fontFamily: font.medium, fontSize: fs(17), color: c.text, padding: 0 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]} />
                </View>
              </View>
            ))}
          </Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: space.md, gap: space.md }}>
            <Pressable onPress={() => setAdding(true)} accessibilityRole="button" hitSlop={8}><Text style={[type.subhead, { color: a.accent }]}>+ Add a category</Text></Pressable>
            <Pressable onPress={() => setShowFixed(!showFixed)} accessibilityRole="button" hitSlop={8}><Text style={[type.subhead, { color: a.accent }]}>{showFixed ? 'Hide bill categories' : 'Show bill categories'}</Text></Pressable>
          </View>
          <AssignBar assigned={draftFlexible} available={plan.flexibleMinor} extra={draftAll - draftFlexible} />

          <SectionHeader title="How it resets" />
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 0.5, borderBottomColor: c.border }}>
              <View style={{ flex: 1 }}>
                <Text style={[type.body, { color: c.text }]}>Carry leftovers over</Text>
                <Text style={[type.footnote, { color: c.textMuted, marginTop: 2, lineHeight: 18 }]}>Didn’t use it all? The rest adds to next period. Overspending never carries.</Text>
              </View>
              <Switch value={data.rollover} onValueChange={(v) => setData({ ...data, rollover: v })} trackColor={{ true: c.section.spending.accent }} accessibilityLabel="Carry leftovers over" />
            </View>
            <View style={{ paddingVertical: 12 }}>
              <Text style={[type.body, { color: c.text }]}>Starts fresh</Text>
              <View style={{ marginTop: 8 }}>
                <Segmented options={['On the 1st', 'On payday'] as const} value={data.resetsOn === 'payday' ? 'On payday' : 'On the 1st'}
                  onChange={(v) => setData({ ...data, resetsOn: v === 'On payday' ? 'payday' : 'month' })} />
              </View>
              {data.resetsOn === 'payday' && !data.payday ? (
                <Text style={[type.footnote, { color: c.warning, marginTop: 6 }]}>Add your pay under Bills first, so Pockit knows when payday is.</Text>
              ) : data.resetsOn === 'payday' ? (
                <Text style={[type.footnote, { color: c.textMuted, marginTop: 6 }]}>Follows your {data.payday!.period} pay: every budget restarts the day money comes in.</Text>
              ) : null}
            </View>
          </Card>
          <FormError message={error} />
          <View style={{ gap: space.sm, marginTop: space.lg }}>
            <Button label={saving ? 'Saving…' : 'Save budget'} disabled={saving} onPress={() => void savePlan(lines.map((l) => ({ id: l.id, minor: draftOf(l) })), {}, 'Budget saved.')} />
            <Button label="Cancel" variant="secondary" onPress={() => setEditing(false)} />
          </View>
        </>
      ) : !data.hasPlan ? (
        <>
          <SectionHeader title={plan.flexibleMinor > 0 ? 'A budget to start from' : 'Your budget'} />
          {plan.flexibleMinor > 0 ? (
            <Card>
              <Text style={[type.footnote, { color: c.textMuted, paddingTop: space.md, lineHeight: 19 }]}>
                {plan.basis === 'history' ? 'Split by how you’ve spent over the last few months.' : 'A typical split for now. It adjusts as Pockit sees how you spend.'}
              </Text>
              {lines.filter((l) => l.flexible && l.suggestedMinor).map((l, i, all) => (
                <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 12, borderBottomWidth: i < all.length - 1 ? 0.5 : 0, borderBottomColor: c.border }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint(l.name) }} />
                  <Text style={[type.body, { color: c.text, flex: 1 }]}>{l.name}</Text>
                  <Text style={[type.bodyStrong, { color: c.text }]}>{money(l.suggestedMinor!)}</Text>
                </View>
              ))}
            </Card>
          ) : (
            <Card><Text style={[type.body, { color: c.textMuted, paddingVertical: space.md, lineHeight: 22 }]}>
              {plan.incomeKnown ? 'Bills and savings use all of your expected pay, so there’s nothing left to split yet. Lower the savings target or review your bills.' : 'Add your pay and Pockit will work out what’s left for everyday spending and suggest a budget.'}
            </Text></Card>
          )}
          <FormError message={error} />
          <View style={{ gap: space.sm, marginTop: space.lg }}>
            {plan.flexibleMinor > 0 ? <Button label={saving ? 'Saving…' : 'Use this budget'} disabled={saving} onPress={useSuggested} /> : null}
            <Button label="Set amounts myself" variant="secondary" onPress={() => startEditing(plan.flexibleMinor > 0)} />
          </View>
        </>
      ) : (
        <>
          <SectionHeader title={data.resetsOn === 'payday' ? 'Until payday' : 'This month'} />
          <Card>
            <View style={{ paddingTop: space.md }}>
              <Text style={[type.subhead, { color: c.textMuted }]}>{total - spent >= 0 ? 'Left to spend' : 'Over budget'}</Text>
              <Text style={[type.largeTitle, { color: total - spent >= 0 ? c.text : c.negative }]}>{money(Math.abs(total - spent))}</Text>
              <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>{money(spent)} spent of {money(total)} planned</Text>
              <View style={{ marginTop: space.md, marginBottom: space.md }}><ProgressBar value={total ? spent / total : 0} height={10} /></View>
            </View>
            {planned.map((l) => {
              const cap = l.planMinor! + l.carriedMinor;
              const over = l.spentMinor > cap;
              return (
                <Pressable key={l.id} onPress={() => setManage(l)} accessibilityRole="button" accessibilityLabel={`${l.name}: ${money(l.spentMinor)} of ${money(cap)}`}
                  style={({ pressed }) => ({ paddingVertical: 12, borderTopWidth: 0.5, borderTopColor: c.border, opacity: pressed ? 0.7 : 1 })}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: tint(l.name) }} />
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { color: c.text }]}>{l.name}</Text>
                      <Text style={[type.footnote, { color: c.textMuted }]}>{money(l.spentMinor)} of {money(cap)}{l.carriedMinor ? ` · includes ${money(l.carriedMinor)} carried over` : ''}</Text>
                    </View>
                    <Text style={[type.subhead, { color: over ? c.negative : c.textMuted }]}>{over ? `${money(l.spentMinor - cap)} over` : `${money(cap - l.spentMinor)} left`}</Text>
                  </View>
                  <View style={{ marginTop: 8 }}><ProgressBar color={over ? c.negative : tint(l.name)} value={cap ? l.spentMinor / cap : 1} /></View>
                </Pressable>
              );
            })}
          </Card>
          <AssignBar assigned={plannedFlexible} available={plan.flexibleMinor} extra={0} quiet />
          <Projection />
          <AlertNudge />
        </>
      )}

      <ManageSheet line={manage} all={lines} onClose={() => setManage(null)} onDone={async (msg) => { setManage(null); setNote(msg); await load(); refresh(); }} />
      <AddSheet open={adding} onClose={() => setAdding(false)} onDone={async (name) => { setAdding(false); setNote(`Added ${name}. Give it an amount and save.`); await load(); }} />
    </Screen>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const nextMonthStart = (today: string) => { const d = new Date(`${today.slice(0, 7)}-01T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 10); };

/**
 * When saving happens: now, from next month, or from a date you pick; a different
 * amount for next month only; or paused. The plan uses what applies to each month.
 */
function SavingsTiming({ savings, onChanged }: { savings: NonNullable<Data['savings']>; onChanged: () => Promise<void> }) {
  const c = useColors();
  const a = useAccent();
  const today = todayIso();
  const next = nextMonthStart(today);
  const { plan, usualMinor } = savings;
  const [picking, setPicking] = useState(false);
  const [oneText, setOneText] = useState(plan.oneMonth ? String(plan.oneMonth.minor / 100) : '');
  const [busy, setBusy] = useState(false);
  const save = async (savingsPlan: Record<string, unknown>) => {
    setBusy(true);
    try { if (!PREVIEW) await api('/api/mobile/budget', { body: { lines: [], savingsPlan } }); void Haptics.selectionAsync(); await onChanged(); }
    finally { setBusy(false); }
  };
  const starts = plan.startsOn && plan.startsOn > today ? plan.startsOn : null;
  const status = plan.paused ? 'Paused: nothing is set aside until you resume.'
    : starts ? `Starts ${MONTHS[Number(starts.slice(5, 7)) - 1]} ${Number(starts.slice(8, 10))}: nothing set aside before then.`
    : `${money(usualMinor ?? 0)} a month, starting now.`;
  const nextLabel = MONTHS[Number(next.slice(5, 7)) - 1]!;
  const oneMinor = toMinor(oneText);
  return (
    <Card style={{ marginTop: space.md, paddingVertical: space.md, gap: space.sm }}>
      <Text style={[type.footnote, { color: c.textMuted, fontFamily: font.semibold, letterSpacing: 0.3 }]}>WHEN YOU SAVE</Text>
      <Text style={[type.body, { color: c.text }]}>{status}</Text>
      {plan.oneMonth && plan.oneMonth.month >= today.slice(0, 7) ? <Text style={[type.footnote, { color: c.textMuted }]}>{money(plan.oneMonth.minor)} in {MONTHS[Number(plan.oneMonth.month.slice(5, 7)) - 1]}, then back to {money(usualMinor ?? 0)}.</Text> : null}
      {!plan.paused ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Choice label="Start now" on={!starts} onPress={() => void save({ startsOn: null })} disabled={busy} />
          <Choice label={`From ${nextLabel} 1`} on={starts === next} onPress={() => void save({ startsOn: next })} disabled={busy} />
          <Choice label={starts && starts !== next ? `From ${MONTHS[Number(starts.slice(5, 7)) - 1]!.slice(0, 3)} ${Number(starts.slice(8, 10))}` : 'Pick a date'} on={Boolean(starts && starts !== next)} onPress={() => setPicking(!picking)} disabled={busy} />
        </View>
      ) : null}
      {picking ? <DatePicker label="Start saving on" value={starts} min={today} onChange={(d) => { if (d) { setPicking(false); void save({ startsOn: d }); } }} /> : null}
      {!plan.paused ? (
        <View style={{ gap: 6 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>A different amount in {nextLabel} only</Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', height: 44, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, backgroundColor: c.bg }}>
              <Text style={{ fontFamily: font.medium, color: c.textMuted }}>$</Text>
              <TextInput accessibilityLabel={`Savings in ${nextLabel}`} value={oneText} onChangeText={(t) => setOneText(t.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder={String((usualMinor ?? 0) / 100)} placeholderTextColor={c.textSubtle}
                style={[{ flex: 1, height: 42, marginLeft: 4, fontFamily: font.medium, color: c.text, padding: 0 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]} />
            </View>
            <Choice label="Set" on={false} disabled={busy || oneMinor === null} onPress={() => void save({ oneMonth: { month: next.slice(0, 7), amount: (oneMinor ?? 0) / 100 } })} />
            {plan.oneMonth ? <Choice label="Clear" on={false} disabled={busy} onPress={() => { setOneText(''); void save({ oneMonth: null }); }} /> : null}
          </View>
        </View>
      ) : null}
      <Pressable onPress={() => void save({ paused: !plan.paused })} disabled={busy} accessibilityRole="button" style={{ paddingVertical: 6 }}>
        <Text style={[type.subhead, { color: a.accent }]}>{plan.paused ? 'Resume saving' : 'Pause saving'}</Text>
      </Pressable>
    </Card>
  );
}

function Choice({ label, on, onPress, disabled }: { label: string; on: boolean; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  const a = useAccent();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ selected: on }}
      style={({ pressed }) => ({ paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: on ? a.accent : c.surface2, opacity: pressed || disabled ? 0.6 : 1 })}>
      <Text style={[type.label, { color: on ? c.bg : c.text }]}>{label}</Text>
    </Pressable>
  );
}

/** How the month adds up, and the savings target that drives it. */
function MonthCard({ data, onSaved }: { data: Data; onSaved: (targetMinor: number | null, flexibleMinor: number, beforeMinor: number) => Promise<void> }) {
  const c = useColors();
  const a = useAccent();
  const { plan } = data;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(plan.savingsTargetMinor !== null ? String(plan.savingsTargetMinor / 100) : String(plan.savingsMinor / 100));
  const [preview, setPreview] = useState<Plan | null>(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wanted = toMinor(text);

  // As you type a target, see what it does to everyday spending (nothing is saved yet).
  useEffect(() => {
    if (!open || wanted === null) { setPreview(null); return; }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (PREVIEW) {
        const savings = Math.max(wanted, plan.goalsMinor);
        const left = plan.incomeMinor - plan.fixedMinor - savings;
        setPreview({ ...plan, savingsTargetMinor: wanted, savingsMinor: savings, flexibleMinor: Math.max(0, left), shortfallMinor: Math.max(0, -left), unassignedSavingsMinor: Math.max(0, wanted - plan.goalsMinor), goalsOverTargetMinor: Math.max(0, plan.goalsMinor - wanted) });
        return;
      }
      api<Data>(`/api/mobile/budget?target=${wanted}`).then((r) => setPreview(r.plan)).catch(() => setPreview(null));
    }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [open, wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = preview ?? plan;
  const row = (label: string, value: string, sub?: string, strong = false) => (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8 }}>
      <View style={{ flex: 1 }}>
        <Text style={[strong ? type.bodyStrong : type.body, { color: c.text }]}>{label}</Text>
        {sub ? <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>{sub}</Text> : null}
      </View>
      <Text style={[strong ? type.title3 : type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>{value}</Text>
    </View>
  );

  return (
    <Card>
      <View style={{ paddingTop: space.md }}>
        <Text style={[type.footnote, { color: c.textMuted, fontFamily: font.semibold, letterSpacing: 0.3 }]}>HOW YOUR MONTH ADDS UP</Text>
      </View>
      {!plan.incomeKnown ? (
        <View style={{ paddingVertical: space.md, gap: space.md }}>
          <Text style={[type.body, { color: c.text, lineHeight: 22 }]}>Add your pay and Pockit will work out what’s left for everyday spending after bills and savings.</Text>
          <Button label="Add your pay" variant="secondary" onPress={() => router.push('/plan')} />
        </View>
      ) : (
        <>
          {row('Expected pay', money(plan.incomeMinor), plan.income.length ? `${plan.income.map((i) => i.name).join(', ')} · an estimate from your pay schedule` : undefined)}
          {row('Bills and fixed costs', `−${money(plan.fixedMinor)}`, plan.bills.length ? `${plan.bills.length} recurring ${plan.bills.length === 1 ? 'payment' : 'payments'}${plan.debtMinor ? `, including ${money(plan.debtMinor)} of debt` : ''}` : 'None added yet')}
          {row('Savings', `−${money(shown.savingsMinor)}`, savingsLine(shown))}
          <View style={{ height: 0.5, backgroundColor: c.border, marginVertical: 4 }} />
          {row('For everyday spending', money(shown.flexibleMinor), shown.shortfallMinor ? `Bills and savings are ${money(shown.shortfallMinor)} more than your pay` : 'Split across your categories below', true)}
        </>
      )}

      {plan.incomeKnown && open ? (
        <View style={{ paddingVertical: space.md, gap: space.sm, borderTopWidth: 0.5, borderTopColor: c.border }}>
          <Text style={[type.subhead, { color: c.text }]}>Save each month</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, backgroundColor: c.bg }}>
            <Text style={{ fontFamily: font.medium, color: c.textMuted, fontSize: fs(17) }}>$</Text>
            <TextInput accessibilityLabel="Monthly savings target" value={text} onChangeText={(t) => setText(t.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" autoFocus
              style={[{ flex: 1, height: 46, marginLeft: 4, fontFamily: font.medium, fontSize: fs(17), color: c.text, padding: 0 }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]} />
          </View>
          {preview && wanted !== null && preview.flexibleMinor !== plan.flexibleMinor ? (
            <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>
              Everyday spending would go from {money(plan.flexibleMinor)} to <Text style={{ color: c.text, fontFamily: font.semibold }}>{money(preview.flexibleMinor)}</Text> ({preview.flexibleMinor < plan.flexibleMinor ? '−' : '+'}{money(Math.abs(preview.flexibleMinor - plan.flexibleMinor))}).
            </Text>
          ) : null}
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>Money going to your goals counts toward this, so it’s never taken twice.</Text>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <View style={{ flex: 1 }}><Button label={busy ? 'Saving…' : 'Save target'} disabled={busy || wanted === null} onPress={async () => {
              setBusy(true);
              try { await onSaved(wanted, (preview ?? plan).flexibleMinor, plan.flexibleMinor); setOpen(false); } finally { setBusy(false); }
            }} /></View>
            <View style={{ flex: 1 }}><Button label="Cancel" variant="secondary" onPress={() => { setOpen(false); setPreview(null); }} /></View>
          </View>
        </View>
      ) : plan.incomeKnown ? (
        <Pressable onPress={() => setOpen(true)} accessibilityRole="button" style={{ paddingVertical: space.md, borderTopWidth: 0.5, borderTopColor: c.border }}>
          <Text style={[type.subhead, { color: a.accent }]}>{plan.savingsTargetMinor === null ? 'Set a savings target' : 'Change how much you save'}</Text>
        </Pressable>
      ) : null}
    </Card>
  );
}

function savingsLine(p: Plan) {
  if (p.savingsTargetMinor === null) return p.goalsMinor ? 'What your goals set aside each month' : 'No savings target yet';
  if (p.goalsOverTargetMinor) return `Your goals add up to ${money(p.goalsMinor)}, ${money(p.goalsOverTargetMinor)} more than your ${money(p.savingsTargetMinor)} target`;
  if (p.unassignedSavingsMinor && p.goalsMinor) return `Target ${money(p.savingsTargetMinor)}: ${money(p.goalsMinor)} to goals, ${money(p.unassignedSavingsMinor)} not given to a goal yet`;
  if (p.goalsMinor) return `Target ${money(p.savingsTargetMinor)}, all going to your goals`;
  return `Your target of ${money(p.savingsTargetMinor)} a month`;
}

/** What's been given to categories against what there is to give. */
function AssignBar({ assigned, available, extra, quiet = false }: { assigned: number; available: number; extra: number; quiet?: boolean }) {
  const c = useColors();
  const left = available - assigned;
  if (quiet && (available === 0 || Math.abs(left) < 100)) return null;
  return (
    <View style={{ marginTop: space.md, padding: space.md, borderRadius: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: left < 0 ? c.negative : c.border }}>
      <Text style={[type.subhead, { color: c.text }]}>
        {available === 0 ? `${money(assigned)} assigned` : left >= 0 ? `${money(assigned)} of ${money(available)} assigned · ${money(left)} left to assign` : `${money(-left)} more than your everyday spending`}
      </Text>
      {extra > 0 ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Plus {money(extra)} on bill categories, which your bills already cover.</Text> : null}
      {left < 0 ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Take some from another category, or save a little less.</Text> : null}
    </View>
  );
}

function TextButton({ label, onPress }: { label: string; onPress: () => void }) {
  const a = useAccent();
  return <Pressable onPress={onPress} hitSlop={12} accessibilityRole="button"><Text style={[type.bodyStrong, { color: a.accent }]}>{label}</Text></Pressable>;
}

function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const c = useColors();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: 'rgba(10,12,30,0.45)', justifyContent: 'center', padding: space.xl }} accessibilityLabel="Close">
        <Pressable onPress={() => {}} style={{ backgroundColor: c.surface, borderRadius: 24, padding: space.lg, gap: space.md, maxWidth: 440, width: '100%', alignSelf: 'center' }}>
          <Text style={[type.title3, { color: c.text }]}>{title}</Text>
          {children}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/** Rename a category, or delete it after choosing where its purchases go. */
function ManageSheet({ line, all, onClose, onDone }: { line: Line | null; all: Line[]; onClose: () => void; onDone: (msg: string) => Promise<void> }) {
  const c = useColors();
  const tint = useTint();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'menu' | 'delete'>('menu');
  const [moveTo, setMoveTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (line) { setName(line.name); setMode('menu'); setError(null); setMoveTo(all.find((l) => l.id !== line.id && l.flexible)?.id ?? null); } }, [line]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!line) return null;
  const others = all.filter((l) => l.id !== line.id);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true); setError(null);
    try { if (!PREVIEW) await fn(); await onDone(msg); } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work. Try again.'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} title={mode === 'delete' ? `Delete ${line.name}?` : line.name}>
      {mode === 'menu' ? (
        <>
          <Text style={[type.footnote, { color: c.textMuted }]}>Name</Text>
          <TextInput value={name} onChangeText={setName} maxLength={40} accessibilityLabel="Category name"
            style={[{ height: 48, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, fontFamily: font.medium, fontSize: fs(17), color: c.text, backgroundColor: c.bg }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]} />
          <FormError message={error} />
          <Button label={busy ? 'Saving…' : 'Save name'} disabled={busy || !name.trim() || name.trim() === line.name}
            onPress={() => void run(() => api(`/api/mobile/categories/${line.id}`, { method: 'PATCH', body: { name: name.trim() } }), `Renamed to ${name.trim()}.`)} />
          <Button label="Delete category" variant="secondary" onPress={() => setMode('delete')} />
        </>
      ) : (
        <>
          <Text style={[type.body, { color: c.text, lineHeight: 22 }]}>Your past purchases aren’t lost. They move to the category you pick, and {line.name} leaves your budget.</Text>
          <Text style={[type.footnote, { color: c.textMuted }]}>Move its purchases to</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {others.map((o) => (
              <Pressable key={o.id} onPress={() => setMoveTo(o.id)} accessibilityRole="button" accessibilityState={{ selected: moveTo === o.id }}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 36, borderRadius: 18, borderWidth: 1, borderColor: moveTo === o.id ? tint(o.name) : c.border, backgroundColor: moveTo === o.id ? c.bg : c.surface }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tint(o.name) }} />
                <Text style={[type.footnote, { color: c.text }]}>{o.name}</Text>
              </Pressable>
            ))}
          </View>
          <FormError message={error} />
          <Button label={busy ? 'Deleting…' : 'Delete and move purchases'} disabled={busy || !moveTo}
            onPress={() => void run(() => api(`/api/mobile/categories/${line.id}`, { method: 'DELETE', body: { moveTo } }), `${line.name} deleted. Its purchases are now in ${others.find((o) => o.id === moveTo)?.name}.`)} />
          <Button label="Keep it" variant="secondary" onPress={() => setMode('menu')} />
        </>
      )}
    </Sheet>
  );
}

function AddSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (name: string) => Promise<void> }) {
  const c = useColors();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(''); setError(null); } }, [open]);
  return (
    <Sheet open={open} onClose={onClose} title="Add a category">
      <TextInput value={name} onChangeText={setName} maxLength={40} placeholder="Pets, Gifts, Kids…" placeholderTextColor={c.textSubtle} accessibilityLabel="New category name" autoFocus
        style={[{ height: 48, borderRadius: 12, borderWidth: 1, borderColor: c.border, paddingHorizontal: 12, fontFamily: font.medium, fontSize: fs(17), color: c.text, backgroundColor: c.bg }, Platform.OS === 'web' && ({ outlineStyle: 'none' } as object)]} />
      <FormError message={error} />
      <Button label={busy ? 'Adding…' : 'Add'} disabled={busy || !name.trim()} onPress={async () => {
        setBusy(true); setError(null);
        try { if (!PREVIEW) await api('/api/mobile/categories', { body: { name: name.trim(), kind: 'expense' } }); await onDone(name.trim()); }
        catch (e) { setError(e instanceof Error ? e.message : 'That didn’t work. Try again.'); } finally { setBusy(false); }
      }} />
    </Sheet>
  );
}

/** Budgets work best with a heads-up before it's too late — offer it once, right here. */
function AlertNudge() {
  const a = useAccent();
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { void getPref('budgetAlerts').then(setOn); }, []);
  if (on !== false || Platform.OS === 'web') return null;
  return (
    <Pressable accessibilityRole="button" onPress={async () => { if (await askForNotifications()) { await setPref('budgetAlerts', true); setOn(true); } }}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: space.xl, opacity: pressed ? 0.6 : 1 })}>
      <Icon name="calendar.badge.clock" size={18} color={a.accent} />
      <Text style={[type.subhead, { color: a.accent, flex: 1 }]}>Alert me when a category hits 80%</Text>
    </Pressable>
  );
}
