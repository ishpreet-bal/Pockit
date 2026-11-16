import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { Card, formatMoney, Row, Screen, SectionHeader, useAccent } from '@/components/ui';
import { DatePicker, todayIso } from '@/components/DatePicker';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

interface Schedule { id: string; name: string; amountMinor: string; cadence: string; direction: 'outflow' | 'inflow'; type?: string; startDate: string }

const OFTEN: [string, string][] = [['Every 2 weeks', 'biweekly'], ['Weekly', 'weekly'], ['Twice a month', 'semimonthly'], ['Monthly', 'monthly']];
const OFTEN_LABEL: Record<string, string> = Object.fromEntries(OFTEN.map(([l, v]) => [v, l.toLowerCase()]));
const SAVINGS = 'Savings';

/**
 * Your plan: what makes "safe to spend" yours. Your pay (how much, how often, the
 * next payday), how much you want to save each payday, and your bills. Saving is
 * set aside before the number is worked out, the same as a bill.
 */
export default function Plan() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [list, setList] = useState<Schedule[] | null>(PREVIEW ? [] : null);
  const [pay, setPay] = useState('');
  const [often, setOften] = useState('biweekly');
  const [next, setNext] = useState<string | null>(null);
  const [save, setSave] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const load = useCallback(async () => {
    if (PREVIEW) return;
    try { setList((await api<{ schedules: Schedule[] }>('/api/schedules')).schedules); } catch { setList([]); }
  }, []);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const pays = (list ?? []).filter((s) => s.direction === 'inflow');
  const savings = (list ?? []).filter((s) => s.direction === 'outflow' && s.name === SAVINGS);
  const bills = (list ?? []).filter((s) => s.direction === 'outflow' && s.name !== SAVINGS);
  const cadence = pays[0]?.cadence ?? often;

  async function remove(id: string) {
    if (!PREVIEW) { await api(`/api/schedules/${id}`, { method: 'DELETE' }); await Promise.all([load(), refresh()]); }
  }

  async function saveAll() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) {
        if (toMinor(pay)) {
          await api('/api/schedules', { body: { name: 'Pay', amount: String(toMinor(pay)! / 100), cadence: often, startDate: next ?? todayIso(), direction: 'inflow', ...(often === 'monthly' ? { dayOfMonth: Number((next ?? todayIso()).slice(8)) } : {}) } });
        }
        if (toMinor(save)) {
          const start = next ?? pays[0]?.startDate ?? todayIso();
          await api('/api/schedules', { body: { name: SAVINGS, amount: String(toMinor(save)! / 100), cadence: pays[0]?.cadence ?? often, startDate: start, direction: 'outflow', saving: true, ...((pays[0]?.cadence ?? often) === 'monthly' ? { dayOfMonth: Number(start.slice(8)) } : {}) } });
        }
        await Promise.all([load(), refresh()]);
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setPay(''); setSave(''); setDone(true);
    } catch (e) { setError(e instanceof Error ? e.message : 'That could not be saved.'); }
    finally { setBusy(false); }
  }

  const canSave = Boolean(toMinor(pay) && next) || Boolean(toMinor(save) && (pays.length || (toMinor(pay) && next)));

  return (
    <Screen section="home" title="Your plan" eyebrow="What makes “safe to spend” yours" back>
      <Text style={[type.subhead, { color: c.textMuted, lineHeight: 22 }]}>
        Pockit works out what you can spend from your pay, your bills and what you want to save. The more it knows, the more it’s yours.
      </Text>

      <SectionHeader title="1 · Your pay" />
      {pays.length ? (
        <Card>
          {pays.map((s, i) => (
            <Row key={s.id} icon="" title={s.name} detail={`${OFTEN_LABEL[s.cadence] ?? s.cadence} · from ${s.startDate}`} value={formatMoney(Number(s.amountMinor), { cents: false })}
              last={i === pays.length - 1} onPress={() => void remove(s.id)} />
          ))}
          <Text style={[type.footnote, { color: c.textMuted, paddingBottom: space.md }]}>Tap a pay to remove it.</Text>
        </Card>
      ) : (
        <Card style={{ paddingVertical: space.lg, gap: space.md }}>
          <Field label="How much lands in your account each payday?" prefix="$" value={pay} onChangeText={setPay} keyboardType="decimal-pad" placeholder="1,800" />
          <View style={{ gap: 8 }}>
            <Text style={[type.footnote, { color: c.textMuted }]}>How often?</Text>
            <ChipRow>{OFTEN.map(([label, v]) => <Chip key={v} section="home" label={label} selected={often === v} onPress={() => setOften(v)} />)}</ChipRow>
          </View>
          <DatePicker label="Your next payday" value={next} onChange={setNext} min={todayIso()} />
        </Card>
      )}

      <SectionHeader title="2 · Save each payday" />
      {savings.length ? (
        <Card>
          {savings.map((s, i) => (
            <Row key={s.id} icon="" title="Saving" detail={`${OFTEN_LABEL[s.cadence] ?? s.cadence} · set aside before you spend`} value={formatMoney(Number(s.amountMinor), { cents: false })}
              last={i === savings.length - 1} onPress={() => void remove(s.id)} />
          ))}
          <Text style={[type.footnote, { color: c.textMuted, paddingBottom: space.md }]}>Tap to remove it.</Text>
        </Card>
      ) : (
        <Card style={{ paddingVertical: space.lg, gap: space.md }}>
          <Field label="How much do you want to put away each payday?" prefix="$" value={save} onChangeText={setSave} keyboardType="decimal-pad" placeholder="200" />
          <ChipRow>{[50, 100, 200, 300].map((n) => <Chip key={n} section="home" label={`$${n}`} selected={save === String(n)} onPress={() => setSave(String(n))} />)}</ChipRow>
          <Text style={[type.footnote, { color: c.textMuted }]}>Taken off what’s safe to spend, {OFTEN_LABEL[cadence] ?? 'each payday'}, like a bill to yourself.</Text>
        </Card>
      )}

      {!pays.length || !savings.length ? (
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          <FormError message={error} />
          {done ? <Text style={[type.footnote, { color: c.positive }]}>Saved. Your Home number now uses it.</Text> : null}
          <Button label="Save my plan" accent={a.accent} loading={busy} disabled={!canSave} onPress={saveAll} />
        </View>
      ) : null}

      <SectionHeader title="3 · Your bills" action="Edit" onAction={() => router.push('/bills')} />
      <Card>
        {bills.length ? bills.slice(0, 5).map((s, i) => (
          <Row key={s.id} icon="" title={s.name} detail={OFTEN_LABEL[s.cadence] ?? s.cadence} value={formatMoney(Number(s.amountMinor), { cents: false })} last={i === Math.min(bills.length, 5) - 1 && bills.length <= 5} onPress={() => router.push('/bills')} />
        )) : <Row icon="" title="Add your bills" detail="Rent, phone, subscriptions" value="›" last onPress={() => router.push('/bills')} />}
        {bills.length > 5 ? <Row icon="" title={`${bills.length - 5} more`} value="›" last onPress={() => router.push('/bills')} /> : null}
      </Card>

      <SectionHeader title="4 · Spending limits (optional)" />
      <Card>
        <Row icon="" title="Budget by category" detail="Groceries, eating out, gas…" value="›" last onPress={() => router.push('/budget')} />
      </Card>
      <Pressable onPress={() => router.back()} style={{ alignItems: 'center', padding: space.xl }} accessibilityRole="button">
        <Text style={[type.headline, { color: a.accent }]}>Done</Text>
      </Pressable>
    </Screen>
  );
}
