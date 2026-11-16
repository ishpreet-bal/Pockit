import { router } from 'expo-router';
import { Card, formatMoney, Row, Screen } from '@/components/ui';
import { GuestBanner } from '@/components/GuestBanner';
import { moneyTotals, useIncludeInvestments } from '@/components/Money';
import { MoreList } from '../more';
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
  const owed = data?.owed && data.owed.minor > 0 ? data.owed : null;
  return (
    <Screen section="more" title="Me" eyebrow={me?.name ?? undefined} onRefresh={refresh} refreshing={refreshing}>
      <GuestBanner />
      <TourTarget id="me">
        <Card>
          <Row icon="" title="All your money" detail={money.invested ? `Bank ${formatMoney(money.bank, { cents: false })} · invested ${formatMoney(money.invested, { cents: false })}${includeInv ? '' : ' (not counted)'}` : 'Every account, cards and investments'}
            value={data?.home.parts?.length ? formatMoney(money.total, { cents: false }) : '›'} valueColor={data?.home.parts?.length ? c.text : c.textSubtle} last onPress={() => router.push('/accounts')} />
        </Card>
        <Card style={{ marginTop: space.md }}>
          <Row icon="" title="Together" detail={owed ? `Split with friends · ${formatMoney(owed.minor, { cents: false })} owed to you` : 'Split with friends and shared spaces'}
            value="›" valueColor={c.textSubtle} last onPress={() => router.push('/together')} />
        </Card>
      </TourTarget>
      <MoreList />
    </Screen>
  );
}
