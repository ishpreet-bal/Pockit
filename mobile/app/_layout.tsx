import { useEffect } from 'react';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, PlusJakartaSans_400Regular, PlusJakartaSans_400Regular_Italic, PlusJakartaSans_500Medium, PlusJakartaSans_500Medium_Italic, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans';
import { ReducedMotionConfig, ReduceMotion } from 'react-native-reanimated';
import { setA11y, setAccentHue, setAppearance, useA11y, useColors, useIsDark, type Motion, type TextSize } from '@/theme/tokens';
import { getAppearance, getText } from '@/lib/prefs';
import { SessionProvider } from '@/lib/session';
import { SummaryProvider } from '@/lib/summary';
import { AppLock } from '@/lib/lock';
import { TourProvider } from '@/lib/tour';
import { Platform } from 'react-native';

// In the browser: no word left hanging alone on a line, and a long unbroken word
// (a reference number) wraps instead of running off the screen.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('pk-text')) {
  const style = document.createElement('style');
  style.id = 'pk-text';
  style.textContent = '*{text-wrap:pretty;overflow-wrap:break-word}';
  document.head.appendChild(style);
}

export { ErrorBoundary } from 'expo-router';
export const unstable_settings = { initialRouteName: '(tabs)' };

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_400Regular_Italic, PlusJakartaSans_500Medium, PlusJakartaSans_500Medium_Italic, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  // A font that fails to load must not leave a blank screen; the system font stands in.
  const loaded = fontsLoaded || Boolean(fontError);
  const c = useColors();
  const dark = useIsDark();

  useEffect(() => { void getAppearance().then(setAppearance); }, []);
  // The accent colour picked in Settings, if any (Pockit green otherwise).
  useEffect(() => { void getText('accentHue').then((v) => { const h = v === null ? NaN : Number(v); if (Number.isFinite(h)) setAccentHue(h); }); }, []);
  // Text size, contrast and motion chosen in Settings → Accessibility.
  useEffect(() => {
    void Promise.all([getText('textSize'), getText('contrast'), getText('motion')]).then(([t, h, m]) => {
      setA11y({
        ...(t && ['small', 'default', 'large', 'xlarge'].includes(t) ? { textSize: t as TextSize } : {}),
        highContrast: h === 'high',
        ...(m && ['standard', 'reduced', 'off'].includes(m) ? { motion: m as Motion } : {}),
      });
    });
  }, []);
  const { motion } = useA11y();
  useEffect(() => { if (loaded) void SplashScreen.hideAsync(); }, [loaded]);
  if (!loaded) return null;

  // Navigation chrome takes the same colours as the screens so nothing flashes.
  const base = dark ? DarkTheme : DefaultTheme;
  const theme = { ...base, colors: { ...base.colors, background: c.bg, card: c.bg, text: c.text, border: c.border, primary: c.section.home.accent } };

  return (
    <SessionProvider>
      <SummaryProvider>
      <ThemeProvider value={theme}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        {/* Reduce motion: every animation jumps to where it ends. Standard follows the phone's own setting. */}
        <ReducedMotionConfig mode={motion === 'standard' ? ReduceMotion.System : ReduceMotion.Always} />
        <AppLock>
        <TourProvider>
        <Stack screenOptions={{ headerShown: false, animation: motion === 'off' ? 'none' : motion === 'reduced' ? 'fade' : 'slide_from_right', contentStyle: { backgroundColor: c.bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="welcome" options={{ animation: 'fade' }} />
          <Stack.Screen name="sign-up" />
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="setup" options={{ gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="transactions" />
          <Stack.Screen name="add" options={{ presentation: 'modal' }} />
          <Stack.Screen name="new-goal" options={{ presentation: 'modal' }} />
          <Stack.Screen name="bills" />
          <Stack.Screen name="goal/[id]" />
          <Stack.Screen name="search" />
          <Stack.Screen name="stock/[symbol]" />
          <Stack.Screen name="pock" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="plus" options={{ presentation: 'modal' }} />
          <Stack.Screen name="dev" />
          <Stack.Screen name="learn" />
          <Stack.Screen name="budget" />
          <Stack.Screen name="trends" />
          <Stack.Screen name="more" />
          <Stack.Screen name="accounts" />
          <Stack.Screen name="spaces" />
          <Stack.Screen name="trip" />
          <Stack.Screen name="plan" />
          <Stack.Screen name="me" />
          <Stack.Screen name="calendar" />
          <Stack.Screen name="vehicle" options={{ presentation: 'modal' }} />
          <Stack.Screen name="holdings" />
          <Stack.Screen name="txn/[id]" />
          <Stack.Screen name="bank-remove/[id]" />
          <Stack.Screen name="bank-review/[id]" />
          <Stack.Screen name="categorize" />
          <Stack.Screen name="owed" />
          <Stack.Screen name="delete-account" options={{ presentation: 'modal' }} />
          <Stack.Screen name="feedback" options={{ presentation: 'modal' }} />
        </Stack>
        </TourProvider>
        </AppLock>
      </ThemeProvider>
      </SummaryProvider>
    </SessionProvider>
  );
}
