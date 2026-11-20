import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from '@/components/Text';
import { router } from 'expo-router';
import { Button, Field, FormError, toMinor } from '@/components/form';
import { Card, useAccent } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { api } from '@/lib/api';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

/** Until a balance is known there's nothing to work from: ask for the everyday account's. */
export function BalanceCard() {
  const c = useColors();
  const a = useAccent();
  const { refresh } = useSummary();
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true); setError(null);
    try { await api('/api/mobile/balance', { body: { amount: toMinor(amount)! / 100 } }); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'That could not be saved.'); }
    finally { setBusy(false); }
  }
  return (
    <Card style={{ paddingVertical: space.lg, gap: space.md, marginTop: space.xl, borderColor: a.accent }}>
      <Text style={[type.headline, { color: c.text }]}>What’s in your everyday account?</Text>
      <Text style={[type.footnote, { color: c.textMuted, marginTop: -6, lineHeight: 18 }]}>Pockit works out what’s safe to spend from this, after your bills.</Text>
      <Field label="Balance right now" prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="1,500" />
      <FormError message={error} />
      <Button label="Save" loading={busy} disabled={toMinor(amount) === null} onPress={save} />
    </Card>
  );
}

/** The easiest way to keep Pockit right: let the bank fill it in. */
export function ConnectBankCard() {
  const c = useColors();
  const a = useAccent();
  return (
    <Pressable onPress={() => router.push('/accounts')} accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: space.xl, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: a.accent, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="building.columns" size={20} color={a.accent} />
      <View style={{ flex: 1 }}>
        <Text style={[type.headline, { color: c.text }]}>Connect your bank</Text>
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Transactions and balances add themselves. Secure, read-only.</Text>
      </View>
      <Icon name="chevron.right" size={14} color={c.textSubtle} />
    </Pressable>
  );
}
