// Search tab (P4B.1): find a product, brand or company in the catalog by typing. Open to guests.
import { APP_NAME } from '@sarvis/core';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SearchBar } from '../../components/search/SearchBar';
import { SearchResultItem } from '../../components/search/SearchResultItem';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterChips } from '../../components/ui/FilterChips';
import { MIN_SEARCH_LENGTH } from '../../lib/catalog/search';
import {
  SEARCH_SCOPES,
  useCatalogSearch,
  type SearchScope,
} from '../../lib/catalog/useCatalogSearch';
import { FontWeight, M3Colors, Spacing, Typography } from '../../theme';

type Row =
  | { key: string; type: 'label'; label: string }
  | { key: string; type: 'company'; slug: string; name: string; subtitle: string | null }
  | {
      key: string;
      type: 'product';
      id: string;
      name: string;
      subtitle: string | null;
      imageUrl: string | null;
    };

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [text, setText] = useState('');
  const [scope, setScope] = useState<SearchScope>('All');
  const search = useCatalogSearch(text, scope);

  const rows: Row[] = [];
  const showLabels = scope === 'All' && search.companies.length > 0 && search.products.length > 0;
  if (showLabels) rows.push({ key: 'label-companies', type: 'label', label: 'Companies' });
  for (const c of search.companies) {
    rows.push({
      key: `company-${c.slug}`,
      type: 'company',
      slug: c.slug,
      name: c.name,
      subtitle: c.country ?? null,
    });
  }
  if (showLabels) rows.push({ key: 'label-products', type: 'label', label: 'Products' });
  for (const p of search.products) {
    rows.push({
      key: `product-${p.id}`,
      type: 'product',
      id: p.id,
      name: p.name,
      subtitle: [
        p.brandName,
        p.ownerName && p.ownerName !== p.brandName ? `Owned by ${p.ownerName}` : null,
        p.quantityText,
      ]
        .filter(Boolean)
        .join(' · '),
      imageUrl: p.imageUrl,
    });
  }

  const header = (
    <View>
      <Text style={styles.wordmark} testID="screen-search-wordmark">
        {APP_NAME}
      </Text>
      <Text style={styles.heroTitle} testID="screen-search-title">
        Search
      </Text>
      <Text style={styles.heroSubtitle}>Find products, brands, and companies by name.</Text>
      <SearchBar value={text} onChangeText={setText} testID="search-input" />
      <FilterChips
        options={SEARCH_SCOPES}
        selected={scope}
        onSelect={setScope}
        style={styles.chips}
        testID="search-scope"
      />
    </View>
  );

  // With rows on screen the loading and error states go in the footer, so the rows stay put.
  let empty = null;
  let status: ReactNode = null;
  if (search.status === 'idle') {
    empty = (
      <EmptyState
        icon="magnify"
        title="Search for products & companies"
        message={
          text.trim().length === 0
            ? 'Type a product name, brand, or company to get started'
            : `Type at least ${MIN_SEARCH_LENGTH} letters`
        }
        testID="search-empty"
      />
    );
  } else if (search.status === 'loading') {
    status = (
      <View style={styles.loading} testID="search-loading">
        <ActivityIndicator color={M3Colors.primary} />
      </View>
    );
    if (rows.length === 0) empty = status;
  } else if (search.status === 'error' && search.error) {
    status = <ErrorState error={search.error} onRetry={search.retry} testID="search-error" />;
    if (rows.length === 0) empty = status;
  } else if (rows.length === 0) {
    empty = (
      <EmptyState
        icon="magnify-close"
        title="No results"
        message={`Nothing in the catalog matches "${text.trim()}". Try a different spelling or a shorter name.`}
        testID="search-no-results"
      />
    );
  }

  const footer =
    search.status !== 'idle' && rows.length > 0 ? (
      <View style={styles.footer}>
        {status}
        {search.status === 'done' && search.hasMore ? (
          <Button
            label={search.loadingMore ? 'Loading…' : 'Show more'}
            variant="text"
            onPress={search.loadMore}
            testID="search-more"
          />
        ) : null}
        <Text style={styles.attribution} testID="search-attribution">
          Product data and images from Open Food Facts (ODbL, CC BY-SA).
        </Text>
      </View>
    ) : null;

  return (
    <View style={styles.fill} testID="screen-search">
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={{
          paddingTop: insets.top + Spacing.tabScreenTop,
          paddingBottom: insets.bottom + Spacing.tabBarClearance,
        }}
        renderItem={({ item }) => {
          if (item.type === 'label') {
            return <Text style={styles.sectionLabel}>{item.label}</Text>;
          }
          if (item.type === 'company') {
            return (
              <SearchResultItem
                kind="company"
                title={item.name}
                subtitle={item.subtitle}
                onPress={() => router.push(`/company/${item.slug}` as never)}
                testID={`search-result-company-${item.slug}`}
              />
            );
          }
          return (
            <SearchResultItem
              kind="product"
              title={item.name}
              subtitle={item.subtitle}
              imageUrl={item.imageUrl}
              onPress={() => router.push(`/product/${item.id}` as never)}
              testID={`search-result-product-${item.id}`}
            />
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: M3Colors.surface },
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
  chips: { marginTop: 12, marginBottom: 16 },
  sectionLabel: {
    ...Typography.kicker,
    color: M3Colors.outline,
    paddingHorizontal: Spacing.screenGutter,
    marginBottom: 8,
    marginTop: 4,
  },
  loading: { paddingVertical: 48, alignItems: 'center' },
  footer: { alignItems: 'center', paddingHorizontal: Spacing.screenGutter, paddingTop: 8 },
  attribution: {
    fontSize: 11,
    fontWeight: FontWeight.regular,
    color: M3Colors.outline,
    textAlign: 'center',
    marginTop: 8,
  },
});
