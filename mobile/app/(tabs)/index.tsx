import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Field, FormError, toMinor } from '@/components/form';
import { api } from '@/lib/api';
import { router } from 'expo-router';
import { Card, Loading, formatMoney, PreviewBadge, Screen, Shortcuts, StaleNote, useAccent } from '@/components/ui';
import { useToolTint } from '@/theme/palette';
import { PockMark } from '@/components/Pock';
import { Icon } from '@/components/Icon';
import { TourTarget, useTour } from '@/lib/tour';
import { GuestBanner, SampleDataBanner } from '@/components/GuestBanner';
import { Breakdown, moneyTotals, useIncludeInvestments } from '@/components/Money';
import { useSession, PREVIEW } from '@/lib/session';
import { pendingBank, resumeClaimed } from '@/lib/bank';
import { useSummary, type Summary } from '@/lib/summary';
import { font, space, type, useColors, useIsDark } from '@/theme/tokens';

/** Home: one number (what you can spend), three lines of what's coming up, and Pock. Everything else is in Me. */
// Once per app launch at most, so dismissing it never brings it straight back.
let tourOffered = false;

export default function Home() {
  const { me, demo } = useSession();
  const tour = useTour();
  const { data, error, refreshing, refresh } = useSummary();
  // The walkthrough opens by itself the first time: after setup, or when someone
  // starts the demo. Skipping it counts as seeing it. It waits for the page to have
  // its numbers, so it never talks over a loading screen.
  useEffect(() => {
    if (tourOffered || !me || !data) return;
    if (demo || me.tourDone === false) {
      tourOffered = true;
      const t = setTimeout(() => tour.offer(), 900);
      return () => clearTimeout(t);
    }
  }, [me, demo, data]);
  // A bank connection was started and Pockit reloaded while they were at the bank
  // (phones do this): go back to Accounts, which finishes it.
  useEffect(() => {
    if (!me || me.guest || !pendingBank()) return;
    // If Accounts is already open (it was the page that reloaded), it takes it from here.
    const t = setTimeout(() => { if (!resumeClaimed()) router.push('/accounts'); }, 500);
    return () => clearTimeout(t);
  }, [me]);
  const first = me?.name?.split(' ')[0];
  return (
    <Screen section="home" small title={first ? `Hi ${first}` : 'Hi there'} eyebrow={data?.space?.shared ? `${data.space.name} · shared` : undefined} right={<ProfileButton initial={first?.[0]} />} onRefresh={refresh} refreshing={refreshing}>
      {PREVIEW ? <PreviewBadge /> : null}
      <GuestBanner />
      <SampleDataBanner onCleared={refresh} />
      <StaleNote message={data ? error : null} />
      {data ? <Body d={data} /> : <Loading error={error} />}
    </Screen>
  );
}


const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const at = (iso: string) => new Date(`${iso}T12:00:00Z`);
export const stamp = (iso: string) => `${MON[at(iso).getUTCMonth()]![0]}${MON[at(iso).getUTCMonth()]!.slice(1).toLowerCase()} ${at(iso).getUTCDate()}`;
export const todayLine = (iso: string) => `${DAYS_LONG[at(iso).getUTCDay()]}, ${stamp(iso)}`;
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const daysBetween = (a: string, b: string) => Math.round((at(b).getTime() - at(a).getTime()) / 86_400_000);

