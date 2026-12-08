# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Project

Habit Tracker: an Expo app (iOS, Android, web from one codebase) for tracking daily habits. Today all data is local to the device. A Supabase backend is being added, with required email + password login and local-first sync. The schema lives in `supabase/migrations/`. Only habits and their daily check-ins sync; settings (reminders, sound, recent emojis) stay on each device, by the owner's decision. Store only what can't be derived: streaks, perfect days, goals met and `kind`/`target` are computed, not columns. Sync is last-write-wins per row, and a day's check-ins are stored as that day's total, so two devices adding check-ins to the same habit on the same day while offline keep only one total. The owner accepts this for a personal app.

The app is designed with a product framework the owner applies to every app. Keep new work inside it:

- **Core function**: create and track habits.
- **Core loop**: every check-in is rewarded with an animation, haptics and a sound. Winning a challenge, meeting a weekly/monthly goal or completing every habit for the day triggers a full-screen celebration.
- **Accessory features**: per-habit goals (per day, week or month), emojis and custom colors, plus a Progress screen with a habit-by-day grid, stats and a History log.
- **Surface area**: 5–7 screens at most. There are 7 now, which is the limit: Sign-in, Today, Onboarding, Habit detail, Habit form, Progress and Settings. The celebration is an overlay, not a screen. Prefer extending an existing screen over adding a new one.
- **Retention hook**: challenges (3 → 7 → 14 → 30 days), trophies (challenges + perfect days + goals met), plus local reminders each morning and evening.

All app content stays in **English**: UI copy, notification texts, code, comments and commit messages. This holds even when the owner writes requests in Portuguese.

The project tracks the Expo SDK that the App Store build of Expo Go runs, currently **SDK 58**. Expo Go on iOS only runs the latest SDK, so when it moves on, the project must be upgraded too. Use the v58 docs (`https://docs.expo.dev/versions/v58.0.0/`).

## Commands

There is no test suite. Verify changes with:

```bash
npx tsc --noEmit   # typecheck
npx expo lint      # lint
npx expo-doctor    # dependency/config checks
npx expo export    # confirms iOS, Android and web all bundle
```

After adding or renaming a route, start `npx expo start` once before running `tsc`: typed routes are generated into `.expo/types/router.d.ts` by the dev server.

Do not run `npm run reset-project`: it is the leftover template script and would move `src/` into `example/`.

The Supabase CLI is a dev dependency (`npx supabase ...`), and this folder is linked to the remote project. Change the database only through new migration files (`npx supabase migration new <name>`), never by editing an applied migration or using the dashboard. CLI v3 targets a local Docker stack by default (there is no Docker here), so pass `--remote`: run `npx supabase db push --remote --dry-run` before `db push --remote`.

## Environment

- Node is installed via nvm. In a non-interactive shell, prefix commands with `PATH=~/.nvm/versions/node/v24.22.0/bin:$PATH`.
- The Mac has no Xcode, so there is no iOS simulator. Test on the web (`http://localhost:8081`) or on an iPhone via Expo Go (`npx expo start --lan`, then scan the QR code).
- The target runtime is **Expo Go on iPhone**, for the long term. The owner will not get an Apple Developer account, so there are no iOS development builds, TestFlight or App Store builds. Only use libraries that Expo Go already includes, and nothing that needs a development build or a custom native config plugin.
- EAS is linked to `@jfmattos/habit-tracker`, but only Android builds are possible without the Apple account.

## Architecture

