import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { AddFab, HeaderActions, Loading, PreviewBadge, Screen, SegmentedPill, StaleNote } from '@/components/ui';
import { GuestBanner, SampleDataBanner } from '@/components/GuestBanner';
import { Overview } from '@/components/home/Overview';
import { SpendingView } from '@/components/home/SpendingView';
import { Activity } from '@/components/home/Activity';
import { TourTarget, useTour } from '@/lib/tour';
import { useSession, PREVIEW } from '@/lib/session';
import { pendingBank, resumeClaimed } from '@/lib/bank';
import { useSummary } from '@/lib/summary';
import { space } from '@/theme/tokens';

const VIEWS = ['Overview', 'Spending', 'Activity'] as const;
type View_ = (typeof VIEWS)[number];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const todayLine = (iso: string) => { const t = new Date(`${iso}T12:00:00Z`); return `${DAYS[t.getUTCDay()]}, ${MON[t.getUTCMonth()]} ${t.getUTCDate()}`; };

// Once per app launch at most, so dismissing it never brings it straight back.
let tourOffered = false;

/**
 * Home: three views of your money in one place. Overview (what you can spend,
 * this month, what's coming), Spending (budgets, breakdown, trends, recurring)
 * and Activity (every transaction, searchable and filterable).
 */
export default function Home() {
  const { me, demo } = useSession();
  const tour = useTour();
  const params = useLocalSearchParams<{ view?: string; account?: string; from?: string }>();
  const { data, error, refreshing, refresh } = useSummary();
  const [view, setView] = useState<View_>('Overview');
  const [category, setCategory] = useState<{ id: string; name: string } | null>(null);
  const [categoryDates, setCategoryDates] = useState<{ start: string; end: string } | null>(null);

  useEffect(() => {
    const v = VIEWS.find((x) => x.toLowerCase() === params.view?.toLowerCase());
    if (v) setView(v);
  }, [params.view]);

  // Only while Home is the screen in front. In the browser Home stays mounted
  // under a screen opened directly (a link to /app/budget), and the tour used to
  // dim that screen instead, covering its buttons.
  const [focused, setFocused] = useState(false);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  useEffect(() => {
    if (tourOffered || !me || !data || !focused) return;
    if (demo || me.tourDone === false) {
      tourOffered = true;
      const t = setTimeout(() => tour.offer(), 900);
      return () => clearTimeout(t);
    }
  }, [me, demo, data, focused]);
  // A bank connection was started and Pockit reloaded while they were at the bank: finish it.
  useEffect(() => {
    if (!me || me.guest || !pendingBank()) return;
    const t = setTimeout(() => { if (!resumeClaimed()) router.push('/accounts'); }, 500);
    return () => clearTimeout(t);
  }, [me]);

  const first = me?.name?.split(' ')[0];
  return (
    <Screen section="home" title={first ? `Hi ${first}` : 'Home'} eyebrow={data?.space?.shared ? `${data.space.name} · shared` : data ? todayLine(data.today) : undefined}
      right={<HeaderActions />} onRefresh={refresh} refreshing={refreshing} floating={view !== 'Overview' ? <AddFab /> : undefined}>
      {PREVIEW ? <PreviewBadge /> : null}
      <GuestBanner />
      <SampleDataBanner onCleared={refresh} />
      <StaleNote message={data ? error : null} />
      <TourTarget id="views" style={{ marginTop: space.sm, marginBottom: space.lg }}>
        <SegmentedPill options={VIEWS} value={view} onChange={(v) => { setView(v); if (v !== 'Activity') { setCategory(null); setCategoryDates(null); } }} />
      </TourTarget>
      {!data ? <Loading error={error} /> : (
        // Each view eases in when you switch to it.
        <Animated.View key={view} entering={FadeIn.duration(260)}>
          {view === 'Overview' ? <Overview d={data} onSeeActivity={() => setView('Activity')} />
            : view === 'Spending' ? <SpendingView d={data} onCategory={(id, name, period) => { setCategory({ id, name }); setCategoryDates(period); setView('Activity'); }} />
            : <Activity key={`${params.account ?? ''}${params.from ?? ''}${categoryDates?.start ?? ''}`} initialCategory={category} initialAccount={params.account ? { id: params.account, name: data.cardDetail?.find((x) => x.id === params.account)?.name ?? data.home.parts?.find((x) => x.id === params.account)?.name ?? 'Account' } : null} initialFrom={params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from) ? params.from : categoryDates?.start ?? null} initialTo={categoryDates?.end ?? null} />}
        </Animated.View>
      )}
      <View style={{ height: space.xl }} />
    </Screen>
  );
}
