import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, FormError } from '@/components/form';
import { Card, Loading, Screen, SectionHeader, formatMoney, useAccent } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { bankHistory, disconnectWith, setBankFlash, type BankHistory } from '@/lib/bank';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { font, fs, space, type, useColors } from '@/theme/tokens';

type Mode = 'keep' | 'remove' | 'select';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => { const d = new Date(`${iso}T12:00:00Z`); return `${MON[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`; };
const SHOWN = 300;

/**
 * Disconnecting a bank, and what happens to its history. Disconnecting and deleting
 * are different things, so the choice is explicit: keep every transaction (the
 * default), remove them all, or pick. Whatever is chosen, the bank's accounts stop
 * counting as money you have, since their balances will never update again.
 */
export default function DisconnectBank() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<BankHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('keep');
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  useEffect(() => {
    if (PREVIEW || !id) return;
    bankHistory(id).then((h) => { setData(h); setKeep(new Set(h.transactions.map((t) => t.id))); })
      .catch((e) => setError(e instanceof Error ? e.message : 'Couldn’t load this bank.'));
  }, [id]);

  const total = data?.transactions.length ?? 0;
  const keeping = mode === 'keep' ? total : mode === 'remove' ? 0 : keep.size;
  const removing = total - keeping;
  const name = data?.institution ?? 'this bank';
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.transactions ?? []).filter((t) => !needle || t.name.toLowerCase().includes(needle) || (t.category ?? '').toLowerCase().includes(needle));
  }, [data, q]);
  const acctName = new Map((data?.accounts ?? []).map((x) => [x.id, x.name]));

  async function go() {
    if (!data || sending.current) return;
    sending.current = true; setBusy(true); setError(null);
    try {
      const r = await disconnectWith(data.id, mode === 'select' ? { mode, keepIds: [...keep] } : { mode });
      setBankFlash(r.removed
        ? `${name} is disconnected. ${r.kept ? `${r.kept} transaction${r.kept === 1 ? '' : 's'} kept, ` : ''}${r.removed} removed.`
        : `${name} is disconnected. All ${r.kept} transactions are kept.`);
      void refresh();
      router.back();
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t disconnect. Nothing was changed.'); }
    finally { sending.current = false; setBusy(false); }
  }
  function confirm() {
    if (!removing) { void go(); return; }
    const title = `Remove ${removing} transaction${removing === 1 ? '' : 's'}?`;
    const body = 'They’ll leave your spending, budgets and reports for those months. Pockit keeps a record, so they can be restored if you change your mind, but they won’t show anywhere.';
    if (Platform.OS === 'web') { if (globalThis.confirm?.(`${title}\n\n${body}`)) void go(); return; }
    Alert.alert(title, body, [{ text: 'Cancel', style: 'cancel' }, { text: 'Remove', style: 'destructive', onPress: () => void go() }]);
  }

  if (!data) return <Screen section="more" title="Disconnect a bank" back><Loading error={error} /></Screen>;

  const option = (value: Mode, title: string, detail: string) => {
    const on = mode === value;
    return (
      <Pressable key={value} onPress={() => setMode(value)} accessibilityRole="radio" accessibilityState={{ checked: on }}
        style={{ flexDirection: 'row', gap: 12, padding: 16, borderRadius: 16, borderWidth: on ? 2 : StyleSheet.hairlineWidth, borderColor: on ? a.accent : c.border, backgroundColor: on ? a.soft : c.surface }}>
        <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? a.accent : c.border, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
          {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a.accent }} /> : null}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={[type.bodyStrong, { color: c.text }]}>{title}</Text>
          <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>{detail}</Text>
        </View>
      </Pressable>
    );
  };

  return (
    <Screen section="more" title={`Disconnect ${name}`} back>
      <View style={{ gap: space.lg }}>
        <Card style={{ paddingVertical: space.lg, gap: 8 }}>
          <Text style={[type.body, { color: c.text, lineHeight: 22 }]}>
            {name} will stop updating, and {data.accounts.length === 1 ? 'its account stops' : `its ${data.accounts.length} accounts stop`} counting as money you have.
          </Text>
          {data.accounts.map((x) => (
            <Text key={x.id} style={[type.footnote, { color: c.textMuted }]}>
              {x.name} · {x.count} transaction{x.count === 1 ? '' : 's'}{x.first && x.last ? ` · ${short(x.first)} to ${short(x.last)}` : ''}
            </Text>
          ))}
        </Card>

        <View style={{ gap: 10 }}>
          <SectionHeader title={`What happens to its ${total} transaction${total === 1 ? '' : 's'}?`} />
          {option('keep', 'Keep them', 'Your spending, budgets and reports for past months stay exactly as they are. You can still find these purchases in Activity.')}
          {option('remove', 'Remove them', 'They leave your records, and past months’ spending goes down by what they add up to.')}
          {option('select', 'Choose which to keep', 'Keep some and remove the rest. Useful when part of this bank’s history is already in Pockit another way.')}
        </View>

        {mode === 'select' ? (
          <View style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border }}>
              <Icon name="magnifyingglass" size={15} color={c.textMuted} />
              <TextInput value={q} onChangeText={setQ} placeholder="Search these transactions" placeholderTextColor={c.textSubtle} accessibilityLabel="Search these transactions"
                style={{ flex: 1, fontFamily: font.regular, fontSize: fs(15), color: c.text, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : {}) }} />
            </View>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Pressable onPress={() => setKeep((k) => new Set([...k, ...filtered.map((t) => t.id)]))} accessibilityRole="button" hitSlop={6}>
                <Text style={[type.label, { color: a.accent }]}>Keep {q ? 'these' : 'all'}</Text>
              </Pressable>
              <Pressable onPress={() => setKeep((k) => { const n = new Set(k); for (const t of filtered) n.delete(t.id); return n; })} accessibilityRole="button" hitSlop={6}>
                <Text style={[type.label, { color: a.accent }]}>Remove {q ? 'these' : 'all'}</Text>
              </Pressable>
            </View>
            <Card>
              {filtered.slice(0, SHOWN).map((t, i, all) => {
                const on = keep.has(t.id);
                return (
                  <Pressable key={t.id} onPress={() => setKeep((k) => { const n = new Set(k); if (on) n.delete(t.id); else n.add(t.id); return n; })}
                    accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={`${t.name}, ${formatMoney(t.amountMinor)}, ${on ? 'kept' : 'removed'}`}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderBottomWidth: i < all.length - 1 ? StyleSheet.hairlineWidth : 0, borderBottomColor: c.border }}>
                    <View style={{ width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? a.accent : 'transparent', borderWidth: on ? 0 : 2, borderColor: c.border }}>
                      {on ? <Icon name="checkmark" size={12} color="#fff" /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { color: on ? c.text : c.textMuted }]} numberOfLines={2}>{t.name}</Text>
                      <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={2}>{[short(t.date), t.category, data.accounts.length > 1 ? acctName.get(t.accountId) : null].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Text style={[type.body, { color: on ? c.text : c.textMuted, fontVariant: ['tabular-nums'], textDecorationLine: on ? 'none' : 'line-through' }]}>{formatMoney(t.amountMinor, { signed: t.amountMinor > 0 })}</Text>
                  </Pressable>
                );
              })}
              {!filtered.length ? <Text style={[type.footnote, { color: c.textMuted, paddingVertical: 14 }]}>Nothing matches that search.</Text> : null}
            </Card>
            {filtered.length > SHOWN ? <Text style={[type.footnote, { color: c.textMuted }]}>Showing {SHOWN} of {filtered.length}. Search to find others; “Keep” and “Remove” above apply to all {filtered.length}.</Text> : null}
          </View>
        ) : null}

        <View style={{ gap: 10 }}>
          <Text style={[type.footnote, { color: c.textMuted, textAlign: 'center' }]}>
            {removing === 0 ? `Keeping all ${total} transactions.` : keeping === 0 ? `Removing all ${total} transactions.` : `Keeping ${keeping}, removing ${removing}.`}
          </Text>
          <FormError message={error} />
          <Button label={removing ? `Disconnect and remove ${removing}` : 'Disconnect and keep history'} loading={busy} accent={removing ? c.negative : undefined} onPress={confirm} />
          <Button label="Cancel" variant="plain" disabled={busy} onPress={() => router.back()} />
        </View>
      </View>
    </Screen>
  );
}
