import { useCallback, useEffect, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { CHOICES, TITLES, claimPendingBank, connectBank, decideReview, listConnections, removedList, restoreRemoved, syncBanks, takeBankFlash, waitForBank, type Connection, type RemovedBatch, type Review } from '@/lib/bank';
import { Alert, Platform, Pressable, Text, View } from 'react-native';
import { Button, Chip, ChipRow, Field, FormError, toMinor } from '@/components/form';
import { AllYourMoney } from '@/components/Money';
import { Card, EmptyCard, Loading, Row, Screen, SectionHeader, formatMoney } from '@/components/ui';
import { previewAccounts } from '@/data/preview';
import { api } from '@/lib/api';
import { PREVIEW } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { space, type, useColors } from '@/theme/tokens';

interface Past { id: string; name: string; type: string; count: number; first: string | null; last: string | null; why: string }
interface Account {
  id: string; name: string; type: string; currency: string;
  balanceMinor: number; balanceFormatted: string; normalBalance: 'debit' | 'credit';
  paymentDueDay?: number | null; fromBank?: boolean;
}

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** Your accounts, and the one number that matters most: what's in the everyday one now. */
const KIND: Record<string, string> = { chequing: 'Everyday', checking: 'Everyday', savings: 'Savings', credit: 'Credit card', credit_card: 'Credit card', investment: 'Investment', cash: 'Cash' };

export default function Accounts() {
  const c = useColors();
  const { refresh, data: summary } = useSummary();
  const [accounts, setAccounts] = useState<Account[] | null>(PREVIEW ? previewAccounts : null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dueFor, setDueFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'savings' | 'investment' | 'chequing' | 'credit_card' | 'cash'>('investment');
  const [newBalance, setNewBalance] = useState('');
  const [dueDay, setDueDay] = useState('');

  const [banks, setBanks] = useState<{ available: boolean; connections: Connection[]; reviews?: Review[]; toCheck?: number } | null>(PREVIEW ? { available: true, connections: [] } : null);
  const [bankBusy, setBankBusy] = useState<string | null>(null);
  const [past, setPast] = useState<Past[]>([]);
  const [removed, setRemoved] = useState<RemovedBatch[]>([]);
  const [restoring, setRestoring] = useState<string | null>(null);
  const deciding = useRef<string | null>(null);
  const [decidingId, setDecidingId] = useState<string | null>(null);

  const load = useCallback(() => {
    if (PREVIEW) return;
    api<{ accounts: Account[]; past?: Past[] }>('/api/mobile/balance').then((r) => { setAccounts(r.accounts); setPast(r.past ?? []); }).catch((e) => setError(e instanceof Error ? e.message : 'Couldn’t load your accounts.'));
    listConnections().then(setBanks).catch(() => setBanks({ available: false, connections: [] }));
    removedList().then((r) => setRemoved(r.removed)).catch(() => setRemoved([]));
  }, []);
  /** Bring back what was removed with a bank. Anything already back in Pockit is skipped, never doubled. */
  async function restore(r: RemovedBatch) {
    if (restoring) return;
    setRestoring(r.connectionId); setError(null); setNote(null);
    try {
      const done = await restoreRemoved(r.connectionId);
      setRemoved((xs) => xs.filter((x) => x.connectionId !== r.connectionId));
      setNote(`${done.restored} transaction${done.restored === 1 ? '' : 's'} restored${done.skipped ? `. ${done.skipped} were already back in Pockit, so they were skipped` : ''}.`);
      await refresh(); load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Couldn’t restore them. Nothing was changed.'); }
    finally { setRestoring(null); }
  }
  // Every time the screen is in front, so coming back from disconnecting or a review shows the result.
  useFocusEffect(useCallback(() => {
    load();
    const flash = takeBankFlash();
    if (flash) { setNote(flash); setError(null); }
  }, [load]));

  /**
   * "Is this the card you had before?", answered straight from the card: one
   * question, or a whole bank's accounts at once. One answer, however many taps.
   */
  async function answer(rs: Review[], decision: 'replace' | 'merge' | 'separate', key: string) {
    if (deciding.current) return;
    deciding.current = key; setDecidingId(`${key}:${decision}`); setError(null); setNote(null);
    let check = 0;
    try {
      for (const r of rs) {
        const done = await decideReview(r.id, decision);
        check += done.stillToCheck ?? 0;
        setBanks((b) => b ? { ...b, reviews: (b.reviews ?? []).filter((x) => x.id !== r.id) } : b);
      }
      setNote([decision === 'merge' ? 'Merged: one history, nothing counted twice.' : decision === 'replace' ? 'Done: the new card takes over.' : 'Added as separate accounts.',
        check ? `${check} close call${check === 1 ? '' : 's'} left to check below.` : ''].filter(Boolean).join(' '));
      await refresh(); load();
    } catch (e) { setError(e instanceof Error ? e.message : 'That didn’t save. Nothing was changed.'); load(); }
    finally { deciding.current = null; setDecidingId(null); }
  }
  const reviews = banks?.reviews ?? [];
  // A whole bank connected again is one question, not one per account.
  const again = reviews.filter((r) => r.kind !== 'replacement');
  const asked = again.length > 1 ? reviews.filter((r) => r.kind === 'replacement') : reviews;
  const label = (x: Review['newAccount']) => (x ? `${x.name}${x.mask && !x.name.includes(x.mask) ? ` ••${x.mask}` : ''}` : 'An account');
  // Back from the bank's page after the phone reloaded Pockit: finish what was started.
  useEffect(() => {
    const p = PREVIEW ? null : claimPendingBank();
    if (!p) return;
    void (async () => {
      try {
        const bank = await waitForBank(p, setBankBusy);
        setBankBusy(null);
        if (bank) { setNote(`${bank} is connected. Your transactions are coming in.`); await refresh(); load(); }
      } catch (e) { setBankBusy(null); setError(e instanceof Error ? e.message : 'Couldn’t connect your bank.'); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function connect() {
    if (PREVIEW) { setNote('In your own account this opens your bank’s secure sign-in.'); return; }
    setError(null); setNote(null);
    try {
      const bank = await connectBank(setBankBusy);
      setBankBusy(null);
      if (bank) { setNote(`${bank} is connected. Your transactions are coming in. If an account looks like one you had before, Pockit asks below.`); await refresh(); load(); }
      else setNote('Connection wasn’t finished. You can try again any time.');
    } catch (e) { setBankBusy(null); setError(e instanceof Error ? e.message : 'Couldn’t connect your bank.'); }
  }
  async function syncNow() {
    if (bankBusy) return;
    setError(null); setNote(null);
    if (PREVIEW) { setNote('Demo banks use sample data. Nothing was sent to a bank.'); return; }
    setBankBusy('Syncing…');
    try {
      const result = await syncBanks();
      await refresh(); load();
      const failed = result.synced.filter((b) => !b.ok).length;
      if (failed) setError(`${failed === 1 ? 'One bank couldn’t sync' : `${failed} banks couldn’t sync`}. Your last saved balances are still shown. Try again or reconnect the bank.`);
      else setNote(result.synced.length ? 'Up to date.' : 'No banks were synced.');
    } catch (e) { setError(e instanceof Error ? e.message : 'Sync failed.'); }
    finally { setBankBusy(null); }
  }
  async function signInAgain(b: Connection) {
    setError(null); setNote(null);
    try {
      const fixed = await connectBank(setBankBusy, b.id);
      setBankBusy(null);
      if (fixed) { setNote(`${b.institution ?? 'Your bank'} is working again.`); await refresh(); load(); }
      else setNote('Signing in wasn’t finished. You can try again any time.');
    } catch (e) { setBankBusy(null); setError(e instanceof Error ? e.message : 'Couldn’t reconnect your bank.'); }
  }
  /**
   * Tapping a bank: sign in again if it needs it, otherwise disconnect. Disconnecting
   * opens its own screen, which explains what happens to the bank's history and lets
   * the person keep it, remove it, or choose.
   */
  function manage(b: Connection) {
    if (bankBusy) return;
    const name = b.institution ?? 'this bank';
    const remove = () => router.push(`/bank-remove/${b.id}`);
    if (b.status !== 'reconnect') { remove(); return; }
    if (Platform.OS === 'web') {
      if (globalThis.confirm?.(`Sign in to ${name} again? (Cancel to see the option to disconnect it.)`)) void signInAgain(b); else remove();
      return;
    }
    Alert.alert(`${name} needs you to sign in again`, 'Your bank asked for your login again. Nothing is lost while it waits.', [
      { text: 'Sign in again', onPress: () => void signInAgain(b) },
      { text: 'Disconnect…', style: 'destructive', onPress: remove },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  async function saveDue() {
    setBusy(true); setError(null);
    try {
      if (!PREVIEW) { await api(`/api/mobile/accounts/${dueFor}`, { method: 'PATCH', body: { paymentDueDay: Number(dueDay) } }); await refresh(); load(); }
      setNote(`Saved. You’ll get a reminder before the ${ordinal(Number(dueDay))}.`); setDueFor(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be saved.'); }
    finally { setBusy(false); }
  }

  async function addAccount() {
    setBusy(true); setError(null); setNote(null);
    try {
      const minor = toMinor(newBalance);
      if (minor === null || !newName.trim()) throw new Error('Add a name and an amount.');
      if (!PREVIEW) { await api('/api/mobile/accounts', { body: { name: newName.trim(), type: newType, balance: minor / 100 } }); await refresh(); load(); }
      setNote(`${newName.trim()} added.`); setAdding(false); setNewName(''); setNewBalance('');
    } catch (e) { setError(e instanceof Error ? e.message : 'That couldn’t be added.'); }
    finally { setBusy(false); }
  }

  async function save() {
    setBusy(true); setError(null); setNote(null);
    try {
      if (!PREVIEW) { await api('/api/mobile/balance', { body: { amount: toMinor(amount)! / 100 } }); await refresh(); load(); }
      setNote(`Saved. Safe to spend now starts from ${formatMoney(toMinor(amount)!, { cents: false })}.`); setAmount('');
    } catch (e) { setError(e instanceof Error ? e.message : 'That could not be saved.'); }
    finally { setBusy(false); }
  }

  const bankLinked = Boolean(banks?.connections.length);
  return (
    <Screen section="more" title="Accounts" back>
      {!accounts ? <Loading error={error} /> : (
        <>
          {again.length > 1 ? (
            <Card style={{ paddingVertical: space.lg, gap: 10, marginBottom: space.lg }}>
              <Text style={[type.headline, { color: c.text }]}>These look like accounts you had before</Text>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>
                Same bank and history as accounts already in Pockit. What looks already recorded is left out of your totals until you choose.
              </Text>
              {again.map((r) => (
                <Pressable key={r.id} onPress={() => router.push(`/bank-review/${r.id}`)} accessibilityRole="button" accessibilityHint="Review this account"
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={[type.body, { color: c.text }]}>{label(r.newAccount)}</Text>
                    <Text style={[type.footnote, { color: c.textMuted }]}>{r.held ? `${r.held} already recorded` : 'No transactions in common yet'}</Text>
                  </View>
                  <Text style={[type.label, { color: c.section.home.accent }]}>Review</Text>
                </Pressable>
              ))}
              <Button label={`Merge all ${again.length}`} loading={decidingId === 'all:merge'} disabled={decidingId !== null} onPress={() => void answer(again, 'merge', 'all')} />
              <Button label="Keep them all separate" variant="secondary" loading={decidingId === 'all:separate'} disabled={decidingId !== null} onPress={() => void answer(again, 'separate', 'all')} />
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>{CHOICES[1]!.detail}</Text>
            </Card>
          ) : null}
          {asked.map((r) => (
            <Card key={r.id} style={{ paddingVertical: space.lg, gap: 10, marginBottom: space.lg }}>
              <Text style={[type.headline, { color: c.text }]}>{TITLES[r.kind]}</Text>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 19 }]}>
                {r.newAccount && r.existingAccount && label(r.newAccount) === label(r.existingAccount)
                  ? `You connected ${label(r.newAccount)} again.`
                  : `${label(r.newAccount)} looks like ${label(r.existingAccount)}.`}
                {r.held ? ` ${r.held} of its transactions look already recorded: they’re left out of your totals until you choose.` : ''}
              </Text>
              <Text style={[type.footnote, { color: c.textMuted }]}>{r.reasons.slice(0, 3).join(' · ')}</Text>
              {/* The likeliest answer first: a replacement card replaces; the same account reconnected merges. */}
              {(r.kind === 'replacement' ? CHOICES : [CHOICES[1]!, CHOICES[0]!, CHOICES[2]!]).map((o, i) => (
                <Button key={o.value} label={o.title} variant={i === 0 ? 'primary' : 'secondary'} loading={decidingId === `${r.id}:${o.value}`} disabled={decidingId !== null}
                  onPress={() => void answer([r], o.value, r.id)} />
              ))}
              <Button label="Review manually" variant="plain" disabled={decidingId !== null} onPress={() => router.push(`/bank-review/${r.id}`)} />
            </Card>
          ))}
          {banks?.toCheck ? (
            <Card style={{ marginBottom: space.lg }}>
              <Row icon="exclamationmark.circle" title={`${banks.toCheck} possible duplicate${banks.toCheck === 1 ? '' : 's'} to check`} detail="Left out of your totals until you say" value="Check" valueColor={c.section.home.accent} last onPress={() => router.push('/bank-review/check')} />
            </Card>
          ) : null}
          {summary?.home.parts?.length ? <View style={{ marginBottom: space.lg }}><AllYourMoney d={summary} /></View> : null}
          {accounts.length === 0 ? <EmptyCard title="No accounts yet" body="Add your everyday balance below, or connect a bank, to start tracking your money." /> : <Card>
            {accounts.map((acc, i) => (
              <Row key={acc.id} icon="building.columns" title={acc.name}
                detail={`${KIND[acc.type] ?? acc.type}${acc.type === 'credit_card' ? (acc.paymentDueDay ? ` · payment due on the ${ordinal(acc.paymentDueDay)}` : ' · tap to add the due day') : ` · ${acc.currency}`}${acc.normalBalance === 'credit' ? ' · owed' : ''}`}
                value={acc.balanceFormatted} valueColor={acc.normalBalance === 'credit' || acc.balanceMinor < 0 ? c.negative : c.text}
                last={i === accounts.length - 1}
                onPress={acc.type === 'credit_card' ? () => { setDueFor(dueFor === acc.id ? null : acc.id); setDueDay(acc.paymentDueDay ? String(acc.paymentDueDay) : ''); } : undefined} />
            ))}
          </Card>}
          {dueFor ? (
            <Card style={{ marginTop: space.md, paddingVertical: space.lg, gap: space.sm }}>
              <Text style={[type.headline, { color: c.text }]}>When is this card’s payment due?</Text>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20 }]}>The day of the month on your statement. Pockit reminds you 3 days before and on the day. If your bank shares statements, its date is used instead.</Text>
              <Field label="Day of the month" value={dueDay} onChangeText={(v) => setDueDay(v.replace(/[^0-9]/g, '').slice(0, 2))} keyboardType="number-pad" placeholder="e.g. 21" />
              <Button label="Save due day" loading={busy} disabled={!(Number(dueDay) >= 1 && Number(dueDay) <= 31)} onPress={() => void saveDue()} />
            </Card>
          ) : null}
          {adding ? (
            <Card style={{ marginTop: space.md, paddingVertical: space.lg, gap: space.sm }}>
              <Text style={[type.headline, { color: c.text }]}>Add an account</Text>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20 }]}>For money at a bank Pockit can’t connect to: a TFSA, an RRSP, a savings account, cash.</Text>
              <ChipRow>
                {([['investment', 'Investments'], ['savings', 'Savings'], ['chequing', 'Chequing'], ['cash', 'Cash'], ['credit_card', 'Credit card']] as const).map(([v, label]) => (
                  <Chip key={v} label={label} selected={newType === v} onPress={() => setNewType(v)} />
                ))}
              </ChipRow>
              <Field label="Name" value={newName} onChangeText={setNewName} placeholder={newType === 'investment' ? 'e.g. Wealthsimple TFSA' : 'e.g. Emergency fund'} />
              <Field label={newType === 'credit_card' ? 'Owed now' : 'In it now'} value={newBalance} onChangeText={setNewBalance} keyboardType="decimal-pad" placeholder="$0.00" />
              <Button label="Add account" loading={busy} disabled={!newName.trim() || toMinor(newBalance) === null} onPress={() => void addAccount()} />
            </Card>
          ) : (
            <Pressable onPress={() => setAdding(true)} accessibilityRole="button" hitSlop={8} style={{ marginTop: space.md, alignSelf: 'flex-start' }}>
              <Text style={[type.footnote, { color: c.section.home.accent, fontWeight: '600' }]}>+ Add an account (investments, savings, cash)</Text>
            </Pressable>
          )}
          <SectionHeader title="Connected banks" action={banks?.connections.length ? 'Sync now' : undefined} onAction={() => void syncNow()} />
          {banks?.connections.length ? (
            <Card>
              {banks.connections.map((b, i) => (
                <Row key={b.id} icon="building.columns" title={b.institution ?? 'Bank'}
                  detail={b.status === 'active' ? (b.lastSyncedAt ? `Synced ${new Date(b.lastSyncedAt).toLocaleString('en-CA', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Connected') : b.status === 'reconnect' ? 'Needs you to sign in again' : 'Couldn’t sync — try Sync now'}
                  value={b.status === 'reconnect' ? 'Sign in' : 'Manage'} valueColor={b.status === 'reconnect' ? c.negative : c.textMuted} last={i === banks.connections.length - 1} onPress={() => manage(b)} />
              ))}
            </Card>
          ) : (
            <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20, marginBottom: space.md }]}>
              {banks && !banks.available ? 'Bank connection is coming soon. For now, add purchases or import a statement.' : 'Connect your bank and your transactions and balances add themselves. You sign in on your bank’s secure page through Plaid — Pockit never sees your password, and can’t move money.'}
            </Text>
          )}
          {past.length ? (
            <>
              <SectionHeader title="Past accounts" />
              <Card>
                {past.map((p2, i) => (
                  <Row key={p2.id} icon="clock" title={p2.name} detail={`${p2.why} · ${p2.count} transaction${p2.count === 1 ? '' : 's'} kept`}
                    value="See" valueColor={c.textMuted} last={i === past.length - 1} onPress={() => router.push(`/(tabs)?view=activity&account=${p2.id}${p2.first ? `&from=${p2.first}` : ''}`)} />
                ))}
              </Card>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20, marginTop: 8 }]}>Their history still counts in past months. Their balances don’t count any more.</Text>
            </>
          ) : null}
          {removed.length ? (
            <>
              <SectionHeader title="Removed with a bank" />
              <Card>
                {removed.map((r, i) => (
                  <Row key={r.connectionId} icon="arrow.uturn.backward" title={r.institution ?? 'A bank'}
                    detail={`${r.count} transaction${r.count === 1 ? '' : 's'} removed ${r.on}`}
                    value={restoring === r.connectionId ? 'Restoring…' : 'Restore'} valueColor={c.section.home.accent} last={i === removed.length - 1}
                    onPress={restoring ? undefined : () => void restore(r)} />
                ))}
              </Card>
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20, marginTop: 8 }]}>Restoring puts them back in your history. Any that are already back (because you connected the bank again) are skipped.</Text>
            </>
          ) : null}
          {banks?.available ? (
            <View style={{ marginTop: space.md }}>
              <Button label={bankBusy ?? (banks.connections.length ? 'Connect another bank' : 'Connect a bank')} loading={Boolean(bankBusy)} onPress={() => void connect()} />
            </View>
          ) : null}
          {bankLinked ? (
            <View style={{ marginTop: space.md, gap: space.sm }}>
              <FormError message={error} />
              {note ? <Text style={[type.footnote, { color: c.positive }]}>{note}</Text> : null}
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20 }]}>Balances come from your bank and update every day, or when you tap Sync now.</Text>
            </View>
          ) : (
            <>
              {/* Typing a balance only makes sense without a bank: the next sync would overwrite it. */}
              <SectionHeader title="Everyday balance" />
              <Text style={[type.footnote, { color: c.textMuted, lineHeight: 20, marginBottom: space.md }]}>
                What’s in your chequing account right now. Pockit counts from here, so update it if the numbers ever drift from your bank.
              </Text>
              <View style={{ gap: space.md }}>
                <Field label="Balance right now" prefix="$" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="1,500" />
                <FormError message={error} />
                {note ? <Text style={[type.footnote, { color: c.positive }]}>{note}</Text> : null}
                <Button label="Update balance" loading={busy} disabled={toMinor(amount) === null} onPress={() => void save()} />
              </View>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
