// Shown in place of a screen that needs an account (History, receipts), to a signed-out user (P1.20).
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Button } from '../ui/Button';
import { M3Colors, Typography } from '../../theme';

export function SignInPrompt({ id, message }: { id: string; message: string }) {
  const router = useRouter();
  return (
    <View style={styles.box} testID={`${id}-sign-in-prompt`}>
      <Text style={styles.title}>Sign in to keep your history</Text>
      <Text style={styles.body}>{message}</Text>
      <Button label="Sign in" onPress={() => router.push('/auth')} testID={`${id}-sign-in`} />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12, paddingTop: 24, alignItems: 'flex-start' },
  title: { ...Typography.sectionHeader, color: M3Colors.onSurface },
  body: { ...Typography.body, color: M3Colors.onSurfaceVariant },
});