function Body({ d }: { d: Summary }) {
  const c = useColors();
  const me = useSession().me;
  const guest = Boolean(me?.guest);
  const a = useAccent();
  const h = d.home;
  const pay = h.nextIncome;
  const days = pay ? Math.max(0, daysBetween(d.today, pay.date)) : null;
  const [openSum, setOpenSum] = useState(false);
  const [includeInv] = useIncludeInvestments();
  const total = h.parts?.length ? moneyTotals(h.parts, includeInv).total : null;
  const amount = formatMoney(Math.abs(h.safeToSpendMinor), { cents: false });
  const onAccent = useIsDark() ? c.bg : '#fff';
  const tool = useToolTint();

  return (
    <>
      <TourTarget id="hero">
        <View style={{ alignItems: 'center', paddingTop: 28, paddingBottom: space.sm }}>
          <Text style={{ fontFamily: font.medium, fontSize: 17, color: c.textMuted }}>{h.short ? 'You’re short by' : 'You can spend'}</Text>
          <Text style={{ fontFamily: font.serifBold, fontSize: 68, lineHeight: 78, letterSpacing: -2, paddingHorizontal: 6, color: h.short ? c.negative : c.text, marginTop: 4, fontVariant: ['tabular-nums'] }}
            accessibilityLabel={`${h.short ? 'Short by' : 'You can spend'} ${amount}`} adjustsFontSizeToFit numberOfLines={1}>
            {amount}
          </Text>
          <Text style={{ fontFamily: font.regular, fontSize: 16, color: c.textMuted, marginTop: 4, textAlign: 'center' }}>
            {pay ? `until payday ${days === 0 ? 'today' : days !== null && days < 7 ? `on ${DAYS_LONG[at(pay.date).getUTCDay()]}` : `on ${stamp(pay.date)}`}` : 'until the end of the month'}
          </Text>
          {total !== null ? (
            <Text style={{ fontFamily: font.regular, fontSize: 14, color: c.textMuted, marginTop: 6 }}>
              Total money <Text style={{ fontFamily: font.bold, color: c.text }}>{formatMoney(total, { cents: false })}</Text>
            </Text>
          ) : null}
          <Pressable onPress={() => setOpenSum(true)} accessibilityRole="button" accessibilityHint="Shows how this number adds up"
            style={({ pressed }) => ({ marginTop: space.lg, paddingHorizontal: 22, height: 44, borderRadius: 22, justifyContent: 'center', backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 })}>
            <Text style={{ fontFamily: font.bold, fontSize: 15, color: a.accent }}>How is this worked out?</Text>
          </Pressable>
        </View>
      </TourTarget>
      <Breakdown d={d} open={openSum} onClose={() => setOpenSum(false)} />

      <TourTarget id="shortcuts">
        <Shortcuts items={[
          { icon: 'plus', label: 'Add', color: tool('add'), onPress: () => router.push('/add') },
          { icon: 'calendar', label: 'Bills', color: tool('bills'), onPress: () => router.push('/bills') },
          { icon: 'chart.bar', label: 'Budget', color: tool('budget'), onPress: () => router.push('/budget') },
          { icon: 'car', label: 'Trip', color: tool('trip'), onPress: () => router.push('/trip') },
        ]} />
      </TourTarget>

      {!h.nextIncome ? <PlanCard /> : null}
      {d.bank?.available && !d.bank.connected && !PREVIEW && !guest ? <ConnectBankCard /> : !d.hasBalance && !PREVIEW ? <BalanceCard /> : null}
      <View style={{ height: space.xl }} />

      <TourTarget id="upcoming">
        <ComingUp d={d} />
      </TourTarget>

      <TourTarget id="pockNote" style={{ marginTop: space.lg }}>
        <Pressable onPress={() => router.push('/pock')} accessibilityRole="button" accessibilityLabel="Ask Pock anything"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 58, borderRadius: 29, backgroundColor: a.accent, opacity: pressed ? 0.85 : 1 })}>
          <Icon name="bubble.left" size={20} color={onAccent} />
          <Text style={{ fontFamily: font.bold, fontSize: 17, color: onAccent }}>Ask Pock anything</Text>
        </Pressable>
      </TourTarget>
    </>
  );
}

/**
 * Three plain lines: payday, the next bill or card payment, what went out this
 * week. Each one opens the screen with the rest.
 */
