// Camera barcode reader (Android/iOS). Web uses CameraScanner.tsx, which renders nothing (typed entry only).
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Linking, StyleSheet, Text, View } from 'react-native';

import { Button } from '../ui/Button';
import { M3Colors, Radius, Typography } from '../../theme';

interface Props {
  /** The Scan tab has focus. The camera is mounted (and so open) only then. */
  focused: boolean;
  /** A lookup or its result is on screen: codes the camera reports are ignored. */
  paused: boolean;
  onCode: (code: string) => void;
}

export function CameraScanner({ focused, paused, onCode }: Props) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // The handler given to the camera never changes, so the camera isn't rebound as `paused` toggles.
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const handle = useCallback(({ data }: { data: string }) => {
    if (!pausedRef.current) onCodeRef.current(data);
  }, []);

  // Granting the permission in Settings and coming back shouldn't need a restart.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void getPermission();
    });
    return () => sub.remove();
  }, [getPermission]);

  if (!permission) return <View style={styles.box} testID="scan-camera-loading" />;
  if (!permission.granted) {
    return (
      <View style={[styles.box, styles.center]} testID="scan-permission">
        <Text style={styles.text}>
          {permission.canAskAgain
            ? 'Allow the camera to scan barcodes.'
            : 'Camera access is off. Turn it on in Settings, or type the code below.'}
        </Text>
        {permission.canAskAgain ? (
          <Button label="Allow camera" onPress={requestPermission} testID="scan-allow-camera" />
        ) : (
          <Button
            label="Open Settings"
            variant="secondary"
            onPress={() => void Linking.openSettings()}
            testID="scan-open-settings"
          />
        )}
      </View>
    );
  }
  if (!focused) return <View style={styles.box} testID="scan-camera-off" />;
  return (
    <View style={styles.box} testID="scan-camera">
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={handle}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    height: 240,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    backgroundColor: M3Colors.surfaceContainerHigh,
  },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12, padding: 16 },
  text: { ...Typography.body, color: M3Colors.onSurfaceVariant, textAlign: 'center' },
});
