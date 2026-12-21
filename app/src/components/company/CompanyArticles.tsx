// Article links on the company page (P7.14): critical and positive coverage, each reviewed by a person and
// shown with its category chips, then the untagged links under "In the news". The headings describe the
// articles, not the company (owner, 2026-12-21). A headline opens the publisher's page; nothing else of the
// article is shown. No links, no section.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  articleDate,
  groupArticles,
  type ArticleGroups,
  type CompanyArticle,
} from '../../lib/catalog/articles';
import { useCompanyArticles } from '../../lib/catalog/useCompanyArticles';
import { FontWeight, M3Colors, Radius, Typography } from '../../theme';
import { ErrorState } from '../ui/ErrorState';
import { CATEGORY_LABELS } from './RatingBlock';

const GROUPS: { key: keyof ArticleGroups; title: string; testID: string }[] = [
  { key: 'bad', title: 'Critical coverage', testID: 'company-articles-critical' },
  { key: 'good', title: 'Positive coverage', testID: 'company-articles-positive' },
  { key: 'neutral', title: 'In the news', testID: 'company-articles-news' },
];
const GDELT_URL = 'https://www.gdeltproject.org/';

function ArticleRow({ article, testID }: { article: CompanyArticle; testID: string }) {
  const meta = [article.publisher, articleDate(article.publishedAt)].filter(Boolean).join(' · ');
  // An untagged link shows no category: nobody has judged it.
  const categories = article.stance === 'neutral' ? [] : article.categories;
  const about = categories.map((c) => CATEGORY_LABELS[c]).join(', ');
  return (
    <Pressable
      onPress={() => void Linking.openURL(article.url)}
      accessibilityRole="link"
      accessibilityLabel={[article.headline, meta, about].filter(Boolean).join('. ')}
      style={styles.row}
      testID={testID}
    >
      <View style={styles.rowText}>
        <Text style={styles.headline}>{article.headline}</Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
        {categories.length > 0 ? (
          <View style={styles.chips}>
            {categories.map((c) => (
              <View key={c} style={styles.chip} testID={`${testID}-${c}`}>
                <Text style={styles.chipText}>{CATEGORY_LABELS[c]}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <MaterialCommunityIcons name="open-in-new" size={16} color={M3Colors.outline} />
    </Pressable>
  );
}

export function ArticleSections({ articles }: { articles: CompanyArticle[] }) {
  if (articles.length === 0) return null;
  const groups = groupArticles(articles);
  return (
    <View testID="company-articles">
      {GROUPS.map(({ key, title, testID }) =>
        groups[key].length > 0 ? (
          <View key={key} testID={testID}>
            <Text style={styles.section} accessibilityRole="header">
              {title}
            </Text>
            <View style={styles.card}>
              {groups[key].map((a, i) => (
                <ArticleRow key={a.url} article={a} testID={`${testID}-${i}`} />
              ))}
            </View>
          </View>
        ) : null,
      )}
      {articles.some((a) => a.fromGdelt) ? (
        <Pressable
          onPress={() => void Linking.openURL(GDELT_URL)}
          accessibilityRole="link"
          hitSlop={12}
          style={styles.credit}
          testID="company-articles-gdelt"
        >
          <Text style={styles.creditText}>
            News links: <Text style={styles.creditLink}>GDELT Project</Text>
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** The sections for one company; a failed request says so, so missing coverage isn't read as none. */
export function CompanyArticles({ slug }: { slug: string }) {
  const { articles, error, retry } = useCompanyArticles(slug);
  if (error) {
    return (
      <View style={styles.error}>
        <ErrorState error={error} onRetry={retry} compact testID="company-articles-error" />
      </View>
    );
  }
  return <ArticleSections articles={articles} />;
}

const styles = StyleSheet.create({
  section: {
    ...Typography.sectionHeader,
    color: M3Colors.onSurface,
    marginTop: 28,
    marginBottom: 12,
  },
  card: {
    paddingHorizontal: 16,
    paddingVertical: 4,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowText: { flex: 1, gap: 4 },
  headline: { ...Typography.listTitle, color: M3Colors.primary },
  meta: { ...Typography.meta, color: M3Colors.outline },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: {
    backgroundColor: M3Colors.surfaceContainerHigh,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: { fontSize: 11, fontWeight: FontWeight.semibold, color: M3Colors.onSurface },
  credit: { alignSelf: 'flex-start', marginTop: 12 },
  creditText: { ...Typography.meta, color: M3Colors.outline },
  creditLink: { color: M3Colors.primary, fontWeight: FontWeight.semibold },
  error: { marginTop: 28 },
});
