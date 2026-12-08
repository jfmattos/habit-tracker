import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { AppState, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { CelebrationOverlay } from '@/components/celebration-overlay';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { syncReminders } from '@/lib/reminders';
import { useAuth, useSignedIn } from '@/store/auth';
import { subscribeHabits } from '@/store/habits';
import { subscribeSettings } from '@/store/settings';
import { startSync } from '@/sync/sync';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const { status } = useAuth();
  const signedIn = useSignedIn();

  useEffect(() => {
    // Reminder texts depend on what's done today, so rebuild them whenever anything changes
    syncReminders();
    const unsubscribeHabits = subscribeHabits(syncReminders);
    const unsubscribeSettings = subscribeSettings(syncReminders);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncReminders();
    });
    // Uploads changes in the background; screens keep reading and writing the local stores
    const stopSync = startSync();
    return () => {
      stopSync();
      unsubscribeHabits();
      unsubscribeSettings();
      appState.remove();
    };
  }, []);

  return (
    // Needed by react-native-gesture-handler (swipe to delete on the Today screen)
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        {/* Wait for the saved session before choosing, so a signed-in user never sees sign-in flash */}
        {status !== 'loading' && (
          <Stack>
            {/* Login is required: every screen but sign-in needs a session, and flipping a guard
                sends the user to the other group, clearing the history behind them */}
            <Stack.Protected guard={signedIn}>
              <Stack.Screen name="index" options={{ headerShown: false }} />
              <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
              <Stack.Screen name="habit/[id]" options={{ headerBackTitle: 'Today' }} />
              <Stack.Screen name="progress" options={{ title: 'Progress', headerBackTitle: 'Today' }} />
              <Stack.Screen name="settings" options={{ title: 'Settings', headerBackTitle: 'Today' }} />
              <Stack.Screen
                name="habit-form"
                // A standard modal, not a formSheet: the form scrolls, and scrolling content
                // inside a full-height formSheet didn't work on iOS
                options={{ presentation: 'modal', headerShown: false }}
              />
            </Stack.Protected>
            <Stack.Protected guard={!signedIn}>
              <Stack.Screen name="sign-in" options={{ headerShown: false, animation: 'fade' }} />
            </Stack.Protected>
          </Stack>
        )}
        <CelebrationOverlay />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
