-- Habits and their daily check-ins. Every row belongs to one user, and Row Level Security
-- makes sure each user can only ever see and change their own rows.

-- ---------------------------------------------------------------------------
-- updated_at, set by the server
-- ---------------------------------------------------------------------------

-- Sync downloads "everything changed since my last pull", so the timestamp must come from the
-- server's clock, never from a phone whose clock may be wrong.
create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- habits
-- ---------------------------------------------------------------------------

create table public.habits (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Generated on the device, so a habit created offline already has its id
  id text not null,
  name text not null check (char_length(name) between 1 and 100),
  -- Empty for habits created before emojis existed
  emoji text not null default '',
  color text not null,
  goal_period text not null check (goal_period in ('day', 'week', 'month')),
  goal_target integer not null check (goal_target > 0),
  -- The running challenge, if any: both set or both null
  challenge_length integer check (challenge_length > 0),
  challenge_start date,
  -- Lengths of the challenges won, in order
  wins integer[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Soft delete: other devices learn about a deletion by downloading this row
  deleted_at timestamptz,

  -- Ids are unique per user, so one user can never collide with another's habit
  primary key (user_id, id),
  check ((challenge_length is null) = (challenge_start is null))
);

-- Sync reads "this user's rows changed after X"
create index habits_user_id_updated_at_idx on public.habits (user_id, updated_at);

create trigger habits_set_updated_at
  before insert or update on public.habits
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- habit_logs: one row per habit per day
-- ---------------------------------------------------------------------------

-- Kept apart from habits so check-ins on different days or habits, made on different
-- devices, never overwrite each other.
create table public.habit_logs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  habit_id text not null,
  day date not null,
  -- Check-ins that day; 0 means undone, and is kept so other devices learn about the undo
  count integer not null check (count >= 0),
  updated_at timestamptz not null default now(),

  primary key (user_id, habit_id, day),
  foreign key (user_id, habit_id) references public.habits (user_id, id) on delete cascade
);

create index habit_logs_user_id_updated_at_idx on public.habit_logs (user_id, updated_at);

create trigger habit_logs_set_updated_at
  before insert or update on public.habit_logs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Access
-- ---------------------------------------------------------------------------

-- Least privilege: signed-out visitors (anon) get nothing, and signed-in users can read,
-- create and change rows but never hard-delete them (deleting is a soft delete). Rows are
-- only removed when the account itself is deleted, through the cascades above.
revoke all on public.habits, public.habit_logs from anon, authenticated;
grant select, insert, update on public.habits, public.habit_logs to authenticated;

alter table public.habits enable row level security;
alter table public.habit_logs enable row level security;

-- (select auth.uid()) instead of auth.uid(): Postgres evaluates it once per query instead of
-- once per row, which Supabase recommends for performance.
create policy "Users can read their own habits"
  on public.habits for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own habits"
  on public.habits for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own habits"
  on public.habits for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can read their own logs"
  on public.habit_logs for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can create their own logs"
  on public.habit_logs for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update their own logs"
  on public.habit_logs for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
