import { supabase } from '@/lib/supabase';
import { setRecovering } from '@/store/auth';

/** Supabase accepts 6; the app asks for a little more */
export const MIN_PASSWORD_LENGTH = 8;

/** null when it worked, otherwise a message to show the user */
type Result = Promise<string | null>;

/** Turns Supabase errors into short, friendly messages */
function message(error: { code?: string; message: string } | null): string | null {
  if (!error) return null;
  switch (error.code) {
    case 'invalid_credentials':
      return 'Wrong email or password.';
    case 'user_already_exists':
    case 'email_exists':
      return 'There is already an account with this email. Sign in instead.';
    case 'email_address_invalid':
      return 'That email address doesn’t look right.';
    case 'weak_password':
      return 'Choose a stronger password.';
    case 'same_password':
      return 'The new password must be different from the old one.';
    case 'otp_expired':
      return 'That code is wrong or has expired. Ask for a new one.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Wait a few minutes and try again.';
  }
  // Network failures have no code
  if (/fetch|network/i.test(error.message)) {
    return 'No connection. Check your internet and try again.';
  }
  return error.message;
}

function checkPassword(password: string) {
  return password.length < MIN_PASSWORD_LENGTH
    ? `Use at least ${MIN_PASSWORD_LENGTH} characters.`
    : null;
}

export async function signIn(email: string, password: string): Result {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return message(error);
}

export async function signUp(email: string, password: string): Result {
  const invalid = checkPassword(password);
  if (invalid) return invalid;
  const { error } = await supabase.auth.signUp({ email: email.trim(), password });
  return message(error);
}

/** Emails a one-time code for resetPassword */
export async function sendResetCode(email: string): Result {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  return message(error);
}

/**
 * Verifies the emailed code, which signs the user in, then saves the new password. Pass
 * `codeVerified` when the code already worked but saving the password failed, so a retry
 * doesn't spend the code twice.
 */
export async function resetPassword(
  email: string,
  code: string,
  password: string,
  codeVerified: boolean
): Promise<{ error: string | null; codeVerified: boolean }> {
  const invalid = checkPassword(password);
  if (invalid) return { error: invalid, codeVerified };

  if (!codeVerified) {
    // Keep the sign-in screen open until the new password is saved
    setRecovering(true);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token: code.trim(),
      type: 'recovery',
    });
    if (error) {
      setRecovering(false);
      return { error: message(error), codeVerified: false };
    }
  }

  const error = await changePassword(password);
  if (!error) setRecovering(false);
  return { error, codeVerified: true };
}

/** For a signed-in user */
export async function changePassword(password: string): Result {
  const invalid = checkPassword(password);
  if (invalid) return invalid;
  const { error } = await supabase.auth.updateUser({ password });
  return message(error);
}

/**
 * Signs out of this device only. The session is removed locally before the server is told,
 * so it works offline.
 */
export async function signOut() {
  await supabase.auth.signOut({ scope: 'local' });
}
