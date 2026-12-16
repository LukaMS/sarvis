// Product page (P4B.2): what it is, who makes it, who owns them, where the data comes from. Open to guests.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import {
  ActivityIndicator,
  Image,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OwnershipChain } from '../../components/product/OwnershipChain';
import { ProductRating } from '../../components/product/ProductRating';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useProduct } from '../../lib/catalog/useProduct';
import { FontWeight, M3Colors, Radius, Spacing, Typography } from '../../theme';

export { RouteErrorBoundary as ErrorBoundary } from '../../components/ui/RouteErrorBoundary';

export default function ProductScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { status, product, error, retry } = useProduct(id);

  if (status === 'loading') {
    return (
      <View style={styles.center} testID="product-loading">
        <ActivityIndicator color={M3Colors.primary} />
      </View>
    );
  }
  if (status === 'error' && error) {
    return (
      <View style={styles.center}>
        <ErrorState error={error} onRetry={retry} testID="product-error" />
      </View>
    );
  }
  if (status === 'notFound' || !product) {
    return (
      <View style={styles.center}>
        <EmptyState
          icon="package-variant-remove"
          title="Product not found"
          message="It may have been removed, or the link is wrong. Try searching for it."
          testID="product-not-found"
        />
      </View>
    );
  }

  const subtitle = [product.brandName, product.quantityText].filter(Boolean).join(' · ');
  const attribution =
    product.sourceAttribution ?? (product.sourceName ? `Data from ${product.sourceName}.` : null);

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={{
        paddingHorizontal: Spacing.screenGutter,
        paddingTop: 16,
        paddingBottom: insets.bottom + 32,
      }}
      testID="screen-product"
    >
      <View style={styles.hero}>
        <View style={styles.imageBox}>
          <MaterialCommunityIcons
            name="package-variant-closed"
            size={40}
            color={M3Colors.onSurfaceVariant}
          />
          {product.imageUrl ? (
            <Image
              source={{ uri: product.imageUrl }}
              style={styles.image}
              resizeMode="contain"
              accessibilityLabel={`Photo of ${product.name}`}
              testID="product-image"
            />
          ) : null}
        </View>
        <View style={styles.heroText}>
          <Text style={styles.title} testID="product-name">
            {product.name}
          </Text>
          {subtitle ? (
            <Text style={styles.subtitle} testID="product-subtitle">
              {subtitle}
            </Text>
          ) : null}
          {product.rating ? null : (
            <View style={styles.unrated} accessible accessibilityLabel="Not yet rated">
              <Text style={styles.unratedText} testID="product-unrated">
                Not yet rated
              </Text>
            </View>
          )}
        </View>
      </View>

      {product.rating ? <ProductRating rating={product.rating} /> : null}

      <Text style={styles.section}>Who owns it</Text>
      <OwnershipChain brandName={product.brandName} chain={product.chain} />

      {product.labels.length > 0 ? (
        <>
          <Text style={styles.section}>Labels</Text>
          <View style={styles.chips} testID="product-labels">
            {product.labels.map((l) => (
              <View key={l} style={styles.chip}>
                <Text style={styles.chipText}>{l}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section}>Source</Text>
      {product.sourceUrl ? (
        <Button
          label={`View on ${product.sourceName ?? 'the source'}`}
          icon="open-in-new"
          variant="text"
          onPress={() => void Linking.openURL(product.sourceUrl as string)}
          testID="product-source-link"
        />
      ) : null}
      {attribution ? (
        <Text style={styles.attribution} testID="product-attribution">
          {attribution}
          {product.sourceLicence ? ` Licence: ${product.sourceLicence}.` : ''}
        </Text>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: M3Colors.surface },
  center: { flex: 1, justifyContent: 'center', backgroundColor: M3Colors.surface },
  hero: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  imageBox: {
    width: 112,
    height: 112,
    borderRadius: Radius.lg + 4,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  image: { position: 'absolute', width: 112, height: 112 },
  heroText: { flex: 1 },
  title: { ...Typography.largeCardTitle, color: M3Colors.primary },
  subtitle: { ...Typography.secondary, color: M3Colors.onSurfaceVariant, marginTop: 4 },
  unrated: {
    alignSelf: 'flex-start',
    marginTop: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: M3Colors.outlineVariant,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  unratedText: { fontSize: 11, fontWeight: FontWeight.semibold, color: M3Colors.outline },
  section: {
    ...Typography.sectionHeader,
    color: M3Colors.onSurface,
    marginTop: 28,
    marginBottom: 12,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: M3Colors.surfaceContainerHigh,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12, fontWeight: FontWeight.semibold, color: M3Colors.onSurface },
  attribution: { ...Typography.meta, color: M3Colors.outline, marginTop: 8, lineHeight: 17 },
});
