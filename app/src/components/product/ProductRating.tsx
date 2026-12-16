// A compact rating on the product page (P7.9): the owner company's grade, with a link to that
// company's page. There is no product grade (D-177).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { PublishedRating } from '../../lib/catalog/rating';
import { FontWeight, M3Colors, Radius, Typography } from '../../theme';
import { ratedLine } from '../company/RatingBlock';
import { GradeBadge } from '../ui/GradeBadge';

export function ProductRating({ rating }: { rating: PublishedRating }) {
  const router = useRouter();
  const line = ratedLine(rating);
  return (
    <Pressable
      onPress={() => router.push(`/company/${rating.ratedAs.slug}`)}
      style={styles.card}
      accessibilityRole="link"
      accessibilityLabel={`${rating.ratedAs.name}'s rating`}
      testID="product-rating"
    >
      <GradeBadge grade={rating.overall?.grade} size="lg" testID="product-rating-grade" />
      <View style={styles.text}>
        <Text style={styles.kicker}>Sarvis rating</Text>
        <Text style={styles.name} testID="product-rating-company">
          {rating.ratedAs.name}&apos;s rating
        </Text>
        {line ? (
          <Text style={styles.meta} testID={rating.stale ? 'product-rating-stale' : undefined}>
            {line}
          </Text>
        ) : null}
      </View>
      <MaterialCommunityIcons name="chevron-right" size={20} color={M3Colors.outlineVariant} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 20,
    padding: 14,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  text: { flex: 1 },
  kicker: { ...Typography.kicker, color: M3Colors.outline },
  name: { fontSize: 15, fontWeight: FontWeight.bold, color: M3Colors.onSurface, marginTop: 2 },
  meta: { ...Typography.meta, color: M3Colors.outline, marginTop: 2 },
});
