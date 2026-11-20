import { DatePicker, todayIso } from '@/components/DatePicker';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { formatMoney } from '@/components/ui';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

const IDEAS = ['Emergency fund', 'Trip', 'New phone', 'Car', 'Home down payment', 'Pay off card'];
const WHEN: [string, number][] = [['6 months', 6], ['1 year', 12], ['2 years', 24], ['No date', 0]];
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** The first of the month `n` months from now, as YYYY-MM-01. */
const monthFromNow = (n: number) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const monthName = (iso: string) => MON[Number(iso.slice(5, 7)) - 1]!;

/** A new goal in one short sheet: what, how much, by when. What you've already saved is optional. */
export default function NewGoal() {
  const c = useColors();
  const a = c.section.goals;
  const { refresh } = useSummary();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('');
  const [by, setBy] = useState<string | null>(() => { const d = new Date(); d.setFullYear(d.getFullYear() + 1); return d.toISOString().slice(0, 10); });
  // Whole months from now to the date picked, at least one.
  const months = by ? Math.max(1, Math.round((new Date(`${by}T12:00:00`).getTime() - Date.now()) / (30.44 * 86_400_000))) : 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // When saving starts: now (null), or the first of a later month.
  const [starts, setStarts] = useState<string | null>(null);
  // Months of saving between the start and the date: a later start leaves fewer.
  const startGap = starts ? Math.max(0, Math.round((new Date(`${starts}T12:00:00`).getTime() - Date.now()) / (30.44 * 86_400_000))) : 0;
  const saving = by ? Math.max(1, months - startGap) : 0;

  const targetMinor = toMinor(target);
  const monthly = targetMinor && saving ? Math.max(0, targetMinor - (toMinor(saved) ?? 0)) / saving : null;

  async function create() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        await api('/api/mobile/goals', { body: { name: name.trim(), target: targetMinor! / 100, saved: (toMinor(saved) ?? 0) / 100, targetDate: by, ...(monthly ? { monthly: Math.ceil(monthly / 100) } : {}), ...(starts ? { startsOn: starts } : {}) } });
        await refresh();
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.back();
    } catch (e) { setError(e instanceof Error ? e.message : 'That could not be saved.'); }
    finally { setBusy(false); }
  }

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: space.xl, paddingBottom: space.sm }}>
        <Pressable onPress={() => router.back()} hitSlop={12}><Text style={[type.body, { color: a.accent }]}>Cancel</Text></Pressable>
        <Text style={[type.headline, { color: c.text }]}>New goal</Text>
        <View style={{ width: 52 }} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, gap: space.xl }}>
        <View style={{ gap: space.md }}>
          <Field section="goals" label="What are you saving for?" value={name} onChangeText={setName} placeholder="A trip to Japan" autoFocus />
          <ChipRow>{IDEAS.map((i) => <Chip section="goals" key={i} label={i} selected={name === i} onPress={() => setName(i)} />)}</ChipRow>
        </View>
        <Field section="goals" label="How much do you need?" prefix="$" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="4,000" />
        <View style={{ gap: 8 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>By when?</Text>
          <ChipRow>{WHEN.map(([label, m]) => {
            const d = new Date(); d.setMonth(d.getMonth() + m); const iso = m ? d.toISOString().slice(0, 10) : null;
            return <Chip section="goals" key={label} label={label} selected={by === iso} onPress={() => setBy(iso)} />;
          })}</ChipRow>
          <DatePicker label="Or pick a date" value={by} onChange={setBy} min={todayIso()} clearable placeholder="No date" />
        </View>
        <View style={{ gap: 8 }}>
          <Text style={[type.footnote, { color: c.textMuted }]}>Start saving</Text>
          <ChipRow>{([['This month', null], ['Next month', monthFromNow(1)], [monthName(monthFromNow(2)), monthFromNow(2)], [monthName(monthFromNow(3)), monthFromNow(3)]] as [string, string | null][]).map(([label, v]) => (
            <Chip section="goals" key={label} label={label} selected={starts === v} onPress={() => setStarts(v)} />
          ))}</ChipRow>
          <DatePicker label="Or pick a month" value={starts} onChange={(d) => setStarts(d && d.slice(0, 7) > todayIso().slice(0, 7) ? `${d.slice(0, 7)}-01` : null)} min={todayIso()} clearable placeholder="This month" />
        </View>
        <Field section="goals" label="Already saved (optional)" prefix="$" value={saved} onChangeText={setSaved} keyboardType="decimal-pad" placeholder="0" />
        {monthly ? (
          <View style={{ backgroundColor: a.soft, borderRadius: 14, padding: 14 }}>
            <Text style={[type.subhead, { color: c.text }]}>About <Text style={{ fontWeight: '700' }}>{formatMoney(Math.ceil(monthly / 100) * 100, { cents: false })} a month</Text>. {starts ? `It starts in ${monthName(starts)}, so nothing comes off this month’s plan.` : 'It’s added to your plan; change it any time.'}</Text>
          </View>
        ) : null}
        <FormError message={error} />
        <Button label="Create goal" accent={a.accent} loading={busy} disabled={!name.trim() || !targetMinor} onPress={create} />
      </ScrollView>
    </View>
  );
}
