import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { Card, formatMoney, Row, Screen, SectionHeader, SegmentedPill } from '@/components/ui';
import { Button, Field } from '@/components/form';
import { Icon } from '@/components/Icon';
import { router, useLocalSearchParams } from 'expo-router';
import { api, ApiError, API_URL } from '@/lib/api';
import { biometricsAvailable, confirmWithBiometrics } from '@/lib/lock';
import { getPref, saveAppearance, setPref, setText } from '@/lib/prefs';
import { askForNotifications, checkBudgetAlerts, syncBillReminders, syncWeeklySummary } from '@/lib/reminders';
import { useSummary } from '@/lib/summary';
import { PREVIEW, useSession } from '@/lib/session';
import { font, fs, hsl, setA11y, setAccentHue, setAppearance, space, type, useA11y, useAccentHue, useAppearance, useColors, useIsDark, type Appearance, type Motion, type TextSize } from '@/theme/tokens';
import { GuestBanner, SampleDataBanner } from '@/components/GuestBanner';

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

/** The few settings that belong on the phone: Face ID, reminders, and who you're signed in as. */
export default function Settings() {
  const c = useColors();
  const { data } = useSummary();
  const { me, refresh: refreshMe } = useSession();
  const [faceId, setFaceId] = useState(false);
  const [reminders, setReminders] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const [bio, setBio] = useState({ ok: false, label: 'Face ID' });
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      setFaceId(await getPref('faceId'));
      setReminders(await getPref('billReminders'));
      setAlerts(await getPref('budgetAlerts'));
      setWeekly(await getPref('weeklySummary'));
      setBio(await biometricsAvailable());
    })();
  }, []);

  async function changeFaceId(on: boolean) {
    // Prove it works before relying on it, so nobody locks themselves out.
    if (on && !(await confirmWithBiometrics(`Turn on ${bio.label} for Pockit`))) return;
    await setPref('faceId', on); setFaceId(on);
  }

  async function changeNotify(key: 'budgetAlerts' | 'weeklySummary', on: boolean) {
    setNote(null);
    if (on && !(await askForNotifications())) {
      setNote('Notifications are off for Pockit. Turn them on in iPhone Settings → Pockit → Notifications.');
      return;
    }
    await setPref(key, on);
    if (key === 'budgetAlerts') { setAlerts(on); if (on) void checkBudgetAlerts(data); }
    else { setWeekly(on); void syncWeeklySummary(on); }
  }

  async function setAi(allow: boolean) {
    try { await api('/api/account/ai-consent', { body: { allow } }); await refreshMe(); } catch { /* the switch stays where it was */ }
  }

  async function changeReminders(on: boolean) {
    setNote(null);
    if (on && !(await askForNotifications())) {
      setNote('Notifications are off for Pockit. Turn them on in iPhone Settings → Pockit → Notifications.');
      return;
    }
    await setPref('billReminders', on); setReminders(on);
    const n = await syncBillReminders(data);
    if (on) setNote(n ? `${n} reminder${n === 1 ? '' : 's'} set for your next bills.` : 'You’ll get a reminder the day before each bill.');
  }

  const params = useLocalSearchParams<{ section?: string }>();
  const section = SECTIONS.find((x) => x.key === params.section) ?? null;
  const open = (key: string) => router.push({ pathname: '/settings', params: { section: key } });

  if (!section) {
    return (
      <Screen section="more" title="Settings" back>
        <GuestBanner />
        <SampleDataBanner />
        <Pressable onPress={() => open('personal')} accessibilityRole="button" accessibilityLabel="Personal information"
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: space.lg, borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.85 : 1 })}>
          <Avatar name={me?.name} size={52} />
          <View style={{ flex: 1 }}>
            <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{me?.guest ? 'Looking around' : me?.name ?? 'You'}</Text>
            <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{me?.guest ? 'Sample money on a temporary account' : me?.email}</Text>
          </View>
          <Icon name="chevron.right" size={12} color={c.textSubtle} />
        </Pressable>
        <SectionHeader title="Preferences" />
        <Card>
          {SECTIONS.filter((x) => x.key !== 'personal').map((x, i, all) => (
            <Row key={x.key} icon={x.icon} title={x.title} detail={x.detail} value="›" valueColor={c.textSubtle} last={i === all.length - 1}
              onPress={() => (x.key === 'accounts' ? router.push('/accounts') : open(x.key))} />
          ))}
        </Card>
        <SectionHeader title="About" />
        <Card>
          <Row icon="" title="Privacy policy" value="›" valueColor={c.textSubtle} onPress={() => void Linking.openURL(`${API_URL}/privacy`)} />
          <Row icon="" title="Terms of use" value="›" valueColor={c.textSubtle} onPress={() => void Linking.openURL(`${API_URL}/terms`)} />
          <Row icon="" title="Investing" detail={me?.admin ? 'Only you can see this' : undefined} value={me?.admin ? '›' : 'Coming soon'} valueColor={c.textSubtle} last onPress={() => router.push('/investing')} />
        </Card>
        <Text style={[type.footnote, { color: c.textSubtle, textAlign: 'center', marginTop: space.xl }]}>Pockit {Constants.expoConfig?.version ?? ''}</Text>
      </Screen>
    );
  }

  return (
    <Screen section="more" title={section.title} back>
      {section.key === 'personal' ? <Personal /> : null}
      {section.key === 'money' ? <MoneyPrefs /> : null}
      {section.key === 'appearance' ? (
        <Card style={{ paddingVertical: space.lg, gap: space.lg }}>
          <AppearancePicker />
          <ColourTryout />
        </Card>
      ) : null}
      {section.key === 'accessibility' ? <Accessibility /> : null}
      {section.key === 'notifications' ? (
        <>
          <Card>
            <Toggle title="Bill reminders" detail="9am the day before a bill is due" value={reminders} onChange={changeReminders} disabled={Platform.OS === 'web'} />
            <Toggle title="Budget alerts" detail="At 80% of a budget, and when it goes over" value={alerts} onChange={(v) => void changeNotify('budgetAlerts', v)} disabled={Platform.OS === 'web'} />
            <Toggle title="Weekly summary" detail="Sundays at 6pm" value={weekly} onChange={(v) => void changeNotify('weeklySummary', v)} disabled={Platform.OS === 'web'} last />
          </Card>
          {Platform.OS === 'web' ? <Text style={[type.footnote, { color: c.textMuted, marginTop: space.sm, marginLeft: 4 }]}>Notifications work in the iPhone app.</Text> : null}
          {note ? <Text style={[type.footnote, { color: c.textMuted, marginTop: space.sm, marginLeft: 4 }]} onPress={note.includes('iPhone Settings') ? () => Linking.openSettings() : undefined}>{note}</Text> : null}
        </>
      ) : null}
      {section.key === 'security' ? (
        <>
          <Card>
            <Toggle title={`Lock with ${bio.label}`} detail={bio.ok ? 'When Pockit opens, and after a minute away' : `${bio.label} isn’t set up on this phone`}
              value={faceId} onChange={changeFaceId} disabled={!bio.ok} last={!me?.aiProvider} />
            {me?.aiProvider ? (
              <Toggle title="Pock and receipt scanning" detail={me.aiConsent ? `Uses ${me.aiProvider}. Not used to train its models.` : `Off. Nothing is sent to ${me.aiProvider}.`}
                value={Boolean(me.aiConsent)} onChange={(on) => void setAi(on)} last />
            ) : null}
          </Card>
          {me?.guest ? null : <ChangePassword />}
          <SectionHeader title="Your data" />
          <Card>
            <Row icon="" title="Privacy policy" value="›" valueColor={c.textSubtle} onPress={() => void Linking.openURL(`${API_URL}/privacy`)} />
            {me?.guest ? null : <Row icon="" title="Delete account" detail="Removes your data and disconnects your banks" valueColor={c.negative} value="›" last onPress={() => router.push('/delete-account')} />}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}

export const SECTIONS = [
  { key: 'personal', icon: 'person.crop.circle', title: 'Personal information', detail: 'Name and email' },
  { key: 'money', icon: 'dollarsign.circle', title: 'Money & pay', detail: 'Income, payday, currency, budgets' },
  { key: 'appearance', icon: 'paintbrush', title: 'Appearance', detail: 'Light, dark and colour' },
  { key: 'accessibility', icon: 'textformat.size', title: 'Accessibility', detail: 'Text size, contrast, motion' },
  { key: 'notifications', icon: 'bell', title: 'Notifications', detail: 'Bills, budgets, weekly summary' },
  { key: 'security', icon: 'lock', title: 'Privacy & security', detail: 'Face ID, password, AI, your data' },
  { key: 'accounts', icon: 'building.columns', title: 'Connected accounts', detail: 'Banks and accounts you’ve added' },
] as const;

export function Avatar({ name, size }: { name?: string | null; size: number }) {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: c.section.home.soft }}>
      <Text style={{ fontFamily: font.bold, fontSize: fs(size * 0.4), color: c.section.home.accent }}>{(name ?? 'Y').trim()[0]?.toUpperCase()}</Text>
    </View>
  );
}

