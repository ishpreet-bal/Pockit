import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card, formatMoney, useAccent } from '@/components/ui';
import { api } from '@/lib/api';
import { useSummary, type Summary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const t = new Date(`${iso}T12:00:00Z`); return `${MONTHS[t.getUTCMonth()]} ${t.getUTCDate()}`; };
const money = (m: number) => formatMoney(m, { cents: m % 100 !== 0 });

/**
 * Card payments between your accounts, on Home while they need attention:
 * - on its way: left chequing, not posted on the card yet. The card still shows
 *   what the bank says; what you can spend doesn't take it off twice.
 * - needs a match: Pockit can't tell which card it paid, or the card side never
 *   arrived. One tap says which card, or that it wasn't a card payment.
 */
export function CardPayments({ d }: { d: Summary }) {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const items = d.cardPayments ?? [];
  if (!items.length) return null;
  const cards = d.cardDetail ?? [];
  async function answer(id: string, body: Record<string, unknown>) {
    setBusy(id); setError(null);
    try { await api(`/api/transactions/${id}`, { method: 'PATCH', body }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save.'); }
    finally { setBusy(null); }
  }
  return (
    <Card style={{ paddingVertical: 16, gap: 12 }}>
      <Text style={[type.headline, { color: c.text }]}>Card payments</Text>
      {items.map((p) => (
        <View key={p.transactionId} style={{ gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Text style={[type.body, { color: c.text }]}>{p.state === 'on-its-way' ? `On its way to ${p.card}` : p.card ? `Not on ${p.card} yet` : 'Which card did this pay?'}</Text>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 18 }]}>
                {p.state === 'on-its-way'
                  ? `Left ${p.from} ${short(p.date)}. The card shows it once its bank posts it, usually in 1 to 3 business days. It isn’t taken off what you can spend twice.`
                  : p.card
                    ? `Left ${p.from} ${short(p.date)}, and the card still hasn’t shown it. Check the card’s bank, or say it wasn’t a card payment.`
                    : `Left ${p.from} ${short(p.date)}. Pick the card so both balances are right.`}
              </Text>
            </View>
            <Text style={[type.bodyStrong, { color: c.text, fontVariant: ['tabular-nums'] }]}>{money(p.amountMinor)}</Text>
          </View>
          {p.state === 'needs-match' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {cards.map((card) => (
                <Pressable key={card.id} disabled={busy !== null} onPress={() => void answer(p.transactionId, { paysAccountId: card.id })} accessibilityRole="button" accessibilityLabel={`It paid ${card.name}`}
                  style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: a.soft }}>
                  <Text style={[type.label, { color: a.accent }]}>{card.name}</Text>
                </Pressable>
              ))}
              <Pressable disabled={busy !== null} onPress={() => void answer(p.transactionId, { notCardPayment: true })} accessibilityRole="button"
                style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, justifyContent: 'center', borderWidth: 1, borderColor: c.border }}>
                <Text style={[type.label, { color: c.textMuted }]}>Not a card payment</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ))}
      {error ? <Text accessibilityRole="alert" style={[type.footnote, { color: c.negative }]}>{error}</Text> : null}
      <View style={{ height: space.xs }} />
    </Card>
  );
}
