import { useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import {
  MIN_PASSWORD_LENGTH,
  resetPassword,
  sendResetCode,
  signIn,
  signUp,
} from '@/lib/account';

/** The emailed code's length is a Supabase setting (otp_length, 6 to 10 digits; 8 now), so accept any */
const MIN_CODE_LENGTH = 6;
const MAX_CODE_LENGTH = 10;

/**
 * Off until Supabase sends email through a custom SMTP provider: on the free plan its built-in
 * sender only allows the default reset email, which has a link (unreliable in Expo Go) and no code
 */
const PASSWORD_RESET_ENABLED = false;

/** One screen, four steps: the user moves between them with the links under the form */
type Mode = 'sign-in' | 'sign-up' | 'forgot' | 'reset';

const COPY: Record<Mode, { title: string; detail: string; action: string }> = {
  'sign-in': {
    title: 'Welcome back',
    detail: 'Sign in to keep your habits safe and in sync.',
    action: 'Sign in',
  },
  'sign-up': {
    title: 'Create your account',
    detail: 'Your habits are saved to your account, so you never lose them.',
    action: 'Create account',
  },
  forgot: {
    title: 'Reset your password',
    detail: 'We’ll email you a code.',
    action: 'Send code',
  },
  reset: {
    title: 'Check your email',
    detail: 'Enter the code we sent and choose a new password.',
    action: 'Save new password',
  },
};

export default function SignInScreen() {
  const theme = useTheme();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeVerified, setCodeVerified] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const copy = COPY[mode];

  const ready =
    email.trim().length > 0 &&
    (mode === 'forgot' || password.length > 0) &&
    (mode !== 'reset' || codeVerified || code.length >= MIN_CODE_LENGTH);

  function switchTo(next: Mode) {
    setMode(next);
    setError(null);
    setPassword('');
    setCode('');
    setCodeVerified(false);
  }

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    // On success the auth store sees the new session and the app opens Today on its own
    if (mode === 'sign-in') {
      setError(await signIn(email, password));
    } else if (mode === 'sign-up') {
      setError(await signUp(email, password));
    } else if (mode === 'forgot') {
      const failed = await sendResetCode(email);
      if (failed) {
        setError(failed);
      } else {
        switchTo('reset');
      }
    } else {
      const result = await resetPassword(email, code, password, codeVerified);
      setCodeVerified(result.codeVerified);
      setError(result.error);
    }
    setBusy(false);
  }

  const inputStyle = [styles.input, { backgroundColor: theme.backgroundElement, color: theme.text }];
  const field: Partial<TextInputProps> = {
    placeholderTextColor: theme.textSecondary,
    editable: !busy,
    style: inputStyle,
  };

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.container}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.container}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            <ThemedText style={styles.hero}>🌱</ThemedText>
            <View style={styles.heading}>
              <ThemedText type="subtitle" style={styles.centerText}>
                {copy.title}
              </ThemedText>
              <ThemedText themeColor="textSecondary" style={styles.centerText}>
                {copy.detail}
              </ThemedText>
            </View>

            <View style={styles.form}>
              <TextInput
                {...field}
                value={email}
                onChangeText={setEmail}
                placeholder="Email"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                // The email was already given when asking for the code
                editable={!busy && mode !== 'reset'}
                returnKeyType="next"
              />
              {mode === 'reset' && !codeVerified && (
                <TextInput
                  {...field}
                  value={code}
                  onChangeText={(text) => setCode(text.replace(/\D/g, '').slice(0, MAX_CODE_LENGTH))}
                  placeholder="Code from the email"
                  keyboardType="number-pad"
                  autoComplete="one-time-code"
                  textContentType="oneTimeCode"
                  maxLength={MAX_CODE_LENGTH}
                />
              )}
              {mode !== 'forgot' && (
                <TextInput
                  {...field}
                  value={password}
                  onChangeText={setPassword}
                  placeholder={mode === 'sign-in' ? 'Password' : 'New password'}
                  secureTextEntry
                  autoCapitalize="none"
                  autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                  textContentType={mode === 'sign-in' ? 'password' : 'newPassword'}
                  returnKeyType="go"
                  onSubmitEditing={submit}
                />
              )}
              {(mode === 'sign-up' || mode === 'reset') && (
                <ThemedText type="small" themeColor="textSecondary">
                  At least {MIN_PASSWORD_LENGTH} characters.
                </ThemedText>
              )}
              {error && (
                <ThemedText type="small" style={styles.error}>
                  {error}
                </ThemedText>
              )}

              <Pressable
                onPress={submit}
                disabled={!ready || busy}
                style={({ pressed }) => [
                  styles.primary,
                  { backgroundColor: theme.text },
                  (!ready || busy) && styles.disabled,
                  pressed && styles.pressed,
                ]}>
                {busy ? (
                  <ActivityIndicator color={theme.background} />
                ) : (
                  <ThemedText type="smallBold" style={[styles.primaryText, { color: theme.background }]}>
                    {copy.action}
                  </ThemedText>
                )}
              </Pressable>
            </View>

            <View style={styles.links}>
              {mode === 'sign-in' && (
                <>
                  <Link label="Create an account" onPress={() => switchTo('sign-up')} />
                  {PASSWORD_RESET_ENABLED && (
                    <Link label="Forgot password?" onPress={() => switchTo('forgot')} />
                  )}
                </>
              )}
              {mode === 'sign-up' && (
                <Link label="I already have an account" onPress={() => switchTo('sign-in')} />
              )}
              {mode === 'forgot' && <Link label="Back to sign in" onPress={() => switchTo('sign-in')} />}
              {mode === 'reset' && !codeVerified && (
                <Link label="Send a new code" onPress={() => switchTo('forgot')} />
              )}
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ThemedView>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({ pressed }) => pressed && styles.pressed}>
      <ThemedText type="smallBold" style={styles.link}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    gap: Spacing.four,
    padding: Spacing.four,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
  },
  hero: {
    fontSize: 72,
    lineHeight: 84,
    textAlign: 'center',
  },
  heading: {
    gap: Spacing.two,
  },
  centerText: {
    textAlign: 'center',
  },
  form: {
    gap: Spacing.two,
  },
  input: {
    fontSize: 17,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderRadius: Spacing.three,
  },
  error: {
    color: '#E5484D',
  },
  primary: {
    marginTop: Spacing.two,
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Spacing.four,
  },
  primaryText: {
    fontSize: 17,
  },
  disabled: {
    opacity: 0.4,
  },
  pressed: {
    opacity: 0.7,
  },
  links: {
    alignItems: 'center',
    gap: Spacing.three,
  },
  link: {
    color: '#3E63DD',
  },
});
