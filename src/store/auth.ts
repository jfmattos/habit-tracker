import { supabase } from '@/lib/supabase';

import { createStore } from './create-store';

export type AuthState = {
  /** 'loading' until the saved session has been read from the device */
  status: 'loading' | 'signed-out' | 'signed-in';
  email: string | null;
  /**
   * True between verifying a password reset code and saving the new password. Verifying the
   * code already signs the user in, so the app keeps them on the sign-in screen until then.
   */
  recovering: boolean;
};

const store = createStore<AuthState>({ status: 'loading', email: null, recovering: false });

export const getAuth = store.get;
export const subscribeAuth = store.subscribe;

export function useAuth() {
  return store.useValue();
}

/** Signed in, and not halfway through a password reset: the app's screens can open */
export function useSignedIn() {
  const auth = useAuth();
  return auth.status === 'signed-in' && !auth.recovering;
}

export function setRecovering(recovering: boolean) {
  store.set({ ...store.get(), recovering });
}

// The session lives in localStorage, so this fires INITIAL_SESSION right away, even offline.
// supabase-js waits for this callback to return, so it must stay synchronous: calling other
// supabase.auth methods from inside it can deadlock.
supabase.auth.onAuthStateChange((_event, session) => {
  store.set({
    status: session ? 'signed-in' : 'signed-out',
    email: session?.user.email ?? null,
    recovering: session ? store.get().recovering : false,
  });
});
