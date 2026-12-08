import { createPersistentStore } from '@/store/create-store';
import { getHabits, type Habit, subscribeHabits } from '@/store/habits';

import { habitFields } from './mapping';

/**
 * What changed on this device and hasn't reached the server yet. It records *which* rows
 * changed, not how: pushing reads their current value, so ten taps on the same day upload
 * once. Each entry keeps the number of the change that marked it, so a push only clears the
 * entries nothing has touched since it started.
 *
 * Saved to localStorage, so changes made offline survive the app being closed.
 */
export type Outbox = {
  /** Habit ids to upload; an id with no habit on this device is a deletion */
  habits: Record<string, number>;
  /** `${habitId}|${day}` keys of check-in days to upload */
  logs: Record<string, number>;
  /** Increases with every change */
  seq: number;
};

const EMPTY: Outbox = { habits: {}, logs: {}, seq: 0 };

const store = createPersistentStore<Outbox>('sync-outbox', EMPTY, (raw) => ({
  ...EMPTY,
  ...(raw as Partial<Outbox>),
}));

export const getOutbox = store.get;
export const subscribeOutbox = store.subscribe;

export function logKey(habitId: string, day: string) {
  return `${habitId}|${day}`;
}

export function parseLogKey(key: string) {
  const split = key.lastIndexOf('|');
  return { habitId: key.slice(0, split), day: key.slice(split + 1) };
}

export function pendingCount(outbox: Outbox) {
  return Object.keys(outbox.habits).length + Object.keys(outbox.logs).length;
}

export function usePendingCount() {
  return pendingCount(store.useValue());
}

/** Removes what a push sent, unless it changed again while the push was running */
export function clearSent(sent: Outbox) {
  const current = store.get();
  const keep = (entries: Record<string, number>, sentEntries: Record<string, number>) =>
    Object.fromEntries(Object.entries(entries).filter(([key, seq]) => sentEntries[key] !== seq));
  store.set({
    ...current,
    habits: keep(current.habits, sent.habits),
    logs: keep(current.logs, sent.logs),
  });
}

// ---------------------------------------------------------------------------
// Change tracking
// ---------------------------------------------------------------------------

/**
 * Every habit change goes through the habits store, so comparing each new state with the
 * previous one finds everything that changed, without touching the code that makes changes.
 */
let previous = getHabits();
let applyingRemote = false;

/**
 * Runs `change` without recording it. For changes downloaded from the server: recording them
 * would upload them straight back, and every device would echo every change forever.
 */
export function withoutTracking(change: () => void) {
  applyingRemote = true;
  try {
    change();
  } finally {
    applyingRemote = false;
  }
}

subscribeHabits(() => {
  const next = getHabits();
  const before = new Map(previous.map((habit) => [habit.id, habit]));
  const after = new Map(next.map((habit) => [habit.id, habit]));
  previous = next;
  if (applyingRemote) return;

  const outbox = store.get();
  let seq = outbox.seq;
  const habits = { ...outbox.habits };
  const logs = { ...outbox.logs };

  for (const id of before.keys()) {
    if (!after.has(id)) habits[id] = ++seq;
  }

  for (const [id, habit] of after) {
    const old = before.get(id);
    // The stores replace a habit object whenever it changes, so the same object means no change
    if (old === habit) continue;

    if (!old || habitFields(old) !== habitFields(habit)) {
      habits[id] = ++seq;
    }
    const changedDays = changedLogDays(old, habit);
    for (const day of changedDays) logs[logKey(id, day)] = ++seq;
    // A check-in row points at its habit, so the habit must be on the server first
    if (changedDays.length > 0) habits[id] = ++seq;
  }

  if (seq !== outbox.seq) store.set({ habits, logs, seq });
});

function changedLogDays(old: Habit | undefined, habit: Habit) {
  const days = new Set([...Object.keys(old?.log ?? {}), ...Object.keys(habit.log)]);
  return [...days].filter((day) => (old?.log[day] ?? 0) !== (habit.log[day] ?? 0));
}
