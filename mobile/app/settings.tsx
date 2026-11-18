import { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { Card, formatMoney, Row, Screen, SectionHeader, SegmentedPill } from '@/components/ui';
import { useIncludeInvestments } from '@/components/Money';
import { Button, Field } from '@/components/form';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { api, ApiError, API_URL } from '@/lib/api';
import { biometricsAvailable, confirmWithBiometrics } from '@/lib/lock';
import { getPref, saveAppearance, setPref, setText } from '@/lib/prefs';
import { askForNotifications, checkBudgetAlerts, syncBillReminders, syncWeeklySummary } from '@/lib/reminders';
import { useSummary } from '@/lib/summary';
import { PREVIEW, useSession } from '@/lib/session';
import { font, fs, hsl, setA11y, setAccentHue, setAppearance, space, type, useA11y, useAccentHue, useAppearance, useColors, useIsDark, type Appearance, type Motion, type TextSize } from '@/theme/tokens';


function Toggle({ title, detail, value, onChange, disabled, last }: { title: string; detail: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; last?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 14, borderBottomWidth: last ? 0 : 0.5, borderBottomColor: c.border, opacity: disabled ? 0.5 : 1 }}>
      <View style={{ flex: 1 }}>
        <Text style={[type.body, { color: c.text }]}>{title}</Text>
        <Text style={[type.footnote, { color: c.textMuted, marginTop: 2, lineHeight: 18 }]}>{detail}</Text>
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: c.section.home.accent, false: c.surface2 }} thumbColor="#ffffff" {...({ activeThumbColor: '#ffffff' } as object)} accessibilityLabel={title} />
    </View>
  );
}

export const SECTIONS = [
  { key: 'personal', icon: 'person.crop.circle', title: 'Personal information' },
  { key: 'money', icon: 'dollarsign.circle', title: 'Financial preferences' },
  { key: 'appearance', icon: 'paintbrush', title: 'Appearance' },
  { key: 'accessibility', icon: 'textformat.size', title: 'Accessibility' },
  { key: 'notifications', icon: 'bell', title: 'Notifications' },
  // The page header is shorter, so it isn't cut off on a phone.
  { key: 'security', icon: 'lock', title: 'Connected accounts & security', short: 'Accounts & security' },
  { key: 'account', icon: 'person.badge.key', title: 'Account management' },
] as const;
/** Pages reached from inside a group rather than from Profile itself. */
const PAGES = [...SECTIONS, { key: 'password', icon: 'key', title: 'Password' }] as const;
type Key = (typeof PAGES)[number]['key'];

const NOTIFY = ['billReminders', 'budgetAlerts', 'weeklySummary'] as const;

/**
 * Settings that live on this device (lock, notifications), read for the Profile
 * summaries and the pages themselves. Read again whenever the screen comes back,
 * so a change made on a detail page shows on Profile.
 */
export function useDevicePrefs() {
  const [prefs, setPrefs] = useState<{ faceId: boolean; on: Record<(typeof NOTIFY)[number], boolean> } | null>(null);
  useFocusEffect(useCallback(() => {
    let alive = true;
    void (async () => {
      const [faceId, ...n] = await Promise.all([getPref('faceId'), ...NOTIFY.map((k) => getPref(k))]);
      if (alive) setPrefs({ faceId, on: Object.fromEntries(NOTIFY.map((k, i) => [k, n[i]!])) as Record<(typeof NOTIFY)[number], boolean> });
    })();
    return () => { alive = false; };
  }, []));
  return prefs;
}

