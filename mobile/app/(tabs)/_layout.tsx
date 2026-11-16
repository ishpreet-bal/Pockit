import { Redirect, Tabs } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Icon } from '@/components/Icon';
import { font, useColors } from '@/theme/tokens';
import { useSession } from '@/lib/session';

/**
 * Five tabs with a word under each (Together is its own tab: splits and shared money). The one you're on sits in a green pill with a
 * bold label, so it's obvious where you are. Pock opens from Home's big button
 * (and from anywhere you see "Ask Pock"); "Me" holds everything else.
 */
const TABS: { name: string; title: string; icon: string }[] = [
  { name: 'index', title: 'Home', icon: 'house' },
  { name: 'spending', title: 'Spending', icon: 'list.bullet' },
  { name: 'together', title: 'Together', icon: 'person.2' },
  { name: 'goals', title: 'Goals', icon: 'target' },
  { name: 'me', title: 'Me', icon: 'person.crop.circle' },
];

export default function TabLayout() {
  const c = useColors();
  const a = c.section.home.accent;
  const soft = c.section.home.soft;
  const { status, me } = useSession();

  // The tabs are only for someone signed in who has been through setup.
  if (status === 'loading') return null;
  if (status === 'signed-out') return <Redirect href="/welcome" />;
  if (me && !me.setupDone) return <Redirect href="/setup" />;

  return (
    <Tabs
      screenListeners={{ tabPress: () => { void Haptics.selectionAsync(); } }}
      screenOptions={{
        headerShown: false,
        animation: 'shift',
        tabBarShowLabel: true,
        tabBarActiveTintColor: a,
        tabBarInactiveTintColor: c.textMuted,
        tabBarLabelStyle: { fontSize: 12, marginTop: 4 },
        tabBarStyle: { position: 'absolute', backgroundColor: c.surface, borderTopColor: c.border, borderTopWidth: StyleSheet.hairlineWidth, elevation: 0, height: 88, paddingTop: 10 },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: tab.title,
            tabBarAccessibilityLabel: tab.title,
            tabBarLabel: ({ focused, color }) => (
              <Text style={{ fontFamily: focused ? font.bold : font.medium, fontSize: 12, color, marginTop: 4 }}>{tab.title}</Text>
            ),
            tabBarIcon: ({ color, focused }) => (
              <View style={{ width: 54, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? soft : 'transparent' }}>
                <Icon name={tab.icon} size={22} color={color as string} />
              </View>
            ),
          }}
        />
      ))}
      {/* Open from elsewhere; no tab of their own. */}
      <Tabs.Screen name="ask" options={{ href: null }} />
    </Tabs>
  );
}
