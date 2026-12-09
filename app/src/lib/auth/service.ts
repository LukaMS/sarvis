// Email/password auth calls (SPEC F1). Errors are thrown raw; screens map them with toUserMessage.
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { AppState, Platform } from 'react-native';

import { createLinkAuthClient, readStoredSession, supabase } from '../supabase';

export const PASSWORD_MIN_LENGTH = 8;

/** Where links in auth emails return to: `sarvis://` in builds, the dev URL in Expo Go and on web. */
function redirectUrl(): string {
  return Linking.createURL('/');
}

/** Catches obvious typos before a round trip. The server stays the authority. */
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

export interface SignUpResult {
  /** Supabase created the user but withheld a session until the email is confirmed. */
  needsEmailConfirmation: boolean;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<SignUpResult> {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      // The profiles trigger copies display_name into public.profiles.
      data: { display_name: displayName?.trim() || email.trim().split('@')[0] },
      emailRedirectTo: redirectUrl(),
    },
  });
  if (error) throw error;
  return { needsEmailConfirmation: !data.session && !!data.user };
}

export async function resendConfirmationEmail(email: string): Promise<void> {
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: redirectUrl() },
  });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

export async function resetPassword(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: redirectUrl(),
  });
  if (error) throw error;
}

/** Thrown for a link that belongs to someone other than the signed-in user. errors.ts has the copy. */
export const LINK_FOR_ANOTHER_ACCOUNT = 'auth link for another account';
/** Thrown for an implicit-flow link (tokens in the URL), which the app no longer accepts. */
export const LINK_OUT_OF_DATE = 'auth link out of date';

export interface RedeemedLink {
  session: Session;
  /** A password-reset link: the root layout shows only "Set a new password" until it's saved. */
  recovery: boolean;
}

/**
 * Redeems an email link's PKCE code (D-028, amended in P1.18) without touching the app's session. Only
 * this device's stored verifier can redeem it, so a link requested elsewhere fails here. When someone is
 * signed in and the link is for another user, the new session is revoked and the link refused. The
 * caller hands the result to `adoptSession`, after setting any recovery state.
 */
export async function redeemAuthLink(
  code: string,
  flowId: string | null,
  signedInUserId: string | null,
): Promise<RedeemedLink> {
  const link = createLinkAuthClient();
  const { data, error } = await link.exchangeCodeForSession(code, flowId ? { flowId } : undefined);
  if (error) throw error;
  if (!data.session) throw new Error(LINK_OUT_OF_DATE);
  if (signedInUserId && data.session.user.id !== signedInUserId) {
    // Revoke the session the link created, so the refused link leaves nothing signed in anywhere.
    await link.signOut({ scope: 'local' }).catch(() => undefined);
    throw new Error(LINK_FOR_ANOTHER_ACCOUNT);
  }
  // supabase-js returns the verifier's flow type as `redirectType` but leaves it out of the type.
  const { redirectType } = data as { redirectType?: string | null };
  return { session: data.session, recovery: redirectType === 'recovery' };
}

/** Makes `session` the app's session. */
export async function adoptSession(session: Session): Promise<void> {
  const { error } = await supabase.auth.setSession({
    access_token: session.access_token,
    refresh_token: session.refresh_token,
  });
  if (error) throw error;
}

/** Whether this device holds a session, even one the client couldn't refresh (offline). */
export async function hasStoredSession(): Promise<boolean> {
  const stored = await readStoredSession();
  return typeof stored?.refresh_token === 'string' && stored.refresh_token.length > 0;
}

export type ReconnectOutcome = 'refreshed' | 'offline' | 'signedOut';

/**
 * "Try again" on the offline screen (P1.18). The app's client caches a failed refresh for 60 s, so a
 * plain retry would fail without a request; a fresh client refreshes the stored session instead and
 * hands it over. Two refreshes of one refresh token more than a few seconds apart get the session
 * revoked, so the app's client must be idle meanwhile: its start-up refresh is awaited first and its
 * auto-refresh paused. A refresh token the server refuses means the session is over: it's cleared.
 */
export async function reconnect(): Promise<ReconnectOutcome> {
  await supabase.auth.initialize();
  if ((await supabase.auth.getSession()).data.session) return 'refreshed';
  const stored = await readStoredSession();
  const refreshToken = typeof stored?.refresh_token === 'string' ? stored.refresh_token : null;
  if (!refreshToken) return 'signedOut';
  await supabase.auth.stopAutoRefresh();
  try {
    const { data, error } = await createLinkAuthClient().refreshSession({
      refresh_token: refreshToken,
    });
    if (data.session) {
      await adoptSession(data.session);
      return 'refreshed';
    }
    if (error && isAuthRetryableFetchError(error)) return 'offline';
    await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
    return 'signedOut';
  } finally {
    if (Platform.OS === 'web' || AppState.currentState === 'active') {
      void supabase.auth.startAutoRefresh();
    }
  }
}

/** Sets the signed-in user's password. The recovery link's session is enough; no old password. */
export async function updatePassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

/**
 * Deletes the signed-in user's account and everything that cascades from it (SPEC F8), then clears the
 * local session. The server already revoked the refresh token, so a server-side sign-out would fail.
 */
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_own_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' });
}
