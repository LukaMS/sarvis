// Company page (P4B.4): what it is, who owns it, what it owns, where the text comes from, its article links. Open to guests.
// The route param is the company slug (links from the product page and search use slugs).
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChainRow } from '../../components/company/ChainRow';
import { CompanyArticles } from '../../components/company/CompanyArticles';
import { RatingBlock } from '../../components/company/RatingBlock';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { useCompany } from '../../lib/catalog/useCompany';
import { FontWeight, M3Colors, Radius, Spacing, Typography } from '../../theme';

export { RouteErrorBoundary as ErrorBoundary } from '../../components/ui/RouteErrorBoundary';

const OWNERSHIP: Record<string, string> = {
  public: 'Publicly traded',
  private: 'Privately held',
  state: 'State-owned',
  coop: 'Co-operative',
};

export default function CompanyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { status, company, error, retry } = useCompany(id);

  if (status === 'loading') {
    return (
      <View style={styles.center} testID="company-loading">
        <ActivityIndicator color={M3Colors.primary} />
      </View>
    );
  }
  if (status === 'error' && error) {
    return (
      <View style={styles.center}>
        <ErrorState error={error} onRetry={retry} testID="company-error" />
      </View>
    );
  }
  if (status === 'notFound' || !company) {
    return (
      <View style={styles.center}>
        <EmptyState
          icon="domain-off"
          title="Company not found"
          message="It may have been removed, or the link is wrong. Try searching for it."
          testID="company-not-found"
        />
      </View>
    );
  }

  const facts: {
    key: string;
    icon: 'map-marker-outline' | 'calendar-blank-outline' | 'chart-line' | 'earth' | 'domain';
    label: string;
    value: string;
  }[] = [];
  const where = [company.headquarters, company.country].filter(Boolean).join(', ');
  if (where)
    facts.push({
      key: 'hq',
      icon: 'map-marker-outline',
      label: company.headquarters ? 'HQ' : 'Country',
      value: where,
    });
  if (company.foundedYear)
    facts.push({
      key: 'founded',
      icon: 'calendar-blank-outline',
      label: 'Founded',
      value: String(company.foundedYear),
    });
  if (company.ownershipType && OWNERSHIP[company.ownershipType])
    facts.push({
      key: 'type',
      icon: 'domain',
      label: 'Type',
      value: OWNERSHIP[company.ownershipType] as string,
    });
  if (company.stockTicker)
    facts.push({ key: 'ticker', icon: 'chart-line', label: 'Ticker', value: company.stockTicker });
  if (company.website)
    facts.push({
      key: 'web',
      icon: 'earth',
      label: 'Website',
      value: company.website.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] as string,
    });

  const about = company.wikiSummary ?? company.description;
  const topParent = company.parents[company.parents.length - 1];
  const hiddenBrands = company.brandCount - company.brands.length;

  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={{
        paddingHorizontal: Spacing.screenGutter,
        paddingTop: 16,
        paddingBottom: insets.bottom + 32,
      }}
      testID="screen-company"
    >
      <View style={styles.hero}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{company.name.charAt(0).toUpperCase()}</Text>
        </View>
        <View style={styles.heroText}>
          <Text style={styles.title} testID="company-name">
            {company.name}
          </Text>
          {company.legalName && company.legalName !== company.name ? (
            <Text style={styles.subtitle} testID="company-legal-name">
              {company.legalName}
            </Text>
          ) : null}
          {company.status === 'defunct' ? (
            <View style={styles.defunct} accessible accessibilityLabel="No longer operating">
              <Text style={styles.defunctText} testID="company-defunct">
                No longer operating
              </Text>
            </View>
          ) : null}
          {company.rating ? null : (
            <View style={styles.unrated} accessible accessibilityLabel="Not yet rated">
              <Text style={styles.unratedText} testID="company-unrated">
                Not yet rated
              </Text>
            </View>
          )}
        </View>
      </View>

      {company.rating ? <RatingBlock rating={company.rating} /> : null}

      {facts.length > 0 ? (
        <View style={styles.facts} testID="company-facts">
          {facts.map((f) => (
            <View key={f.key} style={styles.factRow} testID={`company-fact-${f.key}`}>
              <MaterialCommunityIcons name={f.icon} size={18} color={M3Colors.onSurfaceVariant} />
              <Text style={styles.factLabel}>{f.label}</Text>
              <Text style={styles.factValue}>{f.value}</Text>
            </View>
          ))}
        </View>
      ) : null}

      {about ? (
        <>
          <Text style={styles.section}>About</Text>
          <Text style={styles.body} testID="company-about">
            {about}
          </Text>
          {company.wikiSummary && company.wikiUrl ? (
            <View testID="company-wiki-attribution">
              <Text style={styles.attribution}>From Wikipedia, licensed CC BY-SA 4.0.</Text>
              <Button
                label={`Read "${company.wikiTitle ?? company.name}" on Wikipedia`}
                icon="open-in-new"
                variant="text"
                onPress={() => void Linking.openURL(company.wikiUrl as string)}
                testID="company-wiki-link"
              />
            </View>
          ) : null}
        </>
      ) : null}

      <Text style={styles.section}>Who owns it</Text>
      {company.parents.length > 0 ? (
        <View testID="company-parents">
          {company.parents.map((p, i) => (
            <ChainRow
              key={p.slug}
              role={
                company.parents.length > 1 && p === topParent
                  ? 'Ultimate parent'
                  : i === 0
                    ? 'Owned by'
                    : 'Parent'
              }
              name={p.name}
              slug={p.slug}
              testID={`company-parent-${p.slug}`}
            />
          ))}
        </View>
      ) : (
        <Text style={styles.body} testID="company-no-parent">
          {company.status === 'defunct'
            ? `${company.name} no longer operates, and we haven't found the company that took it over.`
            : `We haven't found a parent company above ${company.name}.`}
        </Text>
      )}

      <Text style={styles.section}>Brands it owns</Text>
      {company.brands.length > 0 ? (
        <View style={styles.chips} testID="company-brands">
          {company.brands.map((b) => (
            <View key={b.slug} style={styles.chip} testID={`company-brand-${b.slug}`}>
              <Text style={styles.chipText}>{b.name}</Text>
            </View>
          ))}
          {hiddenBrands > 0 ? (
            <Text style={styles.attribution} testID="company-brands-more">
              and {hiddenBrands} more
            </Text>
          ) : null}
        </View>
      ) : (
        <Text style={styles.body} testID="company-no-brands">
          No brands confirmed yet.
        </Text>
      )}

      {company.subsidiaries.length > 0 ? (
        <>
          <Text style={styles.section}>Companies it owns</Text>
          <View testID="company-subsidiaries">
            {company.subsidiaries.map((s) => (
              <ChainRow
                key={s.slug}
                name={s.name}
                slug={s.slug}
                testID={`company-subsidiary-${s.slug}`}
              />
            ))}
          </View>
        </>
      ) : null}

      <CompanyArticles slug={company.slug} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: M3Colors.surface },
  center: { flex: 1, justifyContent: 'center', backgroundColor: M3Colors.surface },
  hero: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  avatar: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: M3Colors.primaryFixed,
  },
  avatarText: { fontSize: 32, fontWeight: FontWeight.bold, color: M3Colors.primary },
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
  defunct: {
    alignSelf: 'flex-start',
    marginTop: 10,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    backgroundColor: M3Colors.surfaceContainerHigh,
  },
  defunctText: { fontSize: 11, fontWeight: FontWeight.semibold, color: M3Colors.onSurfaceVariant },
  unratedText: { fontSize: 11, fontWeight: FontWeight.semibold, color: M3Colors.outline },
  facts: {
    marginTop: 20,
    padding: 16,
    gap: 10,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  factRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  factLabel: { ...Typography.secondary, color: M3Colors.onSurfaceVariant, width: 72 },
  factValue: { flex: 1, fontSize: 14, fontWeight: FontWeight.bold, color: M3Colors.onSurface },
  section: {
    ...Typography.sectionHeader,
    color: M3Colors.onSurface,
    marginTop: 28,
    marginBottom: 12,
  },
  body: { ...Typography.body, color: M3Colors.onSurfaceVariant },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  chip: {
    backgroundColor: M3Colors.surfaceContainerHigh,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: { fontSize: 12, fontWeight: FontWeight.semibold, color: M3Colors.onSurface },
  attribution: { ...Typography.meta, color: M3Colors.outline, marginTop: 8, lineHeight: 17 },
});
