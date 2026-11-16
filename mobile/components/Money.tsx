import { useCallback, useState } from 'react';
import { Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { api } from '@/lib/api';
import { getText, setText } from '@/lib/prefs';
import { PREVIEW } from '@/lib/session';
import { useSummary, type Summary } from '@/lib/summary';
import { Card, formatMoney } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { font, space, type, useColors } from '@/theme/tokens';

type Part = NonNullable<Summary['home']['parts']>[number];
const LABEL: Record<string, string> = { chequing: 'Chequing', savings: 'Savings', cash: 'Cash', investment: 'Investments', credit_card: 'Credit card' };

/** Count an account as spending money, or not. Saved, then the numbers refresh. */
async function setSpending(id: string, counts: boolean) {
  if (PREVIEW) return;
  await api(`/api/mobile/accounts/${id}`, { method: 'PATCH', body: { countsAsSpending: counts } });
}

/**
 * "How $X adds up": a sheet that slides up from Home. Each spending account with a
 * switch, what's owed on each card, the bills before payday, and the answer. One
 * short note at the bottom; nothing else.
 */
export function Breakdown({ d, open, onClose }: { d: Summary; open: boolean; onClose: () => void }) {
  const c = useColors();
  const a = c.section.home;
  const insets = useSafeAreaInsets();
  const { refresh } = useSummary();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [includeInv] = useIncludeInvestments();
  const parts = d.home.parts ?? [];
  // Spending accounts first; set-aside ones (switched off) after, so they can be turned on.
  const money = parts.filter((p) => p.role !== 'card' && p.type !== 'investment')
    .sort((x, y) => (x.role === y.role ? y.minor - x.minor : x.role === 'spending' ? -1 : 1))
    .filter((p) => p.minor !== 0);
  const cards = parts.filter((p) => p.role === 'card');
  const invested = parts.filter((p) => p.type === 'investment').reduce((t, p) => t + p.minor, 0);
  const bills = d.home.dueBeforePaydayMinor ?? 0;
  const safe = d.home.safeToSpendMinor;
  const pay = d.home.nextIncome;
  const flip = async (p: Part, on: boolean) => {
    setBusy(p.id); setError(null);
    try { await setSpending(p.id, on); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { setBusy(null); }
  };
  const row = { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.md, minHeight: 60, paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: c.border };
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable onPress={onClose} accessibilityLabel="Close" style={{ flex: 1, backgroundColor: 'rgba(10,30,20,0.28)' }} />
      <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 32, borderTopRightRadius: 32, paddingHorizontal: space.xl, paddingTop: 12, paddingBottom: Math.max(insets.bottom, space.xl), maxHeight: '88%' }}>
        <View style={{ width: 40, height: 5, borderRadius: 3, backgroundColor: c.border, alignSelf: 'center' }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: space.md, marginBottom: space.sm }}>
          <Text style={{ fontFamily: font.serifBold, fontSize: 22, color: c.text, flex: 1 }} accessibilityRole="header">How {formatMoney(Math.abs(safe), { cents: false })} adds up</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close"
            style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Icon name="xmark" size={16} color={c.text} />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false}>
          {money.map((p) => (
            <View key={p.id} style={row}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: font.semibold, fontSize: 16, color: p.role === 'spending' ? c.text : c.textMuted }} numberOfLines={1}>{p.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted }]}>{p.role === 'spending' ? 'Counts as spending money' : 'Set aside, not counted'}</Text>
              </View>
              <Text style={{ fontFamily: font.semibold, fontSize: 16, color: p.role === 'spending' ? c.text : c.textMuted, fontVariant: ['tabular-nums'] }}>{formatMoney(p.minor, { cents: false })}</Text>
              <Switch value={p.role === 'spending'} disabled={busy === p.id || PREVIEW} trackColor={{ true: a.accent, false: c.surface2 }} thumbColor="#ffffff" {...({ activeThumbColor: '#ffffff' } as object)}
                onValueChange={(v) => void flip(p, v)} accessibilityLabel={`Count ${p.name} as spending money`} />
            </View>
          ))}
          {cards.map((p) => <Line key={p.id} label={`Owed on ${p.name}`} minor={-p.minor} detail={cardDetail(p, d)} />)}
          <Line label={pay ? `Bills and saving before ${dayName(pay.date, d.today)}` : 'Bills still due this month'} minor={-bills} />
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 60 }}>
            <Text style={{ fontFamily: font.bold, fontSize: 17, color: c.text }}>{safe < 0 ? 'Short by' : 'You can spend'}</Text>
            <Text style={{ fontFamily: font.bold, fontSize: 17, color: safe < 0 ? c.negative : a.accent, fontVariant: ['tabular-nums'] }}>{formatMoney(Math.abs(safe), { cents: false })}</Text>
          </View>
          <View style={{ backgroundColor: c.bg, borderRadius: 18, padding: 14, marginTop: space.sm }}>
            <Text style={[type.footnote, { color: error ? c.negative : c.textMuted, lineHeight: 19 }]}>
              {error ?? (invested
                ? `Your ${formatMoney(invested, { cents: false })} in investments isn’t counted here${includeInv ? ', but it is in your total money' : ''}. `
                : '') + (error ? '' : 'Switch on any account you spend from day to day.')}
            </Text>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function dayName(iso: string, today: string) {
  const days = Math.round((new Date(`${iso}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
  return days < 7 ? DAY_NAMES[new Date(`${iso}T12:00:00Z`).getUTCDay()]! : 'payday';
}

/**
 * A card's whole balance is taken off, not just the bill that's due: purchases
 * made since the statement (and ones still pending) are spent too, and land on
 * next month's bill. Says so, with the split, when the statement is known.
 */
function cardDetail(p: Part, d: Summary): string {
  const card = d.home.cards?.find((x) => x.id === p.id);
  const statement = card?.statementMinor ?? null;
  if (statement === null || card?.paid) return 'Includes new purchases';
  const fresh = p.minor - statement;
  if (fresh <= 0) return `Your statement, due ${shortDate(card!.dueDate)}`;
  return `${formatMoney(statement, { cents: false })} bill + ${formatMoney(fresh, { cents: false })} for next month`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (iso: string) => { const t = new Date(`${iso}T12:00:00Z`); return `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`; };

function Line({ label, minor, detail }: { label: string; minor: number; detail?: string }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, minHeight: 60, paddingVertical: 8, borderBottomWidth: 0.5, borderBottomColor: c.border }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.textMuted }]} numberOfLines={1}>{label}</Text>
        {detail ? <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>{detail}</Text> : null}
      </View>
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
        <Switch value={include} onValueChange={setInclude} trackColor={{ true: c.section.home.accent, false: c.surface2 }} thumbColor="#ffffff" {...({ activeThumbColor: '#ffffff' } as object)} accessibilityLabel="Include investments in all your money" />
      </View>
    </Card>
  );
}
