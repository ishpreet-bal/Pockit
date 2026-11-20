import { Redirect, Tabs } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { Text } from '@/components/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Icon } from '@/components/Icon';
import { PockMark } from '@/components/Pock';
import { font, useColors, fs } from '@/theme/tokens';
import { useSession } from '@/lib/session';

/**
 * Three places, nothing more: Home (overview, spending, activity), Goals, and
 * Together. Profile and settings live behind the avatar in each header; Pock
 * behind the chat button next to it. The tab you're on gets a tinted pill.
 */
const TABS: { name: string; title: string; icon: string }[] = [
  { name: 'index', title: 'Home', icon: 'house' },
  { name: 'goals', title: 'Goals', icon: 'target' },
  { name: 'together', title: 'Together', icon: 'person.2' },
];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function TabBar({ state, navigation }: any) {
  const c = useColors();
  const a = c.section.home;
  const insets = useSafeAreaInsets();
  const current = state.routes[state.index]?.name;
  const wide = useWindowDimensions().width >= 1024;
  const go = (name: string, on: boolean) => {
    void Haptics.selectionAsync();
    const route = state.routes.find((r: { name: string }) => r.name === name);
    const event = navigation.emit({ type: 'tabPress', target: route?.key, canPreventDefault: true });
    if (!on && !event.defaultPrevented) navigation.navigate(name);
  };
  // Desktop: the tabs become a sidebar, with the logo on top and room to read.
  if (wide) {
    return (
      <View accessibilityRole="tablist" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 232, paddingTop: 28, paddingHorizontal: 16, gap: 6, backgroundColor: c.surface, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: c.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, marginBottom: 22 }}>
          <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: a.soft }}><PockMark size={22} color={a.accent} /></View>
          <Text style={{ fontFamily: font.bold, fontSize: fs(19), color: c.text }}>Pockit</Text>
        </View>
        {TABS.map((tab) => {
          const on = current === tab.name;
          return (
            <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.title} onPress={() => go(tab.name, on)}
              style={(st) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 46, paddingVertical: 4, paddingHorizontal: 12, borderRadius: 14, backgroundColor: on ? a.soft : (st as { hovered?: boolean }).hovered ? c.surface2 : 'transparent' })}>
              <Icon name={tab.icon} size={20} color={on ? a.accent : c.textMuted} />
              <Text style={{ fontFamily: on ? font.bold : font.medium, fontSize: fs(15), color: on ? c.text : c.textMuted }}>{tab.title}</Text>
            </Pressable>
          );
        })}
      </View>
    );
  }
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10), paddingHorizontal: 24 }}>
      {TABS.map((tab) => {
        const on = current === tab.name;
        return (
          <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.title}
            onPress={() => go(tab.name, on)}
            style={{ flex: 1, alignItems: 'center', gap: 4 }}>
            <View style={{ width: 64, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? a.soft : 'transparent' }}>
              <Icon name={tab.icon} size={22} color={on ? a.accent : c.textMuted} />
            </View>
            <Text style={{ fontFamily: on ? font.bold : font.medium, fontSize: fs(12), color: on ? c.text : c.textMuted }}>{tab.title}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabLayout() {
  const { status, me } = useSession();
  const wide = useWindowDimensions().width >= 1024;
  if (status === 'loading') return null;
  if (status === 'signed-out') return <Redirect href="/welcome" />;
  if (me && !me.setupDone) return <Redirect href="/setup" />;
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift', sceneStyle: wide ? { paddingLeft: 232 } : undefined }}>
      {TABS.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title }} />)}
    </Tabs>
  );
}
