import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// Provides localStorage on iOS and Android (the browser has its own); the session is kept there
import '@/store/install-storage';
import type { Database } from '@/types/database';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !publishableKey) {
  throw new Error(
    'Missing Supabase settings. Copy .env.example to .env.local, fill it in, then restart Expo.'
  );
}

/** The one Supabase client for the whole app, typed from the database schema */
export const supabase = createClient<Database>(url, publishableKey, {
  auth: {
    storage: localStorage,
    // Keep the user signed in across app launches, refreshing the access token before it expires
    persistSession: true,
    autoRefreshToken: true,
    // Sessions come from email + password and 6-digit codes, never from a URL the app was opened with
    detectSessionInUrl: false,
  },
});

// A native app in the background can't refresh tokens on a timer, so pause refreshing there and
// resume when the app comes back. The browser handles this itself through tab visibility.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
