// Unmatched-route screen (review L-1). Replaces Expo Router's default "Unmatched Route" page.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../components/ui/Button';
import { FontWeight, M3Colors } from '../theme';

export default function NotFound() {
  const router = useRouter();

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={styles.container} testID="screen-not-found">
        <MaterialCommunityIcons
          name="map-marker-question-outline"
          size={44}
          color={M3Colors.outline}
        />
        <Text style={styles.title}>Page not found</Text>
        <Text style={styles.message}>
          That page doesn&apos;t exist, or the link is out of date.
        </Text>
        <Button
          label="Go to Sarvis"
          onPress={() => router.replace('/')}
          style={styles.button}
          testID="not-found-home"
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 6,
    backgroundColor: M3Colors.surface,
  },
  title: {
    fontSize: 17,
    fontWeight: FontWeight.bold,
    color: M3Colors.onSurface,
    marginTop: 8,
    textAlign: 'center',
  },
  message: {
    fontSize: 14,
    color: M3Colors.onSurfaceVariant,
    textAlign: 'center',
    lineHeight: 20,
  },
  button: {
    marginTop: 16,
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
});