function ComingUp({ d }: { d: Summary }) {
  const c = useColors();
  const dark = useIsDark();
  const h = d.home;
  const pay = h.nextIncome;
  const days = pay ? Math.max(0, daysBetween(d.today, pay.date)) : null;
  const bills = h.upcoming.map((b) => ({ key: `${b.name}-${b.date}`, name: b.name, date: b.date, minor: b.amountMinor, card: false }));
  const cards = (h.cards ?? []).filter((x) => !x.paid).map((x) => ({ key: `card-${x.id}`, name: `${shortCard(x.name)} due`, date: x.dueDate, minor: x.statementMinor ?? x.minimumMinor ?? 0, card: true }));
  const next = [...bills, ...cards].sort((p, q) => p.date.localeCompare(q.date))[0] ?? null;
  const weekAgo = new Date(at(d.today).getTime() - 6 * 86_400_000).toISOString().slice(0, 10);
  const week = (d.spending.daily ?? []).filter((x) => x.date >= weekAgo && x.date <= d.today).reduce((t, x) => t + x.amountMinor, 0);
  const when = (iso: string) => (iso === d.today ? 'Today' : stamp(iso));
  const payWhen = pay
    ? days === 0 ? 'Today' : days !== null && days < 7 ? `${DAYS_SHORT[at(pay.date).getUTCDay()]}, in ${days} day${days === 1 ? '' : 's'}` : `${stamp(pay.date)}, in ${days} days`
    : 'Add your pay';

  const lines = [
    { key: 'pay', dot: c.positive, title: 'Payday', value: payWhen, go: () => router.push('/bills') },
    next
      ? { key: next.key, dot: '#e0912f', title: next.name, value: `${when(next.date)}${next.minor ? ` · ${formatMoney(next.minor, { cents: false })}` : ''}`, go: () => router.push(next.card ? '/accounts' : '/bills') }
      : { key: 'none', dot: '#e0912f', title: 'Bills', value: 'Nothing due', go: () => router.push('/bills') },
    { key: 'week', dot: dark ? '#7aa7ff' : '#4a7bd0', title: 'Spent this week', value: formatMoney(week, { cents: false }), go: () => router.push('/spending') },
  ];

  return (
    <View style={{ backgroundColor: c.surface, borderRadius: 22, paddingHorizontal: 18, paddingVertical: 4 }}>
      {lines.map((l, i) => (
        <Pressable key={l.key} onPress={l.go} accessibilityRole="button" accessibilityLabel={`${l.title}, ${l.value}`}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, height: 60, borderBottomWidth: i < lines.length - 1 ? 1 : 0, borderBottomColor: c.bg, opacity: pressed ? 0.6 : 1 })}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: l.dot }} />
          <Text style={{ fontFamily: font.medium, fontSize: 16, color: c.text, flex: 1 }} numberOfLines={1}>{l.title}</Text>
          <Text style={{ fontFamily: font.regular, fontSize: 16, color: c.textMuted, fontVariant: ['tabular-nums'] }} numberOfLines={1}>{l.value}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "American Express Cobalt Card" → "American Express Cobalt": short enough for one line. */
const shortCard = (name: string) => name.replace(/\s+(card|credit card)$/i, '').split(' ').slice(0, 3).join(' ');

function BalanceCard() {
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

/** You: accounts, together, settings and the rest live in the Me tab. */
function ProfileButton({ initial }: { initial?: string }) {
  const a = useAccent();
  return (
    <Pressable onPress={() => router.navigate('/me')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Me: accounts and settings"
      style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft, opacity: pressed ? 0.6 : 1 })}>
      {initial ? <Text style={{ fontFamily: font.bold, fontSize: 16, color: a.accent }}>{initial.toUpperCase()}</Text> : <Icon name="person.crop.circle" size={20} color={a.accent} />}
    </Pressable>
  );
}

/** Until Pockit knows your pay, the number isn't really yours: one tap to set the plan. */
function PlanCard() {
  const c = useColors();
  const a = useAccent();
  return (
    <Pressable onPress={() => router.push('/plan')} accessibilityRole="button"
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: space.xl, padding: 16, borderRadius: 18, backgroundColor: a.soft, opacity: pressed ? 0.7 : 1 })}>
      <Icon name="sparkles" size={22} color={a.accent} />
      <View style={{ flex: 1 }}>
        <Text style={[type.headline, { color: c.text }]}>Make this number yours</Text>
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 2 }]}>Tell Pockit your pay and how much you want to save. One minute.</Text>
      </View>
      <Icon name="chevron.right" size={14} color={c.textMuted} />
    </Pressable>
  );
}

/** The easiest way to keep Pockit right: let the bank fill it in. */
function ConnectBankCard() {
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
