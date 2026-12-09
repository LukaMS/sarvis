// The app's one Supabase client. Uses the publishable (anon) key only; the service-role key never
// reaches the app (CLAUDE.md › Supabase, D-015).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthClient, createClient, type SupportedStorage } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import type { Database } from '@sarvis/core';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    'EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set in the repo-root .env (see .env.example).',
  );
}

// supabase-js appends /auth/v1, /rest/v1 etc. itself; a pasted API URL with a path breaks every call.
if (/supabase\.co\/.+/.test(url)) {
  throw new Error(
    'EXPO_PUBLIC_SUPABASE_URL must be the bare project URL (https://<ref>.supabase.co), with no path like /rest/v1.',
  );
}

const isWeb = Platform.OS === 'web';
const supabaseUrl: string = url;
const supabaseKey: string = anonKey;

/**
 * Where the session lives: supabase-js's own default key, spelled out so the auth helpers can read the
 * stored session and PKCE verifiers (P1.18). Changing it would sign everyone out.
 */
export const AUTH_STORAGE_KEY = `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

export const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
  auth: {
    // Web: supabase-js defaults to localStorage. Native: AsyncStorage (no size cap, unlike SecureStore).
    storage: isWeb ? undefined : AsyncStorage,
    storageKey: AUTH_STORAGE_KEY,
    autoRefreshToken: true,
    persistSession: true,
    // Email links carry a one-time code that only this device's stored verifier can redeem, never
    // tokens (D-028, P1.18).
    flowType: 'pkce',
    // AuthProvider reads auth email links itself on every platform, so it can check whose link it is
    // before the session changes, and knows a link's type before the first route guard runs (D-028).
    detectSessionInUrl: false,
  },
});

/** The stored session's raw JSON, read without the client (which may be stuck refreshing offline). */
export async function readStoredSession(): Promise<{ refresh_token?: unknown } | null> {
  try {
    // AsyncStorage is localStorage on web, the same store supabase-js uses there.
    const raw = await AsyncStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as { refresh_token?: unknown }) : null;
  } catch {
    return null;
  }
}

const LINK_STORAGE_KEY = 'sarvis-auth-link';

/**
 * A short-lived auth client that works beside the app's client without touching its session (P1.18):
 * - Its session stays in memory, so redeeming an email link can't replace the signed-in account
 *   before AuthProvider has checked whose link it is.
 * - Its PKCE verifier keys (`…-code-verifier`) map to the app client's, so it redeems the verifier
 *   that resetPasswordForEmail or signUp stored on this device, and clears it.
 * - A fresh client has no cached refresh failure. supabase-js caches one for 60 s, which would make an
 *   offline "Try again" fail without a request.
 */
export function createLinkAuthClient(): InstanceType<typeof AuthClient> {
  const memory = new Map<string, string>();
  const verifierKey = (key: string) =>
    key.startsWith(LINK_STORAGE_KEY) && key.endsWith('-code-verifier')
      ? AUTH_STORAGE_KEY + key.slice(LINK_STORAGE_KEY.length)
      : null;
  const storage: SupportedStorage = {
    async getItem(key) {
      const mapped = verifierKey(key);
      return mapped ? AsyncStorage.getItem(mapped) : (memory.get(key) ?? null);
    },
    async setItem(key, value) {
      const mapped = verifierKey(key);
      if (mapped) await AsyncStorage.setItem(mapped, value);
      else memory.set(key, value);
    },
    async removeItem(key) {
      const mapped = verifierKey(key);
      if (mapped) await AsyncStorage.removeItem(mapped);
      else memory.delete(key);
    },
  };
  return new AuthClient({
    url: `${supabaseUrl}/auth/v1`,
    headers: { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` },
    storageKey: LINK_STORAGE_KEY,
    storage,
    persistSession: true,
    autoRefreshToken: false,
    detectSessionInUrl: false,
    flowType: 'pkce',
  });
}

// Native timers pause in the background, so refresh only while the app is in the foreground.
if (!isWeb) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void supabase.auth.startAutoRefresh();
    else void supabase.auth.stopAutoRefresh();
  });
}
