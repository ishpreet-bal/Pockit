import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Card, formatMoney, Row, Screen, SectionHeader } from '@/components/ui';
import { GuestBanner } from '@/components/GuestBanner';
import { Icon } from '@/components/Icon';
import { moneyTotals, useIncludeInvestments } from '@/components/Money';
import { MoreList } from './more';
import { Avatar, SECTIONS } from './settings';
import { useSession } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { TourTarget } from '@/lib/tour';
import { space, type, useColors } from '@/theme/tokens';

/**
 * Profile: who you are, your money at a glance, and every setting grouped into
 * short sections, each on its own page.
 */
export default function Me() {
  const c = useColors();
  const { me } = useSession();
  const { data, refresh, refreshing } = useSummary();
  const [includeInv] = useIncludeInvestments();
  const money = moneyTotals(data?.home.parts ?? [], includeInv);
  const open = (key: string) => (key === 'accounts' ? router.push('/accounts') : router.push({ pathname: '/settings', params: { section: key } }));
  return (
    <Screen section="more" title="Profile" back onRefresh={refresh} refreshing={refreshing}>
      <GuestBanner />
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
          <Row icon="" title="Your plan" detail="Pay, bills, budgets and savings" value="›" valueColor={c.textSubtle} last onPress={() => router.push('/plan')} />
        </Card>
      </TourTarget>

      <SectionHeader title="Settings" />
      <Card>
        {SECTIONS.filter((x) => x.key !== 'personal').map((x, i, all) => (
          <Row key={x.key} icon={x.icon} title={x.title} detail={x.detail} value="›" valueColor={c.textSubtle} last={i === all.length - 1} onPress={() => open(x.key)} />
        ))}
      </Card>
      <MoreList />
    </Screen>
  );
}
