import { supabase } from '@/lib/supabase';
import { createPersistentStore } from '@/store/create-store';
import { getHabits, replaceHabits } from '@/store/habits';

import { fromHabitRow, type RemoteHabit, type RemoteLog } from './mapping';
import { getOutbox, logKey, withoutTracking } from './outbox';

/**
 * How far this device has read each table: the newest server `updated_at` it has seen.
 * Kept per user, so another account on the same device starts from the beginning.
 */
type Cursor = { userId: string | null; habits: string | null; logs: string | null };

const EMPTY: Cursor = { userId: null, habits: null, logs: null };

const cursor = createPersistentStore<Cursor>('sync-cursor', EMPTY, (raw) => ({
  ...EMPTY,
  ...(raw as Partial<Cursor>),
}));

/**
 * `updated_at` is when a write *started*, but it only becomes visible when it commits. A slow
 * write can show up after faster, later ones, with a timestamp older than the cursor. Reading
 * a minute back catches it; rows read twice are applied twice, which changes nothing.
 */
const OVERLAP_MS = 60 * 1000;
/** PostgREST returns at most 1000 rows per request */
const PAGE_SIZE = 1000;

function since(timestamp: string | null) {
  return timestamp ? new Date(new Date(timestamp).getTime() - OVERLAP_MS).toISOString() : null;
}

async function fetchChanged<T extends { updated_at: string }>(
  table: 'habits' | 'habit_logs',
  after: string | null
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = supabase
      .from(table)
      .select('*')
      .order('updated_at')
      .range(from, from + PAGE_SIZE - 1);
    if (after) query = query.gt('updated_at', after);
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data as unknown as T[]));
    if (data.length < PAGE_SIZE) return rows;
  }
}

function newest(rows: { updated_at: string }[], current: string | null) {
  return rows.reduce<string | null>(
    (latest, row) => (!latest || row.updated_at > latest ? row.updated_at : latest),
    current
  );
}

/**
 * Downloads what changed on the server since the last pull and applies it to this device.
 * A row with a change still waiting in the outbox is skipped: the local change is newer, and
 * the next push sends it, so local edits are never overwritten by an older server copy.
 */
export async function pull(userId: string) {
  const start = cursor.get().userId === userId ? cursor.get() : { ...EMPTY, userId };

  // Habits first, so a downloaded check-in always finds its habit
  const habitRows = await fetchChanged<RemoteHabit>('habits', since(start.habits));
  const logRows = await fetchChanged<RemoteLog>('habit_logs', since(start.logs));

  // Read the outbox only now: anything that changed while downloading is protected too
  const pending = getOutbox();
  const habits = new Map(getHabits().map((habit) => [habit.id, habit]));
  let changed = false;

  for (const row of habitRows) {
    if (pending.habits[row.id] !== undefined) continue;
    const existing = habits.get(row.id);
    if (row.deleted_at) {
      if (existing) {
        habits.delete(row.id);
        changed = true;
      }
      continue;
    }
    const habit = fromHabitRow(row, existing);
    if (!existing || JSON.stringify(existing) !== JSON.stringify(habit)) {
      habits.set(row.id, habit);
      changed = true;
    }
  }

  for (const row of logRows) {
    if (pending.logs[logKey(row.habit_id, row.day)] !== undefined) continue;
    const habit = habits.get(row.habit_id);
    // The habit was deleted, here or on the server
    if (!habit) continue;
    const local = habit.log[row.day] ?? 0;
    if (local === row.count) continue;

    const log = { ...habit.log };
    if (row.count === 0) {
      delete log[row.day];
    } else {
      log[row.day] = row.count;
    }
    habits.set(row.habit_id, { ...habit, log });
    changed = true;
  }

  if (changed) {
    // Keep this device's order; habits new to it go at the end, oldest first
    const order = new Map(getHabits().map((habit, index) => [habit.id, index]));
    const next = [...habits.values()].sort(
      (a, b) =>
        (order.get(a.id) ?? Infinity) - (order.get(b.id) ?? Infinity) ||
        a.createdAt.localeCompare(b.createdAt)
    );
    withoutTracking(() => replaceHabits(next));
  }

  cursor.set({
    userId,
    habits: newest(habitRows, start.habits),
    logs: newest(logRows, start.logs),
  });
}