/** One line under each group on Profile: what it's set to now, not what it contains. */
export function useSectionSummaries(): Record<(typeof SECTIONS)[number]['key'], string> {
  const { me } = useSession();
  const { data } = useSummary();
  const look = useAppearance();
  const hue = useAccentHue();
  const { textSize, highContrast, motion } = useA11y();
  const prefs = useDevicePrefs();
  const income = data?.plan?.incomeMinor ?? 0;
  const saving = data?.plan?.savingsMinor ?? 0;
  const on = prefs ? NOTIFY.filter((k) => prefs.on[k]).length : null;
  const accounts = data?.home.parts?.length ?? 0;
  return {
    personal: me?.guest ? 'A temporary account' : [me?.name, me?.email].filter(Boolean).join(' · ') || 'Your name and email',
    money: !data ? 'Pay, budgets, savings, currency' : income > 0 ? `About ${formatMoney(income, { cents: false })} a month in${saving > 0 ? ` · ${formatMoney(saving, { cents: false })} saved` : ''}` : 'Pay, budgets, savings, currency',
    appearance: `${LOOKS.find((l) => l.value === look)?.label ?? 'Match phone'} · ${hue === null ? 'Pockit indigo' : HUES.find((h) => h.hue === hue)?.name ?? 'Custom colour'}`,
    accessibility: `${SIZE_NAMES[textSize]} text · ${motion === 'standard' ? 'Standard' : motion === 'reduced' ? 'Reduced' : 'No'} motion${highContrast ? ' · High contrast' : ''}`,
    notifications: Platform.OS === 'web' ? 'In the iPhone app' : on === null ? 'Bills, budgets, weekly summary' : on === 0 ? 'All off' : `${on} of 3 on`,
    // Until the numbers arrive, say what's there rather than "no accounts".
    security: !data || !prefs ? 'Banks, accounts, app lock, password' : `${accounts ? `${accounts} account${accounts === 1 ? '' : 's'}` : 'No accounts yet'} · ${prefs.faceId ? 'Face ID lock on' : 'App lock off'}`,
    account: me?.guest ? 'Keep this, or stop looking around' : 'Sign out, delete account, legal',
  };
}

/**
 * One settings page. Profile (/me) is the list of groups; each opens here as
 * /settings?section=…, and /settings on its own goes back to Profile.
 */
export default function Settings() {
  const params = useLocalSearchParams<{ section?: string }>();
  const page = PAGES.find((x) => x.key === params.section) ?? null;
  if (!page) return <Redirect href="/me" />;
  return (
    <Screen section="more" title={'short' in page ? page.short : page.title} back>
      <SettingsPage k={page.key} />
    </Screen>
  );
}

function SettingsPage({ k }: { k: Key }) {
  switch (k) {
    case 'personal': return <Personal />;
    case 'money': return <MoneyPrefs />;
    case 'appearance': return <AppearancePage />;
    case 'accessibility': return <Accessibility />;
    case 'notifications': return <Notifications />;
    case 'security': return <Security />;
    case 'account': return <AccountManagement />;
    case 'password': return <ChangePassword />;
  }
}

const Note = ({ children, onPress }: { children: string; onPress?: () => void }) => {
  const c = useColors();
  return <Text style={[type.footnote, { color: c.textMuted, marginTop: space.sm, marginHorizontal: 4, lineHeight: 18 }]} onPress={onPress}>{children}</Text>;
};

function AppearancePage() {
  return (
    <View style={{ gap: space.lg }}>
      <SectionHeader title="Light or dark" />
      <Card style={{ paddingVertical: space.lg }}><AppearancePicker /></Card>
      <SectionHeader title="Accent colour" />
      <Card style={{ paddingVertical: space.lg }}><ColourTryout /></Card>
      <Note>Kept on this device.</Note>
    </View>
  );
}

