import { Redirect, Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Icon } from '@/components/Icon';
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
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', backgroundColor: c.surface, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10), paddingHorizontal: 24 }}>
      {TABS.map((tab) => {
        const on = current === tab.name;
        return (
          <Pressable key={tab.name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={tab.title}
            onPress={() => {
              void Haptics.selectionAsync();
              const route = state.routes.find((r: { name: string }) => r.name === tab.name);
              const event = navigation.emit({ type: 'tabPress', target: route?.key, canPreventDefault: true });
              if (!on && !event.defaultPrevented) navigation.navigate(tab.name);
            }}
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
  if (status === 'loading') return null;
  if (status === 'signed-out') return <Redirect href="/welcome" />;
  if (me && !me.setupDone) return <Redirect href="/setup" />;
  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, animation: 'shift' }}>
      {TABS.map((tab) => <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title }} />)}
    </Tabs>
  );
}
