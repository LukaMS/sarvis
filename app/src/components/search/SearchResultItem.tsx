// One result row (THEME.md › SearchResultItem): white card, 36 px bubble (product image or icon), name,
// subtitle, "Not yet rated" tag (no scores are published yet) and a chevron.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { FontWeight, M3Colors, Radius, Spacing } from '../../theme';

interface SearchResultItemProps {
  kind: 'product' | 'company';
  title: string;
  subtitle?: string | null;
  imageUrl?: string | null;
  onPress: () => void;
  testID: string;
}

export function SearchResultItem({
  kind,
  title,
  subtitle,
  imageUrl,
  onPress,
  testID,
}: SearchResultItemProps) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      testID={testID}
    >
      <View style={styles.bubble}>
        <MaterialCommunityIcons
          name={kind === 'product' ? 'package-variant-closed' : 'domain'}
          size={20}
          color={M3Colors.onSurfaceVariant}
        />
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={styles.image}
            resizeMode="cover"
            accessible={false}
          />
        ) : null}
      </View>
      <View style={styles.text}>
        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.subtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={styles.unrated} accessible accessibilityLabel="Not yet rated">
        <Text style={styles.unratedText}>Not yet rated</Text>
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={M3Colors.outlineVariant} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: Spacing.screenGutter,
    marginBottom: Spacing.listRowGap,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  bubble: {
    width: 36,
    height: 36,
    borderRadius: 18,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: M3Colors.surfaceContainerHigh,
  },
  image: { position: 'absolute', width: 36, height: 36 },
  text: { flex: 1 },
  title: { fontSize: 15, fontWeight: FontWeight.semibold, color: M3Colors.onSurface },
  subtitle: { fontSize: 12, color: M3Colors.outline, marginTop: 2 },
  unrated: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: M3Colors.outlineVariant,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  unratedText: { fontSize: 9, fontWeight: FontWeight.semibold, color: M3Colors.outline },
});
