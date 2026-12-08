-- Value checks the first migration left out. The publishable key ships inside the app, so
-- anyone can call the API directly and skip the app's own validation: the database is the
-- last line of defense against junk or oversized data.
--
-- The limits are deliberately looser than the app's UI (a 40-character name, goals up to 31,
-- counts capped at the goal). They stop abuse, not normal use, so a future UI change such as
-- a higher goal limit doesn't also need a database migration.

alter table public.habits
  -- Presets and the color sliders both produce uppercase #RRGGBB; accept either case
  add constraint habits_color_format check (color ~* '^#[0-9a-f]{6}$'),
  -- One emoji can take several code points (skin tones, ZWJ sequences such as families),
  -- so allow a little room while still ruling out pasted text
  add constraint habits_emoji_length check (char_length(emoji) <= 32),
  add constraint habits_goal_target_max check (goal_target <= 100),
  add constraint habits_challenge_length_max check (challenge_length <= 365),
  -- Each win is a challenge length, so it follows the same bounds; no nulls inside the array
  add constraint habits_wins_values check (
    array_position(wins, null) is null
    and 0 < all (wins)
    and 365 >= all (wins)
  ),
  add constraint habits_wins_count check (cardinality(wins) <= 1000);

alter table public.habit_logs
  add constraint habit_logs_count_max check (count <= 100);