/** Reminders and summaries, sent by this phone. Asking for permission only when one is turned on. */
function Notifications() {
  const { data } = useSummary();
  const prefs = useDevicePrefs();
  const [on, setOn] = useState<Record<(typeof NOTIFY)[number], boolean> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (prefs && !on) setOn(prefs.on); }, [prefs, on]);
  const web = Platform.OS === 'web';
  async function change(key: (typeof NOTIFY)[number], v: boolean) {
    setNote(null);
    if (v && !(await askForNotifications())) {
      setNote('Notifications are off for Pockit. Turn them on in iPhone Settings → Pockit → Notifications.');
      return;
    }
    await setPref(key, v);
    setOn((o) => ({ ...(o ?? { billReminders: false, budgetAlerts: false, weeklySummary: false }), [key]: v }));
    if (key === 'budgetAlerts' && v) void checkBudgetAlerts(data);
    if (key === 'weeklySummary') void syncWeeklySummary(v);
    if (key === 'billReminders') {
      const n = await syncBillReminders(data);
      if (v) setNote(n ? `${n} reminder${n === 1 ? '' : 's'} set for your next bills.` : 'You’ll get a reminder the day before each bill.');
    }
  }
  return (
    <View>
      <Card>
        <Toggle title="Bill reminders" detail="9 am the day before a bill is due" value={Boolean(on?.billReminders)} onChange={(v) => void change('billReminders', v)} disabled={web || !on} />
        <Toggle title="Budget alerts" detail="At 80% of a budget, and when it goes over" value={Boolean(on?.budgetAlerts)} onChange={(v) => void change('budgetAlerts', v)} disabled={web || !on} />
        <Toggle title="Weekly summary" detail="Sundays at 6 pm" value={Boolean(on?.weeklySummary)} onChange={(v) => void change('weeklySummary', v)} disabled={web || !on} last />
      </Card>
      {web ? <Note>Notifications come from the iPhone app, so they can be turned on there.</Note> : null}
      {note ? <Note onPress={note.includes('iPhone Settings') ? () => void Linking.openSettings() : undefined}>{note}</Note> : null}
      {!web && !note ? <Note>Sent by this phone. Nothing is emailed.</Note> : null}
    </View>
  );
}

/** Banks and accounts, how Pockit is unlocked and signed in to, and what leaves your phone. */
function Security() {
  const c = useColors();
  const { me, refresh } = useSession();
  const { data } = useSummary();
  const prefs = useDevicePrefs();
  const [faceId, setFaceId] = useState<boolean | null>(null);
  const [bio, setBio] = useState({ ok: false, label: 'Face ID' });
  const [banks, setBanks] = useState<{ institution: string | null; status: string }[] | null>(null);
  useEffect(() => { void biometricsAvailable().then(setBio); }, []);
  useEffect(() => { if (prefs && faceId === null) setFaceId(prefs.faceId); }, [prefs, faceId]);
  useEffect(() => {
    if (PREVIEW || me?.guest) { setBanks([]); return; }
    void api<{ connections: { institution: string | null; status: string }[] }>('/api/mobile/bank').then((r) => setBanks(r.connections), () => setBanks(null));
  }, [me?.guest]);
  async function changeFaceId(on: boolean) {
    // Prove it works before relying on it, so nobody locks themselves out.
    if (on && !(await confirmWithBiometrics(`Turn on ${bio.label} for Pockit`))) return;
    await setPref('faceId', on); setFaceId(on);
  }
  async function setAi(allow: boolean) {
    try { await api('/api/account/ai-consent', { body: { allow } }); await refresh(); } catch { /* the switch stays where it was */ }
  }
  const accounts = data?.home.parts?.length ?? 0;
  const names = (banks ?? []).map((b) => b.institution ?? 'A bank');
  const broken = (banks ?? []).filter((b) => b.status !== 'active').length;
  return (
    <View style={{ gap: space.lg }}>
      <SectionHeader title="Connected accounts" />
      <Card>
        <Row icon="" title="Banks" detail={banks === null ? 'Connected through Plaid, read-only' : names.length ? `${names.join(', ')}${broken ? ` · ${broken} need${broken === 1 ? 's' : ''} reconnecting` : ''}` : 'None connected. Accounts can also be added by hand.'}
          value="›" valueColor={c.textSubtle} onPress={() => router.push('/accounts')} />
        <Row icon="" title="All accounts" detail={accounts ? `${accounts} account${accounts === 1 ? '' : 's'}, including cards and ones added by hand` : 'Chequing, savings, cards and investments'} value="›" valueColor={c.textSubtle} last onPress={() => router.push('/accounts')} />
      </Card>
      <SectionHeader title="Signing in" />
      <Card>
        <Toggle title={`Lock with ${bio.label}`} detail={bio.ok ? 'When Pockit opens, and after a minute away' : `${bio.label} isn’t set up on this device`}
          value={Boolean(faceId)} onChange={(v) => void changeFaceId(v)} disabled={!bio.ok || faceId === null} last={Boolean(me?.guest)} />
        {me?.guest ? null : (
          <>
            <Row icon="" title="Password" detail="Change it; other devices are signed out" value="›" valueColor={c.textSubtle} onPress={() => router.push({ pathname: '/settings', params: { section: 'password' } })} />
            <Row icon="" title="Two-step sign-in" detail="A code from an authenticator app. Set up on the website." value="›" valueColor={c.textSubtle} last onPress={() => void Linking.openURL(`${API_URL}/settings`)} />
          </>
        )}
      </Card>
      {me?.aiProvider ? (
        <>
          <SectionHeader title="Privacy" />
          <Card>
            <Toggle title="Pock and receipt scanning" detail={me.aiConsent ? `Uses ${me.aiProvider}. Not used to train its models.` : `Off. Nothing is sent to ${me.aiProvider}.`}
              value={Boolean(me.aiConsent)} onChange={(on) => void setAi(on)} last />
          </Card>
        </>
      ) : null}
    </View>
  );
}

