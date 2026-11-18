import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { Card, formatMoney, Row, Screen, SectionHeader } from '@/components/ui';
import { GuestBanner, SampleDataBanner } from '@/components/GuestBanner';
import { Icon } from '@/components/Icon';
import { moneyTotals, useIncludeInvestments } from '@/components/Money';
import { Avatar, SECTIONS, useSectionSummaries } from './settings';
import { API_URL } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { TourTarget, useTour } from '@/lib/tour';
import { space, type, useColors } from '@/theme/tokens';

/**
 * Profile: who you are and your money at a glance, then every setting in seven
 * groups, each on its own page with a line saying how it's set now. The rest
 * of Pockit's tools sit underneath, apart from the settings.
 */
export default function Me() {
  const c = useColors();
  const { me } = useSession();
  const tour = useTour();
  const { data, refresh, refreshing } = useSummary();
  const [includeInv] = useIncludeInvestments();
  const summaries = useSectionSummaries();
  const money = moneyTotals(data?.home.parts ?? [], includeInv);
  const open = (key: string) => router.push({ pathname: '/settings', params: { section: key } });
  const more = [
    { title: 'Plan a trip', detail: 'Gas cost for a drive or your commute', go: () => router.push('/trip') },
    { title: 'Investing', detail: me?.admin ? 'Only you can see this' : 'Coming soon', go: () => router.push('/investing') },
    { title: 'Import a statement', detail: 'On the website, where every line can be checked', go: () => void Linking.openURL(`${API_URL}/import`) },
    ...(me?.plusEnabled ? [{ title: me.plus ? 'Pockit Plus' : 'Try Pockit Plus free', detail: me.plus ? 'Active. Thanks for supporting Pockit' : 'Unlimited Ask Pock', go: () => router.push('/plus') }] : []),
    { title: 'Take the tour', detail: 'A 30-second look around', go: () => { router.navigate('/'); setTimeout(() => tour.start(), 350); } },
    { title: 'Send feedback', detail: 'Something broken, confusing, or great', go: () => router.push('/feedback') },
    ...(me?.admin ? [
      { title: 'Pockit stats', detail: 'Sign-ups and usage, counts only', go: () => void Linking.openURL(`${API_URL}/admin`) },
      { title: 'Developer', detail: 'Admin tools', go: () => router.push('/dev') },
    ] : []),
  ];
  return (
    <Screen section="more" title="Profile" back onRefresh={refresh} refreshing={refreshing}>
      <GuestBanner />
      <SampleDataBanner />
      <Pressable onPress={() => open('personal')} accessibilityRole="button" accessibilityLabel={`Personal information for ${me?.name ?? 'you'}`}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 14, padding: space.lg, borderRadius: 20, backgroundColor: c.surface, opacity: pressed ? 0.85 : 1 })}>
        <Avatar name={me?.name} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={[type.title3, { color: c.text }]} numberOfLines={1}>{me?.guest ? 'Looking around' : me?.name ?? 'You'}</Text>
          <Text style={[type.footnote, { color: c.textMuted }]} numberOfLines={1}>{me?.guest ? 'Sample money on a temporary account' : me?.email}</Text>
        </View>
        <Icon name="chevron.right" size={12} color={c.textSubtle} />
      </Pressable>

      <TourTarget id="me">
        <SectionHeader title="Your money" />
        <Card>
          <Row icon="" title="All your money" detail={money.invested ? `Bank ${formatMoney(money.bank, { cents: false })} · invested ${formatMoney(money.invested, { cents: false })}${includeInv ? '' : ' (not counted)'}` : 'Every account, cards and investments'}
            value={data?.home.parts?.length ? formatMoney(money.total, { cents: false }) : '›'} valueColor={data?.home.parts?.length ? c.text : c.textSubtle} onPress={() => router.push('/accounts')} />
          <Row icon="" title="Your plan" detail="Pay, bills, budget and savings" value="›" valueColor={c.textSubtle} last onPress={() => router.push('/plan')} />
        </Card>
      </TourTarget>

      <SectionHeader title="Settings" />
      <Card>
        {SECTIONS.map((x, i, all) => (
          <Row key={x.key} icon={x.icon} title={x.title} detail={summaries[x.key]} value="›" valueColor={c.textSubtle} last={i === all.length - 1} onPress={() => open(x.key)} />
        ))}
      </Card>

      <SectionHeader title="More from Pockit" />
      <Card>
        {more.map((x, i) => (
          <Row key={x.title} icon="" title={x.title} detail={x.detail} value="›" valueColor={c.textSubtle} last={i === more.length - 1} onPress={x.go} />
        ))}
      </Card>
      <Text style={[type.footnote, { color: c.textSubtle, textAlign: 'center', marginTop: space.xl }]}>Pockit {Constants.expoConfig?.version ?? ''}</Text>
    </Screen>
  );
}
