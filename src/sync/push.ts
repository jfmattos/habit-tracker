import { supabase } from '@/lib/supabase';
import { getHabits } from '@/store/habits';

import { type HabitRow, type LogRow, toHabitRow, toLogRow } from './mapping';
import { clearSent, getOutbox, parseLogKey } from './outbox';

/**
 * Uploads everything in the outbox, then clears what was sent. Throws if the server refuses
 * or can't be reached; the outbox is untouched then, so the next attempt sends it all again.
 * Every write is an upsert or a "set deleted_at", so sending the same change twice is harmless.
 */
export async function push(userId: string) {
  const sent = getOutbox();
  const habits = new Map(getHabits().map((habit) => [habit.id, habit]));

  const habitRows: HabitRow[] = [];
  const deletedIds: string[] = [];
  for (const id of Object.keys(sent.habits)) {
    const habit = habits.get(id);
    if (habit) {
      habitRows.push(toHabitRow(habit, userId));
    } else {
      deletedIds.push(id);
    }
  }

  const logRows: LogRow[] = [];
  for (const key of Object.keys(sent.logs)) {
    const { habitId, day } = parseLogKey(key);
    const habit = habits.get(habitId);
    // A deleted habit's check-ins go with it
    if (habit) logRows.push(toLogRow(habit, day, userId));
  }

  // Order matters: check-ins reference their habit, so habits go first
  if (habitRows.length > 0) {
    const { error } = await supabase.from('habits').upsert(habitRows, { onConflict: 'user_id,id' });
    if (error) throw error;
  }
  if (deletedIds.length > 0) {
    // A soft delete, so other devices learn about it. A habit that never reached the server
    // matches no row, which is fine
    const { error } = await supabase
      .from('habits')
      .update({ deleted_at: new Date().toISOString() })
      .in('id', deletedIds)
      .is('deleted_at', null);
    if (error) throw error;
  }
  if (logRows.length > 0) {
    const { error } = await supabase
      .from('habit_logs')
      .upsert(logRows, { onConflict: 'user_id,habit_id,day' });
    if (error) throw error;
  }

  clearSent(sent);
}