/** Who's signed in, signing out, the legal pages, and leaving for good. */
function AccountManagement() {
  const c = useColors();
  const { me, signOut, demo, exitDemo } = useSession();
  const leave = async () => { if (demo) exitDemo(); else await signOut(); router.replace('/welcome'); };
  return (
    <View style={{ gap: space.lg }}>
      <Card>
        <Row icon="" title={me?.guest ? 'Looking around' : 'Signed in as'} detail={me?.guest ? 'Sample money on a temporary account, removed after a few days' : me?.email ?? undefined} last />
      </Card>
      {me?.guest ? (
        <Card>
          <Row icon="" title="Keep what you’ve set up" detail="Create an account with your email" value="›" valueColor={c.section.home.accent} last onPress={() => router.push('/sign-up')} />
        </Card>
      ) : null}
      <Card style={{ paddingVertical: space.lg, alignItems: 'center' }} onPress={() => void leave()}>
        <Text style={[type.bodyStrong, { color: c.negative }]}>{demo ? 'Exit demo' : me?.guest ? 'Stop looking around' : 'Sign out'}</Text>
      </Card>
      <SectionHeader title="Legal" />
      <Card>
        <Row icon="" title="Privacy policy" value="›" valueColor={c.textSubtle} onPress={() => void Linking.openURL(`${API_URL}/privacy`)} />
        <Row icon="" title="Terms of use" value="›" valueColor={c.textSubtle} last onPress={() => void Linking.openURL(`${API_URL}/terms`)} />
      </Card>
      {me?.guest || demo ? null : (
        <>
          <SectionHeader title="Leaving Pockit" />
          <Card>
            <Row icon="" title="Delete account" detail="Removes your data and disconnects your banks. This can’t be undone." value="›" valueColor={c.negative} last onPress={() => router.push('/delete-account')} />
          </Card>
        </>
      )}
      <Text style={[type.footnote, { color: c.textSubtle, textAlign: 'center' }]}>Pockit {Constants.expoConfig?.version ?? ''}</Text>
    </View>
  );
}

export function Avatar({ name, size }: { name?: string | null; size: number }) {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.section.home.soft }}>
      <Text style={{ fontFamily: font.bold, fontSize: fs(size * 0.4), color: c.section.home.accent }}>{(name ?? 'Y').trim()[0]?.toUpperCase()}</Text>
    </View>
  );
}

