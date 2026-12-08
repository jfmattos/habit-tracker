import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
} from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { changePassword, MIN_PASSWORD_LENGTH, signOut } from '@/lib/account';
import { feedback } from '@/lib/feedback';
import { remindersSupported, requestReminderPermission, sendTestReminder } from '@/lib/reminders';
import { useAuth } from '@/store/auth';
import { updateSettings, useSettings } from '@/store/settings';
import { usePendingCount } from '@/sync/outbox';
import { useSyncStatus } from '@/sync/sync';

const MORNING_HOURS = [7, 8, 9, 10];
const EVENING_HOURS = [18, 19, 20, 21];

function hourLabel(hour: number) {
  return new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: 'numeric' });
}

function notifyPermissionDenied() {
  Alert.alert(
    'Notifications are off',
    'Allow notifications for Expo Go in the iOS Settings app (Settings → Expo Go → Notifications), then try again.'
  );
}

export default function SettingsScreen() {
  const theme = useTheme();
  const settings = useSettings();

  async function toggleReminders(enabled: boolean) {
    if (!enabled) {
      updateSettings({ reminders: false });
      return;
    }
    const granted = await requestReminderPermission();
    updateSettings({ reminders: granted });
    if (!granted) notifyPermissionDenied();
  }

  async function testReminder() {
    if (await sendTestReminder()) {
      Alert.alert('Test reminder sent', 'Lock your phone or go to the home screen. It arrives in 5 seconds.');
    } else {
      notifyPermissionDenied();
    }
  }

  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.content}>
      <AccountSection />

      <Section title="Reminders">
        {remindersSupported ? (
          <>
            <Row label="Daily check-ins" detail="A morning intention and an evening nudge for open habits.">
              <Switch value={settings.reminders} onValueChange={toggleReminders} />
            </Row>
            {settings.reminders && (
              <>
                <HourPicker
                  label="Morning check-in"
                  hours={MORNING_HOURS}
                  value={settings.morningHour}
                  onChange={(morningHour) => updateSettings({ morningHour })}
                />
                <HourPicker
                  label="Evening nudge"
                  hours={EVENING_HOURS}
                  value={settings.eveningHour}
                  onChange={(eveningHour) => updateSettings({ eveningHour })}
                />
                <Pressable onPress={testReminder} style={({ pressed }) => pressed && styles.pressed}>
                  <ThemedText type="smallBold" style={styles.link}>
                    Send a test reminder
                  </ThemedText>
                </Pressable>
              </>
            )}
          </>
        ) : (
          <ThemedText type="small" themeColor="textSecondary">
            Reminders work in the app on your phone.
          </ThemedText>
        )}
      </Section>

      <Section title="Rewards">
        <Row label="Sounds" detail="A chime when you complete a habit.">
          <Switch value={settings.sound} onValueChange={(sound) => updateSettings({ sound })} />
        </Row>
        {Platform.OS !== 'web' && (
          <Row label="Haptics" detail="Feel every check-in.">
            <Switch value={settings.haptics} onValueChange={(haptics) => updateSettings({ haptics })} />
          </Row>
        )}
      </Section>

      <Section title="Intro">
        <Pressable
          onPress={() => {
            updateSettings({ onboarded: false });
            router.replace('/onboarding');
          }}
          style={({ pressed }) => pressed && styles.pressed}>
          <ThemedText type="smallBold" style={styles.link}>
            Replay the intro
          </ThemedText>
        </Pressable>
        <ThemedText type="small" themeColor="textSecondary">
          Walks through picking a habit and starting a challenge. It adds the habit you pick.
        </ThemedText>
      </Section>
    </ScrollView>
  );
}

function confirmSignOut() {
  const message = 'You can sign back in at any time with your email and password.';
  if (Platform.OS === 'web') {
    if (window.confirm(`Sign out? ${message}`)) signOut();
    return;
  }
  Alert.alert('Sign out?', message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
  ]);
}

