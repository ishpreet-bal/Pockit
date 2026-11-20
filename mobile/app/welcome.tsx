import { useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { PockMark } from '@/components/Pock';
import { Button } from '@/components/form';
import { useSession } from '@/lib/session';
import { webOpen as askWebOpen } from '@/lib/api';
import { space, type, useColors, fs } from '@/theme/tokens';

/** The first screen anyone sees. One sentence about what Pockit does, and two ways in. */
export default function Welcome() {
  const c = useColors();
  const a = c.section.home;
  const insets = useSafeAreaInsets();
  const { enterDemo } = useSession();
  const [opening, setOpening] = useState(false);
  // In a browser while Pockit on the web is in private testing, the way in is the
  // sample-money demo; signing up waits for the iPhone app (or the web launch).
  const [webOpen, setWebOpen] = useState<boolean | null>(Platform.OS === 'web' ? null : true);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    void askWebOpen().then(setWebOpen);
  }, []);
  const look = async () => { setOpening(true); try { await enterDemo(); router.replace('/'); } finally { setOpening(false); } };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, space.lg), paddingHorizontal: space.xl }}>
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <Animated.View entering={FadeInDown.duration(600)} style={{ width: 84, height: 84, borderRadius: 26, backgroundColor: a.soft, alignItems: 'center', justifyContent: 'center' }}>
          <PockMark size={46} color={a.accent} />
        </Animated.View>
        <Animated.Text entering={FadeInDown.delay(150).duration(600)} style={[type.largeTitle, { color: c.text, fontSize: fs(38), lineHeight: 44, marginTop: space.xxl }]}>
          Know what you{'\n'}can spend.
        </Animated.Text>
        <Animated.Text entering={FadeInDown.delay(300).duration(600)} style={[type.body, { color: c.textMuted, marginTop: space.md, lineHeight: 23 }]}>
          Pockit keeps track of your bills, goals and the money you share, so you always know where you stand.
        </Animated.Text>
      </View>
      <Animated.View entering={FadeInDown.delay(450).duration(600)} style={{ gap: space.sm }}>
        {webOpen === false ? (
          <>
            <Button label="Look around with sample money" loading={opening} onPress={() => void look()} />
            <Text style={[type.caption, { color: c.textSubtle, textAlign: 'center', marginTop: space.xs }]}>Pockit on the web is in private testing. No account needed to look around.</Text>
            <Pressable onPress={() => router.push('/sign-in')} accessibilityRole="button" hitSlop={8} style={{ alignSelf: 'center', marginTop: space.xs }}>
              <Text style={[type.caption, { color: c.textMuted }]}>Pockit team? Sign in</Text>
            </Pressable>
          </>
        ) : webOpen === null ? <View style={{ height: 54 }} /> : (
          <>
            <Button label="Get started" onPress={() => router.push('/sign-up')} />
            <Button label="Look around first" variant="secondary" loading={opening} onPress={() => void look()} />
            <Button label="I already have an account" variant="plain" onPress={() => router.push('/sign-in')} />
            <Text style={[type.caption, { color: c.textSubtle, textAlign: 'center', marginTop: space.xs }]}>Free · looking around needs no account</Text>
          </>
        )}
      </Animated.View>
    </View>
  );
}
