import { router } from 'expo-router';
import { Card, formatMoney, Row, Screen } from '@/components/ui';
import { GuestBanner } from '@/components/GuestBanner';
import { moneyTotals, useIncludeInvestments } from '@/components/Money';
import { MoreList } from './more';
import { useSession } from '@/lib/session';
import { useSummary } from '@/lib/summary';
import { TourTarget } from '@/lib/tour';
import { space, useColors } from '@/theme/tokens';

/**
 * Me: everything that isn't on Home, one tap away. All your money first, then
 * the people you share money with, then the tools and settings.
 */
export default function Me() {
  const c = useColors();
  const { me } = useSession();
  const { data, refresh, refreshing } = useSummary();
  const [includeInv] = useIncludeInvestments();
  const money = moneyTotals(data?.home.parts ?? [], includeInv);
  return (
    <Screen section="more" title="Profile" eyebrow={me?.name ?? undefined} back onRefresh={refresh} refreshing={refreshing}>
      <GuestBanner />
      <TourTarget id="me">
        <Card>
          <Row icon="" title="All your money" detail={money.invested ? `Bank ${formatMoney(money.bank, { cents: false })} · invested ${formatMoney(money.invested, { cents: false })}${includeInv ? '' : ' (not counted)'}` : 'Every account, cards and investments'}
            value={data?.home.parts?.length ? formatMoney(money.total, { cents: false }) : '›'} valueColor={data?.home.parts?.length ? c.text : c.textSubtle} last onPress={() => router.push('/accounts')} />
        </Card>
        <Card style={{ marginTop: space.md }}>
          <Row icon="" title="Your plan" detail="Pay, bills, budgets and savings" value="›" valueColor={c.textSubtle} onPress={() => router.push('/plan')} />
          <Row icon="" title="Settings" detail="Account, appearance, reminders, Face ID" value="›" valueColor={c.textSubtle} last onPress={() => router.push('/settings')} />
        </Card>
      </TourTarget>
      <MoreList />
    </Screen>
  );
}
