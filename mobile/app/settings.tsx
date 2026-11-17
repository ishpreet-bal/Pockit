import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, Switch, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import Constants from 'expo-constants';
import { Card, Row, Screen, SectionHeader, SegmentedPill } from '@/components/ui';
import { router } from 'expo-router';
import { api, API_URL } from '@/lib/api';
import { biometricsAvailable, confirmWithBiometrics } from '@/lib/lock';
import { getPref, saveAppearance, setPref, setText } from '@/lib/prefs';
import { askForNotifications, checkBudgetAlerts, syncBillReminders, syncWeeklySummary } from '@/lib/reminders';
import { useSummary } from '@/lib/summary';
import { useSession } from '@/lib/session';
import { hsl, setAccentHue, setAppearance, space, type, useAccentHue, useAppearance, useColors, useIsDark, type Appearance } from '@/theme/tokens';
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

  return (
    <Screen section="more" title="Settings" back>
      <GuestBanner />
      <SampleDataBanner />
      <Card style={{ paddingVertical: space.lg, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.section.home.soft }}>
          <Text style={[type.title3, { color: c.section.home.accent }]}>{(me?.name ?? 'Y').trim()[0]?.toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{me?.guest ? 'Looking around' : me?.name ?? 'You'}</Text>
          <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{me?.guest ? 'Sample money on a temporary account' : me?.email}</Text>
        </View>
      </Card>

      <SectionHeader title="Appearance" />
      <Card style={{ paddingVertical: space.lg, gap: space.lg }}>
        <AppearancePicker />
        <ColourTryout />
      </Card>

      <SectionHeader title="Notifications" />
      <Card>
        <Toggle title="Bill reminders" detail="9am the day before a bill is due" value={reminders} onChange={changeReminders} disabled={Platform.OS === 'web'} />
        <Toggle title="Budget alerts" detail="At 80% of a budget, and when it goes over" value={alerts} onChange={(v) => void changeNotify('budgetAlerts', v)} disabled={Platform.OS === 'web'} />
        <Toggle title="Weekly summary" detail="Sundays at 6pm" value={weekly} onChange={(v) => void changeNotify('weeklySummary', v)} disabled={Platform.OS === 'web'} last />
      </Card>
      {Platform.OS === 'web' ? <Text style={[type.footnote, { color: c.textMuted, marginTop: space.sm, marginLeft: 4 }]}>Notifications work in the iPhone app.</Text> : null}
      {note ? <Text style={[type.footnote, { color: c.textMuted, marginTop: space.sm, marginLeft: 4 }]} onPress={note.includes('iPhone Settings') ? () => Linking.openSettings() : undefined}>{note}</Text> : null}

      <SectionHeader title="Privacy & security" />
      <Card>
        <Toggle title={`Lock with ${bio.label}`} detail={bio.ok ? 'When Pockit opens, and after a minute away' : `${bio.label} isn’t set up on this phone`}
          value={faceId} onChange={changeFaceId} disabled={!bio.ok} last={!me?.aiProvider} />
        {me?.aiProvider ? (
          <Toggle title="Pock and receipt scanning" detail={me.aiConsent ? `Uses ${me.aiProvider}. Not used to train its models.` : `Off. Nothing is sent to ${me.aiProvider}.`}
            value={Boolean(me.aiConsent)} onChange={(on) => void setAi(on)} last />
        ) : null}
      </Card>

      <SectionHeader title="More" />
      <Card>
        <Row icon="" title="Investing" detail={me?.admin ? 'Only you can see this' : undefined}
          value={me?.admin ? '›' : 'Coming soon'} valueColor={c.textSubtle} onPress={() => router.push('/investing')} />
        <Row icon="" title="Privacy policy" value="›" valueColor={c.textSubtle} onPress={() => void Linking.openURL(`${API_URL}/privacy`)} />
        <Row icon="" title="Terms of use" value="›" valueColor={c.textSubtle} last={Boolean(me?.guest)} onPress={() => void Linking.openURL(`${API_URL}/terms`)} />
        {me?.guest ? null : <Row icon="" title="Delete account" valueColor={c.negative} value="›" last onPress={() => router.push('/delete-account')} />}
      </Card>
      <Text style={[type.footnote, { color: c.textSubtle, textAlign: 'center', marginTop: space.xl }]}>Pockit {Constants.expoConfig?.version ?? ''}</Text>
    </Screen>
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
