// Scan tab (P4B.3): scan a barcode with the camera (native) or type it (web and fallback), then open the product.
// A code the catalog doesn't have is looked up in Open Food Facts through the off-lookup edge function (P4B.6).
import { APP_NAME } from '@sarvis/core';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CameraScanner } from '../../components/scan/CameraScanner';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { toFriendlyError, type FriendlyError } from '../../lib/errors';
import { lookupCode, type ScanPhase, type ScanResult } from '../../lib/catalog/scan';
import { M3Colors, Radius, Spacing, Typography } from '../../theme';

type State =
  | { status: 'idle' }
  | { status: 'loading'; phase: ScanPhase }
  | { status: 'error'; error: FriendlyError }
  | { status: 'result'; result: Exclude<ScanResult, { kind: 'found' }> };

const INVALID_TEXT = {
  empty: 'Type the number under the barcode.',
  non_digit: 'A barcode has digits only.',
  length: 'That is the wrong length for a barcode (8, 12, 13 or 14 digits).',
  check_digit: 'That code does not check out. Check the digits and try again.',
} as const;

export default function ScanScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [text, setText] = useState('');
  const [state, setState] = useState<State>({ status: 'idle' });
  const [focused, setFocused] = useState(true);
  const busy = useRef(false);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => {
        setFocused(false);
        busy.current = false;
        setState({ status: 'idle' });
      };
    }, []),
  );

  const search = useCallback(
    async (raw: string) => {
      if (busy.current) return;
      busy.current = true;
      setState({ status: 'loading', phase: 'catalog' });
      try {
        const result = await lookupCode(raw, (phase) => setState({ status: 'loading', phase }));
        if (result.kind === 'found') {
          setState({ status: 'idle' });
          router.push(`/product/${result.productId}` as never);
        } else {
          setState({ status: 'result', result });
        }
      } catch (e) {
        setState({ status: 'error', error: toFriendlyError(e) });
      } finally {
        busy.current = false;
      }
    },
    [router],
  );

  let feedback = null;
  if (state.status === 'loading') {
    feedback = (
      <View style={styles.loading} testID="scan-loading">
        <ActivityIndicator color={M3Colors.primary} />
        {state.phase === 'off' ? (
          <Text style={styles.loadingText} testID="scan-loading-off">
            Not in our catalog yet. Checking Open Food Facts…
          </Text>
        ) : null}
      </View>
    );
  } else if (state.status === 'error') {
    feedback = (
      <ErrorState error={state.error} onRetry={() => void search(text)} testID="scan-error" />
    );
  } else if (state.status === 'result') {
    const r = state.result;
    if (r.kind === 'not_found') {
      feedback = (
        <EmptyState
          icon="barcode-off"
          title="Not in the catalog yet"
          message={`We don't have a product with code ${r.gtin.replace(/^0+(?=\d{8})/, '')} yet, and Open Food Facts doesn't have it either.`}
          testID="scan-not-found"
        />
      );
    } else if (r.kind === 'busy') {
      feedback = (
        <EmptyState
          icon="timer-sand"
          title="Too many lookups right now"
          message="We couldn't check Open Food Facts just now. Try again in a minute."
          testID="scan-busy"
        />
      );
    } else if (r.kind === 'invalid') {
      feedback = (
        <EmptyState
          icon="alert-circle-outline"
          title="Not a valid barcode"
          message={INVALID_TEXT[r.reason]}
          testID="scan-invalid"
        />
      );
    } else {
      feedback = (
        <EmptyState
          icon="barcode-off"
          title="Not a product barcode"
          message="Codes for loose produce and store-made items can't be looked up here."
          testID="scan-unsupported"
        />
      );
    }
  }

  return (
    <View style={styles.fill} testID="screen-scan">
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: insets.top + Spacing.tabScreenTop,
          paddingBottom: insets.bottom + Spacing.tabBarClearance,
        }}
      >
        <Text style={styles.wordmark} testID="screen-scan-wordmark">
          {APP_NAME}
        </Text>
        <Text style={styles.heroTitle} testID="screen-scan-title">
          Scan
        </Text>
        <Text style={styles.heroSubtitle}>
          Scan a barcode or type its number to see who is behind a product.
        </Text>
        <View style={styles.pad}>
          <CameraScanner
            active={focused && state.status !== 'loading'}
            onCode={(c) => void search(c)}
          />
          <Text style={styles.label}>Or type the code</Text>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(t) => {
              setText(t);
              if (state.status === 'result') setState({ status: 'idle' });
            }}
            placeholder="Barcode number"
            placeholderTextColor={M3Colors.outline}
            keyboardType="number-pad"
            returnKeyType="search"
            onSubmitEditing={() => void search(text)}
            accessibilityLabel="Barcode number"
            testID="scan-input"
          />
          <Button
            label="Look up"
            icon="magnify"
            onPress={() => void search(text)}
            loading={state.status === 'loading'}
            style={styles.button}
            testID="scan-submit"
          />
        </View>
        {feedback}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: M3Colors.surface },
  pad: { paddingHorizontal: Spacing.screenGutter },
  wordmark: {
    ...Typography.wordmark,
    color: M3Colors.primary,
    paddingHorizontal: Spacing.screenGutter,
    minHeight: 48,
    textAlignVertical: 'center',
    lineHeight: 48,
  },
  heroTitle: {
    ...Typography.heroTitle,
    color: M3Colors.primary,
    paddingHorizontal: Spacing.screenGutter,
    marginTop: 8,
  },
  heroSubtitle: {
    ...Typography.body,
    color: M3Colors.onSurfaceVariant,
    paddingHorizontal: Spacing.screenGutter,
    marginTop: 8,
    marginBottom: 24,
  },
  label: { ...Typography.kicker, color: M3Colors.outline, marginTop: 16, marginBottom: 8 },
  input: {
    ...Typography.body,
    height: 48,
    borderRadius: Radius.lg,
    paddingHorizontal: 14,
    backgroundColor: M3Colors.surfaceContainerHigh,
    color: M3Colors.onSurface,
  },
  button: { marginTop: 12, alignSelf: 'flex-start' },
  loading: { paddingVertical: 32, alignItems: 'center' },
  loadingText: {
    ...Typography.body,
    color: M3Colors.onSurfaceVariant,
    marginTop: 12,
    textAlign: 'center',
    paddingHorizontal: Spacing.screenGutter,
  },
});
