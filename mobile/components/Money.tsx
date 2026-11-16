import { useCallback, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import Animated, { FadeIn } from 'react-native-reanimated';
import { api } from '@/lib/api';
import { getText, setText } from '@/lib/prefs';
import { PREVIEW } from '@/lib/session';
import { useSummary, type Summary } from '@/lib/summary';
import { Card, formatMoney } from '@/components/ui';
import { space, type, useColors } from '@/theme/tokens';

type Part = NonNullable<Summary['home']['parts']>[number];
const LABEL: Record<string, string> = { chequing: 'Chequing', savings: 'Savings', cash: 'Cash', investment: 'Investments', credit_card: 'Credit card' };

/** Count an account as spending money, or not. Saved, then the numbers refresh. */
async function setSpending(id: string, counts: boolean) {
  if (PREVIEW) return;
  await api(`/api/mobile/accounts/${id}`, { method: 'PATCH', body: { countsAsSpending: counts } });
}

/**
 * "How this adds up": under the big number on Home. Every account in the sum, a
 * switch for whether each counts as spending money, what's owed on cards and the
 * bills before payday, ending in the number itself. Nothing hidden.
 */
export function Breakdown({ d }: { d: Summary }) {
  const c = useColors();
  const { refresh } = useSummary();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const parts = d.home.parts ?? [];
  const money = parts.filter((p) => p.role !== 'card' && p.type !== 'investment');
  const cards = parts.filter((p) => p.role === 'card');
  const bills = d.home.dueBeforePaydayMinor ?? 0;
  const flip = async (p: Part, on: boolean) => {
    setBusy(p.id); setError(null);
    try { await setSpending(p.id, on); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { setBusy(null); }
  };
  return (
    <Animated.View entering={FadeIn.duration(220)}>
      <Card style={{ marginTop: space.lg, paddingVertical: space.md }}>
        <Text style={[type.caption, { color: c.textSubtle, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase', paddingTop: 6 }]}>How this adds up</Text>
        {money.map((p) => (
          <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: c.border }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: p.role === 'spending' ? c.text : c.textMuted }]} numberOfLines={1}>{p.name}</Text>
              <Text style={[type.caption, { color: c.textMuted }]}>{LABEL[p.type] ?? p.type} · {p.role === 'spending' ? 'counts as spending money' : 'set aside, not counted'}</Text>
            </View>
            <Text style={[type.body, { color: p.role === 'spending' ? c.text : c.textMuted, fontVariant: ['tabular-nums'] }]}>{formatMoney(p.minor, { cents: false })}</Text>
            <Switch value={p.role === 'spending'} disabled={busy === p.id || PREVIEW} onValueChange={(v) => void flip(p, v)} accessibilityLabel={`Count ${p.name} as spending money`} />
          </View>
        ))}
        {cards.map((p) => <Line key={p.id} label={`Owed on ${p.name}`} minor={-p.minor} />)}
        {bills ? <Line label={d.home.nextIncome ? 'Bills before payday' : 'Bills still to pay this month'} minor={-bills} /> : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 12 }}>
          <Text style={[type.bodyStrong, { color: c.text }]}>Safe to spend</Text>
          <Text style={[type.bodyStrong, { color: d.home.safeToSpendMinor < 0 ? c.negative : c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(d.home.safeToSpendMinor, { cents: false })}</Text>
        </View>
      </Card>
      <Text style={[type.footnote, { color: error ? c.negative : c.textMuted, marginTop: space.sm, lineHeight: 20 }]}>
        {error ?? 'Turn on any account you spend from day to day. Savings you keep untouched can stay off. Card balances are taken off because they’re paid from your spending money.'}
      </Text>
    </Animated.View>
  );
}

function Line({ label, minor }: { label: string; minor: number }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: c.border }}>
      <Text style={[type.body, { color: c.textMuted, flex: 1 }]} numberOfLines={1}>{label}</Text>
      <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>{minor < 0 ? '−' : ''}{formatMoney(Math.abs(minor), { cents: false })}</Text>
    </View>
  );
}

/** Whether "All your money" includes investments. On unless turned off. */
export function useIncludeInvestments() {
  const [on, setOn] = useState(true);
  useFocusEffect(useCallback(() => { void getText('includeInvestments').then((v) => setOn(v !== '0')); }, []));
  const set = (v: boolean) => { setOn(v); void setText('includeInvestments', v ? '1' : '0'); };
  return [on, set] as const;
}

/** Everything you have: bank and cash accounts, plus investments if you want them in. Cards aren't taken off here. */
export function moneyTotals(parts: Part[], includeInvestments: boolean) {
  const bank = parts.filter((p) => p.role !== 'card' && p.type !== 'investment').reduce((t, p) => t + p.minor, 0);
  const invested = parts.filter((p) => p.type === 'investment').reduce((t, p) => t + p.minor, 0);
  return { bank, invested, total: bank + (includeInvestments ? invested : 0) };
}

/** "All your money" with a switch for investments: for the Accounts screen. */
export function AllYourMoney({ d }: { d: Summary }) {
  const c = useColors();
  const [include, setInclude] = useIncludeInvestments();
  const t = moneyTotals(d.home.parts ?? [], include);
  return (
    <Card style={{ paddingVertical: space.lg, gap: 4 }}>
      <Text style={[type.subhead, { color: c.textMuted }]}>All your money</Text>
      <Text style={[type.title2, { color: c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(t.total, { cents: false })}</Text>
      <Text style={[type.footnote, { color: c.textMuted }]}>
        {formatMoney(t.bank, { cents: false })} in the bank{t.invested ? ` · ${formatMoney(t.invested, { cents: false })} invested${include ? '' : ' (not counted)'}` : ''}
      </Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md }}>
        <Text style={[type.body, { color: c.text, flex: 1 }]}>Include investments</Text>
        <Switch value={include} onValueChange={setInclude} accessibilityLabel="Include investments in all your money" />
      </View>
    </Card>
  );
}
