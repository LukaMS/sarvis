// Session state for the whole app. The root layout guards routes with it (the AuthGate, SPEC F1).
// It also completes auth email links (D-028, amended in P1.18): a password-reset link signs the user in
// with `recovering` set, and the root layout then shows only /reset-password until a new password is
// saved. A link for someone other than the signed-in user is refused. Started with no network and a
// stored session, it reports `offline` instead of signing the user out.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session, User } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import { showAlert } from '../dialogs';
import { toFriendlyError, toUserMessage } from '../errors';
import { supabase } from '../supabase';
import { parseAuthRedirect } from './redirect';
import {
  LINK_OUT_OF_DATE,
  adoptSession,
  hasStoredSession,
  reconnect,
  redeemAuthLink,
} from './service';

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  /** True until the stored session and any incoming auth link have been read. Don't guard before. */
  isLoading: boolean;
  /** Signed in from a password-reset link and no new password saved yet. */
  recovering: boolean;
  /** Call once the new password is saved, or the user gives up (sign out). */
  finishRecovery: () => void;
  /** User-facing copy for an auth link that failed (used or expired). /auth shows it. */
  linkError: string | null;
  clearLinkError: () => void;
  /** Started without a network while a session is stored: the root layout shows the offline screen. */
  offline: boolean;
  /** Tries the stored session again. Resolves once it's back, or once it's clear it isn't (yet). */
  retryOffline: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Remembers which user is mid-reset, so a reload (web) or restart (native) still shows /reset-password.
 * AsyncStorage is localStorage on web.
 */
const RECOVERING_KEY = 'sarvis.auth.recoveringUserId';

async function rememberRecovering(userId: string | null) {
  try {
    if (userId) await AsyncStorage.setItem(RECOVERING_KEY, userId);
    else await AsyncStorage.removeItem(RECOVERING_KEY);
  } catch {
    // Worst case a reload lands in the app signed in, as legacy did.
  }
}

const LAST_LINK_KEY = 'sarvis.lastAuthLinkCode';

/**
 * True when this link's code was already redeemed. Android can hand the same launch URL to
 * getInitialURL again when the app is reopened from recents after its process died; the code works
 * once, so a replay would only show "link out of date".
 */
async function alreadyHandled(code: string): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    if ((await AsyncStorage.getItem(LAST_LINK_KEY)) === code) return true;
    await AsyncStorage.setItem(LAST_LINK_KEY, code);
  } catch {
    // Storage failing only loses the replay guard.
  }
  return false;
}

async function recoveringUserId(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(RECOVERING_KEY);
  } catch {
    return null;
  }
}

/**
 * How long start-up waits for the stored session. With no network supabase-js retries a refresh for
 * about 30 s, then returns no session, which would send a signed-in user to /auth (review M-2).
 */
export const STARTUP_TIMEOUT_MS = 6000;

const TIMED_OUT = Symbol('timed out');

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | typeof TIMED_OUT> {
  return Promise.race([
    promise,
    new Promise<typeof TIMED_OUT>((resolve) => setTimeout(() => resolve(TIMED_OUT), ms)),
  ]);
}

/** The URL the app was opened with. On web it's the page URL; native gets it from the OS. */
async function initialUrl(): Promise<string | null> {
  if (Platform.OS === 'web') return typeof window === 'undefined' ? null : window.location.href;
  return Linking.getInitialURL();
}

/** Drops an auth link's query and fragment from the address bar (web). */
function stripAuthParamsFromAddressBar() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (!parseAuthRedirect(window.location.href)) return;
  window.history.replaceState(window.history.state, '', window.location.pathname);
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);

  /** Reads the stored session. With no answer in time but a session on the device, goes offline. */
  const loadSession = useCallback(async (): Promise<void> => {
    const result = await withTimeout(
      Promise.all([supabase.auth.getSession(), recoveringUserId()]),
      STARTUP_TIMEOUT_MS,
    );
    if (result === TIMED_OUT || (!result[0].data.session && result[0].error)) {
      // Refresh failed or hung. Without a stored session the user is simply signed out.
      if (await hasStoredSession()) {
        setOffline(true);
        return;
      }
    }
    if (result === TIMED_OUT) return;
    const [{ data }, resettingUser] = result;
    setOffline(false);
    setSession(data.session);
    if (data.session && data.session.user.id === resettingUser) setRecovering(true);
  }, []);

  useEffect(() => {
    let mounted = true;

    async function handleUrl(url: string | null) {
      const link = parseAuthRedirect(url);
      if (!link) return;
      // Read once; the code or tokens shouldn't stay in the address bar or the history.
      stripAuthParamsFromAddressBar();
      if (link.kind === 'code' && (await alreadyHandled(link.code))) return;
      try {
        if (link.kind === 'error') throw new Error(link.errorDescription);
        if (link.kind === 'tokens') throw new Error(LINK_OUT_OF_DATE);
        const current = (await supabase.auth.getSession()).data.session;
        const redeemed = await redeemAuthLink(link.code, link.flowId, current?.user.id ?? null);
        // Recovery state goes first, so the guard never opens the tabs to a reset session.
        await rememberRecovering(redeemed.recovery ? redeemed.session.user.id : null);
        if (mounted) setRecovering(redeemed.recovery);
        try {
          await adoptSession(redeemed.session);
        } catch (e) {
          await rememberRecovering(null);
          if (mounted) setRecovering(false);
          throw e;
        }
      } catch (e) {
        if (!mounted) return;
        if (await hasStoredSession()) {
          // /auth isn't on screen to show it, so say it now.
          const friendly = toFriendlyError(e);
          showAlert(friendly.title, friendly.message);
        } else {
          setLinkError(toUserMessage(e));
        }
      }
    }

    // The link is handled before isLoading clears, so the first guard already knows about recovery.
    initialUrl()
      .then(handleUrl)
      .then(loadSession)
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      // A refresh that gets through after an offline start ends the offline state.
      if (next) setOffline(false);
      if (event === 'SIGNED_OUT') {
        setRecovering(false);
        void rememberRecovering(null);
      }
    });
    // Native: a link tapped while the app is already open. Web always loads the page afresh.
    const linkSub =
      Platform.OS === 'web' ? null : Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      linkSub?.remove();
    };
  }, [loadSession]);

  // One reconnect at a time; the screen stops waiting after the timeout, but the attempt runs on, so
  // a late success still lands (and its rotated tokens are never lost).
  const reconnecting = useRef<Promise<void> | null>(null);
  const retryOffline = useCallback(async () => {
    reconnecting.current ??= reconnect()
      .catch(() => 'offline' as const)
      .then(async (outcome) => {
        if (outcome !== 'offline') await loadSession();
      })
      .finally(() => {
        reconnecting.current = null;
      });
    await withTimeout(reconnecting.current, STARTUP_TIMEOUT_MS);
  }, [loadSession]);

  const finishRecovery = useCallback(() => {
    setRecovering(false);
    void rememberRecovering(null);
  }, []);
  const clearLinkError = useCallback(() => setLinkError(null), []);

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        isLoading,
        recovering: recovering && !!session,
        finishRecovery,
        linkError,
        clearLinkError,
        offline: offline && !session,
        retryOffline,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