/** Your name (what Pockit calls you) and the email you sign in with. */
function Personal() {
  const c = useColors();
  const { me, refresh } = useSession();
  const [name, setName] = useState(me?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      if (!PREVIEW) { await api('/api/settings', { method: 'PATCH', body: { kind: 'profile', displayName: name.trim() } }); await refresh(); }
      setMsg({ ok: true, text: 'Saved.' });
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
        <Field label="Name" value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" editable={!me?.guest} />
        <View>
          <Text style={[type.label, { color: c.textMuted }]}>Email</Text>
          <Text style={[type.body, { color: c.text, marginTop: 6 }]} selectable>{me?.guest ? 'Not set: this is a temporary account' : me?.email}</Text>
        </View>
      </Card>
      {msg ? <Text accessibilityRole="alert" style={[type.footnote, { color: msg.ok ? c.positive : c.negative }]}>{msg.text}</Text> : null}
      {me?.guest ? null : <Button label="Save" loading={busy} disabled={!name.trim() || name.trim() === me?.name} onPress={() => void save()} />}
    </View>
  );
}

/** Income and payday, currency, budgets and which accounts count: each opens where it's changed. */
function MoneyPrefs() {
  const c = useColors();
  const { data } = useSummary();
  const { me } = useSession();
  const income = data?.plan?.income ?? [];
  const p = me?.personalization;
  return (
    <View style={{ gap: space.lg }}>
      <Card>
        <Row icon="" title="Income and payday" detail={income.length ? `${income.map((i) => i.name).join(', ')} · about ${formatMoney(data?.plan?.incomeMinor ?? 0, { cents: false })} a month` : p?.irregularIncome ? 'Varies: added as it arrives' : 'Not set yet'} value="›" valueColor={c.textSubtle} onPress={() => router.push('/bills')} />
        <Row icon="" title="Monthly budgets" detail={(data?.plan?.budgetsMinor ?? 0) > 0 ? `${formatMoney(data!.plan!.budgetsMinor, { cents: false })} a month` : 'Not set yet'} value="›" valueColor={c.textSubtle} onPress={() => router.push('/budget')} />
        <Row icon="" title="Savings each month" detail={(data?.plan?.savingsMinor ?? 0) > 0 ? `${formatMoney(data!.plan!.savingsMinor, { cents: false })} a month` : 'Not set yet'} value="›" valueColor={c.textSubtle} onPress={() => router.push('/plan')} />
        <Row icon="" title="Accounts you spend from" value="›" valueColor={c.textSubtle} onPress={() => router.push('/accounts')} />
        <Row icon="" title="Currency" value={data?.currency ?? 'CAD'} valueColor={c.textMuted} last />
      </Card>
      <SectionHeader title="What Pockit puts first" />
      <Card>
        <Row icon="" title="Your answers from setup" detail={p?.focus.length ? `Focus: ${p.focus.join(', ')}` : 'Not answered yet'} value="Change" valueColor={c.section.home.accent} last onPress={() => router.push('/setup')} />
      </Card>
    </View>
  );
}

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

/** Accent colour: Pockit indigo, or one of a few others. Kept on this device. */
function ColourTryout() {
  const c = useColors();
  const hue = useAccentHue();
  const dark = useIsDark();
  const hues: (number | null)[] = [null, 205, 160, 25, 340];
  const pick = (h: number | null) => { void Haptics.selectionAsync(); setAccentHue(h); void setText('accentHue', h === null ? null : String(h)); };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
      <Text style={[type.body, { color: c.text }]}>Colour</Text>
      <View style={{ flexDirection: 'row', gap: 4 }}>
      {hues.map((h) => {
        const on = hue === h;
        return (
          <Pressable key={String(h)} onPress={() => pick(h)} accessibilityRole="button" accessibilityLabel={h === null ? 'Pockit indigo' : `Colour ${h}`} accessibilityState={{ selected: on }}
            style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: on ? c.text : 'transparent' }}>
            <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: h === null ? (dark ? '#7b7df2' : '#4f4fd6') : dark ? hsl(h, 70, 62) : hsl(h, 70, 42) }} />
          </Pressable>
        );
      })}
      </View>
    </View>
  );
}
