import { AppState } from 'react-native';

import { supabase } from '@/lib/supabase';
import { getAuth, subscribeAuth } from '@/store/auth';
import { createStore } from '@/store/create-store';

import { getOutbox, pendingCount, subscribeOutbox } from './outbox';
import { pull } from './pull';
import { push } from './push';

/** Wait for a pause in changes, so a burst of taps becomes one upload */
const DEBOUNCE_MS = 2000;
/** After a failure, wait 5 s, then 10 s, 20 s... up to 5 minutes */
const RETRY_MIN_MS = 5000;
const RETRY_MAX_MS = 5 * 60 * 1000;
/** After an upload, also check for changes from other devices, but not more often than this */
const PULL_AFTER_PUSH_MS = 30 * 1000;

export type SyncStatus = {
  syncing: boolean;
  /** Why the last attempt failed; cleared by the next success */
  error: string | null;
  lastSyncedAt: string | null;
};

const status = createStore<SyncStatus>({ syncing: false, error: null, lastSyncedAt: null });

export function useSyncStatus() {
  return status.useValue();
}

let timer: ReturnType<typeof setTimeout> | null = null;
let running = false;
/** A change arrived during an upload, so run again when it ends */
let again = false;
let failures = 0;
/** Download on the next run, not only upload */
let pullWanted = false;
let lastPullAt = 0;

/**
 * Asks for a sync after `delay` ms, replacing any sync already planned. `pull` also downloads
 * changes from other devices.
 */
function schedule(delay: number, { pull: withPull = false } = {}) {
  if (withPull) pullWanted = true;
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, delay);
}

async function run() {
  timer = null;
  if (running) {
    again = true;
    return;
  }
  if (getAuth().status !== 'signed-in') return;
  const hasChanges = pendingCount(getOutbox()) > 0;
  if (!hasChanges && !pullWanted) return;

  running = true;
  status.set({ ...status.get(), syncing: true });
  try {
    // Reads the saved session: no network needed, and it refreshes the token if it's expired
    const { data } = await supabase.auth.getSession();
    const userId = data.session?.user.id;
    if (!userId) return;

    // Upload first: the server then has this device's changes before others' are applied here
    if (hasChanges) await push(userId);
    if (pullWanted || Date.now() - lastPullAt > PULL_AFTER_PUSH_MS) {
      pullWanted = false;
      await pull(userId);
      lastPullAt = Date.now();
    }
    failures = 0;
    status.set({ syncing: false, error: null, lastSyncedAt: new Date().toISOString() });
  } catch (error) {
    failures += 1;
    // The download didn't happen, so the retry must do it
    if (Date.now() - lastPullAt > PULL_AFTER_PUSH_MS) pullWanted = true;
    status.set({ ...status.get(), syncing: false, error: describe(error) });
    // Retry later on our own; the next change or the app coming back also tries sooner
    schedule(Math.min(RETRY_MIN_MS * 2 ** (failures - 1), RETRY_MAX_MS));
  } finally {
    running = false;
    if (status.get().syncing) status.set({ ...status.get(), syncing: false });
    if (again) {
      again = false;
      schedule(0);
    }
  }
}

function describe(error: unknown) {
  const message =
    error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error);
  return /fetch|network/i.test(message) ? 'Offline' : message;
}

/**
 * Starts syncing in the background. Called once from the root layout; returns a cleanup.
 * The screens never wait for this: they read and write the local stores as before.
 */
export function startSync() {
  const unsubscribeOutbox = subscribeOutbox(() => {
    if (pendingCount(getOutbox()) > 0) schedule(DEBOUNCE_MS);
  });
  // Signing in uploads anything still waiting and downloads the account's habits
  const unsubscribeAuth = subscribeAuth(() => {
    if (getAuth().status === 'signed-in') schedule(0, { pull: true });
  });
  const appState = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      // Back in the app: another device may have changed something meanwhile
      schedule(0, { pull: true });
    } else if (timer && pendingCount(getOutbox()) > 0) {
      // Going to the background: send now rather than risk the app being closed first
      schedule(0);
    }
  });
  schedule(0, { pull: true });

  return () => {
    unsubscribeOutbox();
    unsubscribeAuth();
    appState.remove();
    if (timer) clearTimeout(timer);
  };
}