/** Your name (what Pockit calls you), the email you sign in with, and the time zone your days are counted in. */
function Personal() {
  const c = useColors();
  const { me, refresh } = useSession();
  const [name, setName] = useState(me?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const device = deviceZone();
  const zone = me?.timezone ?? null;
  const save = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg(null);
    try {
      if (!PREVIEW) { await api('/api/settings', { method: 'PATCH', body: { kind: 'profile', ...body } }); await refresh(); }
      setMsg({ ok: true, text: done });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : 'That didn’t save.' }); }
    finally { setBusy(false); }
  };
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Avatar name={name || me?.name} size={84} />
        <Text style={[type.footnote, { color: c.textMuted }]}>Your initial is your picture</Text>
      </View>
      <Card style={{ paddingVertical: space.lg, gap: space.lg }}>
        <Field label="First name" value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" autoComplete="given-name" editable={!me?.guest}
          hint="What Pockit calls you" />
        <View>
          <Text style={[type.label, { color: c.textMuted }]}>Email</Text>
          <Text style={[type.body, { color: c.text, marginTop: 6 }]} selectable>{me?.guest ? 'None yet: this is a temporary account' : me?.email}</Text>
        </View>
      </Card>
      {me?.guest ? null : <Button label="Save name" loading={busy} disabled={!name.trim() || name.trim() === me?.name} onPress={() => void save({ displayName: name.trim() }, 'Saved.')} />}
      {zone ? (
        <>
          <SectionHeader title="Time zone" />
          <Card>
            <Row icon="" title={zoneName(zone)} detail="When your days and months start, and when bills count as due" last={!device || device === zone || Boolean(me?.guest)} />
            {device && device !== zone && !me?.guest ? (
              <Row icon="" title={`Use ${zoneName(device)}`} detail="This device’s time zone" value="Use" valueColor={c.section.home.accent} last onPress={() => void save({ timezone: device }, `Time zone set to ${zoneName(device)}.`)} />
            ) : null}
          </Card>
        </>
      ) : null}
      {msg ? <Text accessibilityRole="alert" style={[type.footnote, { color: msg.ok ? c.positive : c.negative }]}>{msg.text}</Text> : null}
    </View>
  );
}

function deviceZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } }
/** "America/Toronto" → "Toronto", "America/Argentina/Buenos_Aires" → "Buenos Aires". */
function zoneName(z: string) { return z === 'UTC' ? 'UTC' : (z.split('/').pop() ?? z).replace(/_/g, ' '); }

/** How your money is set up: pay, savings, budgets, which accounts count, and what Pockit puts first. Each opens where it's changed. */
function MoneyPrefs() {
  const c = useColors();
  const { data } = useSummary();
  const { me } = useSession();
  const [includeInv, setIncludeInv] = useIncludeInvestments();
  const income = data?.plan?.income ?? [];
  const p = me?.personalization;
  const invested = (data?.home.parts ?? []).some((x) => x.type === 'investment');
  const spendFrom = (data?.home.parts ?? []).filter((x) => x.role === 'spending').length;
  const go = (path: '/bills' | '/budget' | '/plan' | '/accounts' | '/setup') => router.push(path);
  return (
    <View style={{ gap: space.lg }}>
      <SectionHeader title="Your month" />
      <Card>
        <Row icon="" title="Income and payday" detail={income.length ? `${income.map((i) => i.name).join(', ')} · about ${formatMoney(data?.plan?.incomeMinor ?? 0, { cents: false })} a month` : p?.irregularIncome ? 'Varies: counted as it arrives' : 'Not set yet'} value="›" valueColor={c.textSubtle} onPress={() => go('/bills')} />
        <Row icon="" title="Savings each month" detail={(data?.plan?.savingsMinor ?? 0) > 0 ? `${formatMoney(data!.plan!.savingsMinor, { cents: false })}, taken out before your budget` : 'Not set yet'} value="›" valueColor={c.textSubtle} onPress={() => go('/budget')} />
        <Row icon="" title="Budget" detail={(data?.plan?.budgetsMinor ?? 0) > 0 ? `${formatMoney(data!.plan!.budgetsMinor, { cents: false })} a month across your categories` : 'Not set yet'} value="›" valueColor={c.textSubtle} last onPress={() => go('/budget')} />
      </Card>
      <SectionHeader title="What counts" />
      <Card>
        <Row icon="" title="Accounts you spend from" detail={spendFrom ? 'Which accounts make up what’s available to spend' : 'Add an account first'} value="›" valueColor={c.textSubtle} last={!invested} onPress={() => go('/accounts')} />
        {invested ? <Toggle title="Count investments in your total" detail="Only changes the total on Profile; never what’s available to spend" value={includeInv} onChange={setIncludeInv} last /> : null}
      </Card>
      <SectionHeader title="Currency" />
      <Card>
        <Row icon="" title={me?.currency ?? data?.currency ?? 'CAD'} detail="Amounts are shown in this currency" last />
      </Card>
      <SectionHeader title="What Pockit puts first" />
      <Card>
        <Row icon="" title="Your answers from setup" detail={p?.focus.length ? p.focus.map((f) => FOCUS_NAMES[f] ?? f).join(', ') : 'Not answered yet'} value="Change" valueColor={c.section.home.accent} last onPress={() => go('/setup')} />
      </Card>
    </View>
  );
}

