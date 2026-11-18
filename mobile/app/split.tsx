import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Card, EmptyCard, formatMoney, Loading, Screen } from '@/components/ui';
import { CategoryIcon } from '@/components/CategoryIcon';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { previewTransactions } from '@/data/preview';
import { font, space, type, useColors, fs } from '@/theme/tokens';

interface Row { id: string; name: string; date: string; amountMinor: number; category: string | null; icon: string | null; split: { owedMinor: number } | null; move?: boolean }

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const daysAgo = (n: number) => { const d = new Date(Date.now() - n * 86_400_000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** Split a purchase: pick one from the last two months, then choose who's in on it. */
export default function SplitPick() {
  const c = useColors();
  const [rows, setRows] = useState<Row[] | null>(PREVIEW ? (previewTransactions as unknown as { transactions: Row[] }).transactions : null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => {
    if (PREVIEW) return;
    api<{ transactions: Row[] }>(`/api/mobile/transactions?from=${daysAgo(60)}&to=${daysAgo(0)}`)
      .then((r) => setRows(r.transactions)).catch((e) => setError(e instanceof Error ? e.message : 'Couldn’t load your purchases.'));
  }, []);
  const list = useMemo(() => (rows ?? []).filter((r) => r.amountMinor < 0 && !r.move && (!q || r.name.toLowerCase().includes(q.toLowerCase()))).slice(0, 60), [rows, q]);

  return (
    <Screen section="spending" title="Split a purchase" back>
      <TextInput value={q} onChangeText={setQ} placeholder="Search purchases" placeholderTextColor={c.textSubtle} accessibilityLabel="Search purchases"
        style={{ height: 44, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.surface, color: c.text, fontFamily: font.regular, fontSize: fs(16), marginBottom: space.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }} />
      {!rows ? <Loading error={error} /> : !list.length ? <EmptyCard title="No purchases found" body="Purchases from the last two months show here." /> : (
        <Card>
          {list.map((r, i) => (
            <Pressable key={r.id} onPress={() => router.push({ pathname: '/txn/[id]', params: { id: r.id, split: '1' } })} accessibilityRole="button"
              accessibilityLabel={`${r.name}, ${formatMoney(Math.abs(r.amountMinor))}, ${short(r.date)}${r.split ? ', already split' : ''}`}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, borderBottomWidth: i < list.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border, opacity: pressed ? 0.6 : 1 })}>
              <CategoryIcon name={r.category ?? r.name} size={34} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={[type.body, { color: c.text }]} numberOfLines={1}>{r.name}</Text>
                <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{short(r.date)}{r.split ? ' · split' : ''}</Text>
              </View>
              <Text style={[type.body, { color: c.text, fontVariant: ['tabular-nums'] }]}>{formatMoney(Math.abs(r.amountMinor))}</Text>
            </Pressable>
          ))}
        </Card>
      )}
    </Screen>
  );
}
