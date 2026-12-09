// Camera barcode reader (Android/iOS). Web uses CameraScanner.tsx, which renders nothing (typed entry only).
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../ui/Button';
import { M3Colors, Radius, Typography } from '../../theme';

interface Props {
  active: boolean;
  onCode: (code: string) => void;
}

export function CameraScanner({ active, onCode }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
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
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.box} testID="scan-camera">
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
        onBarcodeScanned={active ? ({ data }) => onCode(data) : undefined}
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