/** The setup answers, as they were offered (stored by short code). */
const FOCUS_NAMES: Record<string, string> = { save: 'Saving more', spending: 'Spending on track', debt: 'Paying down debt', emergency: 'A cushion for surprises', purchase: 'Something big', track: 'Seeing where money goes', together: 'Sharing money', invest: 'Learning to invest', payday: 'Getting to payday' };

const SIZE_NAMES: Record<TextSize, string> = { small: 'Small', default: 'Default', large: 'Large', xlarge: 'Largest' };

/** Text size, contrast and motion. Applied at once, everywhere, and remembered on this device. */
function Accessibility() {
  const c = useColors();
  const { textSize, highContrast, motion } = useA11y();
  const SIZES: { value: TextSize; label: string }[] = [{ value: 'small', label: 'Small' }, { value: 'default', label: 'Default' }, { value: 'large', label: 'Large' }, { value: 'xlarge', label: 'Largest' }];
  const MOTIONS: { value: Motion; label: string }[] = [{ value: 'standard', label: 'Standard' }, { value: 'reduced', label: 'Reduced' }, { value: 'off', label: 'Off' }];
  return (
    <View style={{ gap: space.lg }}>
      <SectionHeader title="Text size" />
      <Card style={{ paddingVertical: space.lg, gap: space.md }}>
        <SegmentedPill options={SIZES.map((x) => x.label)} value={SIZES.find((x) => x.value === textSize)!.label}
          onChange={(l) => { const v = SIZES.find((x) => x.label === l)!.value; setA11y({ textSize: v }); void setText('textSize', v); }} />
        <View style={{ padding: space.md, borderRadius: 14, backgroundColor: c.bg, gap: 4 }} accessible accessibilityLabel="Preview">
          <Text style={[type.headline, { color: c.text }]}>Available to spend</Text>
          <Text style={[type.title2, { color: c.text }]}>$1,248</Text>
          <Text style={[type.footnote, { color: c.textMuted }]}>Loblaws · Groceries · −$82.10</Text>
        </View>
      </Card>
      <SectionHeader title="Display" />
      <Card>
        <Toggle title="High contrast" detail="Darker text and borders, stronger colours" value={highContrast} onChange={(v) => { setA11y({ highContrast: v }); void setText('contrast', v ? 'high' : null); }} last />
      </Card>
      <SectionHeader title="Motion" />
      <Card style={{ paddingVertical: space.lg, gap: space.sm }}>
        <SegmentedPill options={MOTIONS.map((x) => x.label)} value={MOTIONS.find((x) => x.value === motion)!.label}
          onChange={(l) => { const v = MOTIONS.find((x) => x.label === l)!.value; setA11y({ motion: v }); void setText('motion', v); }} />
        <Text style={[type.footnote, { color: c.textMuted }]}>{motion === 'standard' ? 'Follows your phone’s Reduce Motion setting.' : motion === 'reduced' ? 'Screens fade instead of sliding; charts appear without animating.' : 'No animation anywhere.'}</Text>
      </Card>
      <Text style={[type.footnote, { color: c.textMuted }]}>Pockit also follows your phone’s own text size and screen reader. Money that goes up or down is always shown with a + or −, never by colour alone.</Text>
    </View>
  );
}

