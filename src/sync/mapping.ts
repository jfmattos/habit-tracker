import { type Goal, type Habit, trackingFor } from '@/store/habits';
import type { Database } from '@/types/database';

type Tables = Database['public']['Tables'];
export type HabitRow = Tables['habits']['Insert'];
export type LogRow = Tables['habit_logs']['Insert'];
export type RemoteHabit = Tables['habits']['Row'];
export type RemoteLog = Tables['habit_logs']['Row'];

/**
 * A habit as a database row. The check-in log is not part of it (each day is its own
 * habit_logs row), and `kind`/`target` are left out because they're derived from the goal.
 */
export function toHabitRow(habit: Habit, userId: string): HabitRow {
  return {
    user_id: userId,
    id: habit.id,
    name: habit.name,
    emoji: habit.emoji,
    color: habit.color,
    goal_period: habit.goal.period,
    goal_target: habit.goal.target,
    challenge_length: habit.challenge?.length ?? null,
    challenge_start: habit.challenge?.startKey ?? null,
    wins: habit.wins,
    created_at: habit.createdAt,
    // Uploading a habit that exists on this device also brings it back if it was deleted elsewhere
    deleted_at: null,
  };
}

/** The fields that live in the habits table, to tell a habit edit apart from a check-in */
export function habitFields(habit: Habit) {
  return JSON.stringify(toHabitRow(habit, ''));
}

/** A day's check-ins. 0 is a real value: it tells other devices the day was undone */
export function toLogRow(habit: Habit, day: string, userId: string): LogRow {
  return { user_id: userId, habit_id: habit.id, day, count: habit.log[day] ?? 0 };
}

/** A downloaded habit as the app's Habit, keeping the check-ins this device already has */
export function fromHabitRow(row: RemoteHabit, existing: Habit | undefined): Habit {
  const goal: Goal = { period: row.goal_period as Goal['period'], target: row.goal_target };
  return {
    id: row.id,
    name: row.name,
    emoji: row.emoji,
    color: row.color,
    goal,
    ...trackingFor(goal),
    log: existing?.log ?? {},
    challenge:
      row.challenge_length && row.challenge_start
        ? { length: row.challenge_length, startKey: row.challenge_start }
        : null,
    wins: row.wins,
    createdAt: existing?.createdAt ?? row.created_at,
  };
}
