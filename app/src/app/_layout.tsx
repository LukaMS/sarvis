// Root stack (SPEC › Navigation map). Tab screens draw their own hero; detail and secondary screens get
// the native header (THEME.md › Navigation chrome › Stack headers).
// AuthGate (SPEC F1): Stack.Protected guards. Signed out, the catalog routes (tabs, product, company,
// about, help, privacy, method) are open and every other app route sends you to /auth (P1.20); signed in,
// /auth sends you to the tabs. Signed in from a password-reset link, only /reset-password is open
// (D-028). Started offline with a stored session, it shows an offline screen with "Try again" instead
// of /auth (P1.18). The dev-only routes stay outside every guard. A deep link to a guarded route still lands on
// the first open screen, but in development React Navigation logs "The 'state' or 'screen' passed in the
// params couldn't be applied…" for it. That is expected and harmless (D-029).
import { Stack, router, useGlobalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { RouteErrorBoundary } from '../components/ui/RouteErrorBoundary';
import { ErrorState } from '../components/ui/ErrorState';
import { AuthProvider, useAuth } from '../lib/auth/AuthProvider';
import { parseAuthRedirect } from '../lib/auth/redirect';
import { M3Colors } from '../theme';

/** Query keys an auth email link can bring (redirect.ts). */
const AUTH_LINK_PARAMS = [
  '#',
  'code',
  'sb_flow_id',
  'error',
  'error_code',
  'error_description',
  'access_token',
  'refresh_token',
  'expires_at',
  'expires_in',
  'token_type',
  'type',
];

const header = {
  headerShown: true,
  headerBackTitle: 'Back',
  headerStyle: { backgroundColor: M3Colors.surface },
  headerTintColor: M3Colors.primary,
} as const;

/** Route → header title, for every screen that shows the standard header. */
const HEADER_TITLES: Record<string, string> = {
  'receipt/[id]': 'Receipt Details',
  'receipt-scan': 'Scan Receipt',
  'receipt-results': 'Receipt Results',
  stories: 'Impact Stories',
  settings: 'Settings',
};

/** The same, for the screens a signed-out user may open. */
const PUBLIC_HEADER_TITLES: Record<string, string> = {
  'product/[id]': 'Product Details',
  'company/[id]': 'Company Details',
  privacy: 'Privacy',
  help: 'Help & Support',
  about: 'About',
  method: 'How we rate',
};

// Root error boundary (review L-5): a render crash anywhere above a route's own boundary lands here.
export { RouteErrorBoundary as ErrorBoundary };

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
      <StatusBar style="dark" />
    </AuthProvider>
  );
}

function RootNavigator() {
  const { session, isLoading, recovering, offline, linkError } = useAuth();
  const params = useGlobalSearchParams();

  // The router read the opening URL before AuthProvider stripped the link from it, so a refused link
  // that leaves the user on the same route would keep its `?code=` in the address bar. Drop it.
  useEffect(() => {
    if (isLoading) return;
    // Expo Router keeps the URL fragment as the `#` param.
    const { '#': fragment, ...rest } = params;
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(rest)) {
      if (typeof value === 'string') query.set(key, value);
    }
    const hash = typeof fragment === 'string' ? `#${fragment}` : '';
    if (!parseAuthRedirect(`app:///?${query}${hash}`)) return;
    router.setParams(Object.fromEntries(AUTH_LINK_PARAMS.map((key) => [key, undefined])));
  }, [isLoading, params]);

  // A refused email link shows its error on /auth, and guests can now stay on the open screens (P1.20).
  const signedOutWithLinkError = !isLoading && !session && !!linkError;
  useEffect(() => {
    if (signedOutWithLinkError) router.replace('/auth');
  }, [signedOutWithLinkError]);

  // Guarding before the stored session is read would flash the sign-in screen at signed-in users.
  if (isLoading) {
    return (
      <View style={styles.loading} testID="auth-loading">
        <ActivityIndicator size="large" color={M3Colors.primary} />
      </View>
    );
  }

  // Signed in on this device, but the session couldn't be refreshed: keep it rather than show /auth.
  if (offline) return <OfflineScreen />;

  const signedIn = !!session;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: M3Colors.surface },
      }}
    >
      {/* First, so a deep link to a route that is closed to the current user lands here (P1.20). */}
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="auth" />
      </Stack.Protected>
      {/* A password-reset link signs the user in; nothing else opens until the new password is saved. */}
      <Stack.Protected guard={signedIn && recovering}>
        <Stack.Screen name="reset-password" />
      </Stack.Protected>
      {/* The catalog screens are open to guests (D-080); nothing here writes user data. */}
      <Stack.Protected guard={!(signedIn && recovering)}>
        <Stack.Screen name="(tabs)" />
        {Object.entries(PUBLIC_HEADER_TITLES).map(([name, title]) => (
          <Stack.Screen key={name} name={name} options={{ ...header, headerTitle: title }} />
        ))}
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !recovering}>
        {/* Web-only admin portal; its own layout checks the role with the server (D-005). */}
        <Stack.Screen name="(admin)" />
        {Object.entries(HEADER_TITLES).map(([name, title]) => (
          <Stack.Screen key={name} name={name} options={{ ...header, headerTitle: title }} />
        ))}
        <Stack.Screen
          name="story/[id]"
          options={{
            headerShown: true,
            headerTitle: '',
            headerTransparent: true,
            headerBackTitle: 'Back',
            // White over the dark cover image the story screen draws behind the header.
            headerTintColor: '#ffffff',
          }}
        />
        <Stack.Screen
          name="profile"
          options={{
            presentation: 'modal',
            headerShown: true,
            headerTitle: 'Profile',
            headerStyle: { backgroundColor: M3Colors.surface },
            headerTintColor: M3Colors.primary,
          }}
        />
      </Stack.Protected>
    </Stack>
  );
}

function OfflineScreen() {
  const { retryOffline } = useAuth();
  const [retrying, setRetrying] = useState(false);

  async function handleRetry() {
    setRetrying(true);
    await retryOffline();
    setRetrying(false);
  }

  return (
    <View style={styles.loading} testID="screen-offline">
      {retrying ? (
        <ActivityIndicator size="large" color={M3Colors.primary} testID="screen-offline-retrying" />
      ) : (
        <ErrorState
          error={{
            kind: 'offline',
            title: "You're offline",
            message: "Sarvis couldn't reach the server. You're still signed in on this device.",
            retryable: true,
          }}
          onRetry={handleRetry}
          testID="screen-offline-state"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: M3Colors.surface,
  },
});