- **Routing** (`src/app/`): a single root `Stack` in `_layout.tsx`, with no tabs. Today redirects to `onboarding` when `settings.onboarded` is false and there are no habits. Edit and delete for a habit live in the `habit/[id]` header, not the screen body. `habit-form` (create, or edit with `?id=`) must stay a standard `modal`: scrolling inside a full-height `formSheet` didn't work on iOS in Expo Go. Buttons inside a `SwipeToDelete` card check `useSwipeGuard()` so the end of a swipe isn't taken as a tap.
- **Auth**: login is required. `src/lib/supabase.ts` is the one client; it keeps the session in the same `localStorage` as the stores, so the app opens signed in offline. `src/store/auth.ts` mirrors the session through `onAuthStateChange`; keep that callback synchronous, because supabase-js awaits it and calling `supabase.auth` from inside it can deadlock. `_layout.tsx` renders nothing under the splash overlay until the session is read, then splits the screens into two `Stack.Protected` groups on `useSignedIn()`. Account actions (sign in/up, change password, sign out, and a reset with an emailed one-time code that is hidden behind `PASSWORD_RESET_ENABLED` until a custom SMTP sender is set up, because the free plan's built-in sender can't use a custom template) live in `src/lib/account.ts` and return a friendly error message or null. Verifying a reset code signs the user in, so `recovering` keeps them on Sign-in until the new password is saved. Sign-out uses `scope: 'local'` so it works offline. Confirm email is off in Supabase by the owner's decision, so sign-up signs in at once.
- **Sync** (`src/sync/`), local-first: screens only read and write the local stores, and never wait for the network. `outbox.ts` subscribes to the habits store and diffs each new state against the previous one, recording which habits and which `habitId|day` check-ins changed (a habit missing locally means a deletion). The outbox is persisted, records *which* rows changed rather than how, and stamps each entry with a sequence number so a push only clears entries nothing touched since it started. `push.ts` uploads the current values: habits first (check-in rows reference them, so a changed day also marks its habit), then soft deletes (`deleted_at`), then check-ins, where an undone day is uploaded as `count: 0`. Every write is an upsert, so resending is harmless. `pull.ts` downloads rows whose server `updated_at` is past a per-user cursor (reading 1 minute back, because a slow write can commit after faster ones with an older timestamp) and applies them through `withoutTracking`, so downloaded changes are never queued and echoed back. A row with a change still in the outbox is skipped: the pending local change wins and the next push sends it. `sync.ts` decides when: it pushes 2 s after the last change and when the app goes to the background, and it pushes then pulls on launch, on sign-in and when the app comes back (plus at most every 30 s after a push), retrying failures with backoff (5 s doubling to 5 min). Settings → Account shows the pending count. Uploading the history that predates sign-in is not built yet.
- **Stores** (`src/store/`): module-level values read through `useSyncExternalStore`, with no provider. `habits` and `settings` persist to `localStorage`; `habits.ts` has a `migrate` function for older formats. All habit changes go through `store.set` in `habits.ts`. `celebration` is in memory only.
- **Habit model**: `goal` is `{ period: 'day' | 'week' | 'month', target }`. `kind`/`target` are derived from it by `trackingFor`, so inputs set `goal`, never `kind`/`target`. Use `isSatisfied` (`src/lib/goals.ts`), not `isDone`, for "done today", perfect days and reminders, because it also counts a met weekly or monthly goal. `ChallengeTiers` (3, 7, 14, 30) is the suggested path; `ChallengeLengths` adds 21 for picking by hand.
- **Check-ins go through `src/lib/check-in.ts`** (`logOnce`, `undoOnce`, `cycleDay`), never straight to `setCount`, so the reward (`src/lib/feedback.ts`) and the celebration fire. Celebration priority: `'challenge'` > `'goal'` > `'perfect-day'`.
- **Progress percentages** (`src/lib/stats.ts`) are measured against the whole rolling 7- or 30-day period, not only the days since a habit was created: 3 done days of a 3-day-old habit is 3/30 = 10%. The owner asked for this explicitly.
- **Sounds** in `assets/sounds/` are generated by `scripts/generate-sounds.mjs`. Change the script and re-run it; don't edit the WAV files.
- **Reminders** (`src/lib/reminders.ts`) are local notifications through `expo-notifications`. `syncReminders()` reschedules the next 7 days on every store change and when the app returns to the foreground.
- **Platform splits** (keep them): `install-storage.ts` provides `localStorage` on native through `expo-sqlite`; the `.web.ts` version is empty because importing `expo-sqlite` on web breaks the dev bundle. `reminders.web.ts` is a no-op so `expo-notifications` never loads in the browser. After adding a `.web.ts` file, restart Metro with `--clear`.
- **Dates** (`src/lib/dates.ts`): day keys are local-time `YYYY-MM-DD` strings, compared lexically. Months are 0-based. Weeks start on Monday everywhere.
- **Theming**: use `useTheme()` and `ThemedText`/`ThemedView`. Never hard-code white text on a habit color; use `textOn(color)`. A partly done day uses the habit color with alpha `59` (`${color}59`).
- **Web**: `web.output` stays `"single"` (SPA). Server output caused hydration mismatches between light and dark themes. Use `@/hooks/use-color-scheme`, not React Native's `useColorScheme`.
- **Icons**: `SymbolView` takes SF Symbol names for iOS and Material Symbol names for Android/web, e.g. `{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }`.