/** Change your password: the current one, then a new one. Other devices are signed out. */
function ChangePassword() {
  const c = useColors();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ field?: string; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const save = async () => {
    setBusy(true); setError(null); setDone(false);
    try {
      if (!PREVIEW) await api('/api/account/password', { body: { current, next } });
      setCurrent(''); setNext(''); setDone(true);
    } catch (e) {
      setError({ field: e instanceof ApiError && typeof e.body.field === 'string' ? e.body.field : undefined, text: e instanceof Error ? e.message : 'That didn’t work.' });
    } finally { setBusy(false); }
  };
  return (
    <>
      <SectionHeader title="Password" />
      <Card style={{ paddingVertical: space.lg, gap: space.lg }}>
        <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" error={error?.field === 'current' ? error.text : undefined} />
        <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" textContentType="newPassword"
          hint={next.length && next.length < 10 ? `${10 - next.length} more character${10 - next.length === 1 ? '' : 's'} to go` : 'At least 10 characters'} error={error?.field === 'next' ? error.text : undefined} />
        {error && !error.field ? <Text accessibilityRole="alert" style={[type.footnote, { color: c.negative }]}>{error.text}</Text> : null}
        {done ? <Text accessibilityRole="alert" style={[type.footnote, { color: c.positive }]}>Password changed. Other devices have been signed out.</Text> : null}
        <Button label="Change password" loading={busy} disabled={!current || next.length < 10} onPress={() => void save()} />
      </Card>
    </>
  );
}

const LOOKS: { value: Appearance; label: string }[] = [
  { value: 'system', label: 'Match phone' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

function AppearancePicker() {
  const current = useAppearance();
  return (
    <SegmentedPill
      options={LOOKS.map((l) => l.label)}
      value={LOOKS.find((l) => l.value === current)!.label}
      onChange={(label) => { const v = LOOKS.find((l) => l.label === label)!.value; setAppearance(v); void saveAppearance(v); }}
    />
  );
}

const HUES = [{ hue: 205, name: 'Ocean' }, { hue: 160, name: 'Mint' }, { hue: 25, name: 'Ember' }, { hue: 340, name: 'Rose' }];

/** Accent colour: Pockit indigo, or one of a few others. Kept on this device. */
function ColourTryout() {
  const c = useColors();
  const hue = useAccentHue();
  const dark = useIsDark();
  const hues: (number | null)[] = [null, ...HUES.map((h) => h.hue)];
  const pick = (h: number | null) => { void Haptics.selectionAsync(); setAccentHue(h); void setText('accentHue', h === null ? null : String(h)); };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
      <Text style={[type.body, { color: c.text }]}>Colour</Text>
      <View style={{ flexDirection: 'row', gap: 4 }}>
      {hues.map((h) => {
        const on = hue === h;
        return (
          <Pressable key={String(h)} onPress={() => pick(h)} accessibilityRole="button" accessibilityLabel={h === null ? 'Pockit indigo' : HUES.find((x) => x.hue === h)!.name} accessibilityState={{ selected: on }}
            style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: on ? c.text : 'transparent' }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: h === null ? (dark ? '#7b7df2' : '#4f4fd6') : dark ? hsl(h, 70, 62) : hsl(h, 70, 42) }} />
          </Pressable>
        );
      })}
      </View>
    </View>
  );
}