function AccountSection() {
  const theme = useTheme();
  const { email } = useAuth();
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function closeForm() {
    setEditing(false);
    setPassword('');
    setError(null);
  }

  async function savePassword() {
    if (!password || busy) return;
    setBusy(true);
    const failed = await changePassword(password);
    setBusy(false);
    if (failed) {
      setError(failed);
      return;
    }
    closeForm();
    if (Platform.OS === 'web') {
      window.alert('Password changed.');
    } else {
      Alert.alert('Password changed');
    }
  }

  return (
    <Section title="Account">
      <View style={styles.rowText}>
        <ThemedText type="small" themeColor="textSecondary">
          Signed in as
        </ThemedText>
        <ThemedText type="smallBold">{email}</ThemedText>
      </View>
      <SyncLine />

      {editing ? (
        <View style={styles.passwordForm}>
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="New password"
            placeholderTextColor={theme.textSecondary}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            autoFocus
            editable={!busy}
            returnKeyType="done"
            onSubmitEditing={savePassword}
            style={[styles.input, { backgroundColor: theme.backgroundSelected, color: theme.text }]}
          />
          <ThemedText type="small" style={error ? styles.error : { color: theme.textSecondary }}>
            {error ?? `At least ${MIN_PASSWORD_LENGTH} characters.`}
          </ThemedText>
          <View style={styles.formActions}>
            <Pressable onPress={closeForm} hitSlop={8} style={({ pressed }) => pressed && styles.pressed}>
              <ThemedText type="smallBold" themeColor="textSecondary">
                Cancel
              </ThemedText>
            </Pressable>
            <Pressable
              onPress={savePassword}
              disabled={!password || busy}
              hitSlop={8}
              style={({ pressed }) => [(!password || busy) && styles.disabled, pressed && styles.pressed]}>
              <ThemedText type="smallBold" style={styles.link}>
                {busy ? 'Saving…' : 'Save password'}
              </ThemedText>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable onPress={() => setEditing(true)} style={({ pressed }) => pressed && styles.pressed}>
          <ThemedText type="smallBold" style={styles.link}>
            Change password
          </ThemedText>
        </Pressable>
      )}

      <Pressable onPress={confirmSignOut} style={({ pressed }) => pressed && styles.pressed}>
        <ThemedText type="smallBold" style={styles.error}>
          Sign out
        </ThemedText>
      </Pressable>
    </Section>
  );
}

/** One line on whether this device's changes have reached the server */
function SyncLine() {
  const pending = usePendingCount();
  const { syncing, error, lastSyncedAt } = useSyncStatus();

  let text: string;
  if (syncing) {
    text = 'Syncing…';
  } else if (pending > 0) {
    const waiting = `${pending} ${pending === 1 ? 'change' : 'changes'} waiting to sync`;
    text = error ? `${waiting} (${error === 'Offline' ? 'offline' : 'will retry'})` : waiting;
  } else if (lastSyncedAt) {
    const time = new Date(lastSyncedAt).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
    text = `All changes saved · ${time}`;
  } else {
    text = 'All changes saved';
  }

  return (
    <ThemedText type="small" themeColor="textSecondary">
      {text}
    </ThemedText>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="small" themeColor="textSecondary" style={styles.sectionTitle}>
        {title.toUpperCase()}
      </ThemedText>
      <ThemedView type="backgroundElement" style={styles.panel}>
        {children}
      </ThemedView>
    </View>
  );
}

function Row({ label, detail, children }: { label: string; detail: string; children: ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <ThemedText type="smallBold">{label}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      </View>
      {children}
    </View>
  );
}

function HourPicker({
  label,
  hours,
  value,
  onChange,
}: {
  label: string;
  hours: number[];
  value: number;
  onChange: (hour: number) => void;
}) {
  const theme = useTheme();

  return (
    <View style={styles.hourPicker}>
      <ThemedText type="smallBold">{label}</ThemedText>
      <View style={styles.hours}>
        {hours.map((hour) => (
          <Pressable
            key={hour}
            onPress={() => {
              feedback.select();
              onChange(hour);
            }}
            accessibilityState={{ selected: hour === value }}
            style={[
              styles.hour,
              { backgroundColor: hour === value ? theme.text : theme.backgroundSelected },
            ]}>
            <ThemedText
              type="smallBold"
              style={{ color: hour === value ? theme.background : theme.text }}>
              {hourLabel(hour)}
            </ThemedText>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: Spacing.four,
    padding: Spacing.three,
    paddingBottom: Spacing.six,
  },
  section: {
    gap: Spacing.two,
  },
  sectionTitle: {
    paddingHorizontal: Spacing.two,
    fontSize: 13,
  },
  panel: {
    gap: Spacing.three,
    padding: Spacing.three,
    borderRadius: Spacing.four,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
  },
  rowText: {
    flex: 1,
  },
  hourPicker: {
    gap: Spacing.two,
  },
  hours: {
    flexDirection: 'row',
    gap: Spacing.two,
  },
  hour: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing.two,
    borderRadius: Spacing.three,
  },
  link: {
    color: '#3E63DD',
  },
  error: {
    color: '#E5484D',
  },
  passwordForm: {
    gap: Spacing.two,
  },
  input: {
    fontSize: 17,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two + Spacing.one,
    borderRadius: Spacing.three,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: Spacing.four,
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.7,
  },
});
