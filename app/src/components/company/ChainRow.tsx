// A tappable company row (parent or subsidiary) on the company page.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FontWeight, M3Colors, Radius, Typography } from '../../theme';

interface ChainRowProps {
  role?: string;
  name: string;
  slug: string;
  testID: string;
}

export function ChainRow({ role, name, slug, testID }: ChainRowProps) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(`/company/${slug}`)}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={role ? `${role}: ${name}` : name}
      testID={testID}
    >
      <View style={styles.text}>
        {role ? <Text style={styles.role}>{role}</Text> : null}
        <Text style={styles.name}>{name}</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={M3Colors.outlineVariant} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
    marginBottom: 8,
  },
  text: { flex: 1 },
  role: { ...Typography.kicker, color: M3Colors.outline },
  name: { fontSize: 16, fontWeight: FontWeight.bold, color: M3Colors.onSurface, marginTop: 2 },
});
