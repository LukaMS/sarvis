// The Sarvis rating on a company page (P7.9): grade and ring, five category pills, each with its
// rationale and its sources as links. Fact and judgment stay apart: the rating is "Sarvis rating",
// the citations are "Sources", and the footer says the rating is Sarvis's opinion, with links to the
// method page and a correction email (P7.12). Rendered only for a published rating (P7.8); no rating shows nothing here.
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import {
  accessLine,
  type PublishedRating,
  type RatedCategory,
  type RatingCitation,
} from '../../lib/catalog/rating';
import { contactMailto, correctionSubject } from '../../lib/contact';
import { FontWeight, M3Colors, Radius, Typography } from '../../theme';
import { GradeBadge } from '../ui/GradeBadge';
import { RatingPill } from '../ui/RatingPill';
import { ScoreRing } from '../ui/ScoreRing';

export const CATEGORY_LABELS: Record<RatedCategory, string> = {
  environment: 'Environment',
  animal_welfare: 'Animal welfare',
  labour: 'Labour',
  human_rights: 'Human rights',
  politics_tax: 'Politics and tax',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "March 2026" from an ISO timestamp, in UTC so the label does not move with the device's zone. */
export function monthYear(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "Rated March 2026", or the stale wording (RUBRIC §8): "Rated in 2024, being reviewed". */
export function ratedLine(rating: PublishedRating): string | null {
  const when = rating.reviewedAt ?? rating.scoredAt;
  if (!when) return null;
  if (rating.stale) {
    const year = new Date(when).getUTCFullYear();
    return Number.isNaN(year) ? null : `Rated in ${year}, being reviewed`;
  }
  const label = monthYear(when);
  return label ? `Rated ${label}` : null;
}

function citationMeta(c: RatingCitation): string {
  return [c.publisher, monthYear(c.publishedAt), accessLine(c)].filter(Boolean).join(' · ');
}

function Sources({ citations, testID }: { citations: RatingCitation[]; testID: string }) {
  if (citations.length === 0) return null;
  return (
    <View style={styles.sources} testID={testID}>
      <Text style={styles.sourcesLabel}>Sources</Text>
      {citations.map((c, i) => (
        <Pressable
          key={`${c.url}-${i}`}
          onPress={() => void Linking.openURL(c.url)}
          accessibilityRole="link"
          accessibilityLabel={`Source: ${c.title ?? c.url}`}
          style={styles.source}
          testID={`${testID}-${i}`}
        >
          {/* Never cut: Canada.ca's terms ask for the complete title (SOURCES S54). */}
          <Text style={styles.sourceTitle}>{c.title ?? c.url}</Text>
          {citationMeta(c) ? <Text style={styles.sourceMeta}>{citationMeta(c)}</Text> : null}
        </Pressable>
      ))}
    </View>
  );
}

export function RatingBlock({ rating }: { rating: PublishedRating }) {
  const router = useRouter();
  const line = ratedLine(rating);
  return (
    <View style={styles.card} testID="company-rating">
      <Text style={styles.kicker}>Sarvis rating</Text>
      <View style={styles.top}>
        <ScoreRing
          score={rating.overall?.score}
          grade={rating.overall?.grade}
          size={80}
          strokeWidth={6}
          testID="company-rating-ring"
        />
        <View style={styles.topText}>
          <GradeBadge grade={rating.overall?.grade} size="lg" testID="company-rating-grade" />
          {line ? (
            <Text
              style={[styles.meta, rating.stale && styles.stale]}
              testID={rating.stale ? 'company-rating-stale' : 'company-rating-date'}
            >
              {line}
            </Text>
          ) : null}
          {rating.rubricVersion ? (
            <Text style={styles.meta} testID="company-rating-rubric">
              Rubric {rating.rubricVersion}
            </Text>
          ) : null}
        </View>
      </View>
      {rating.inherited ? (
        <Pressable
          onPress={() => router.push(`/company/${rating.ratedAs.slug}`)}
          accessibilityRole="link"
          accessibilityLabel={`Rated as part of ${rating.ratedAs.name}`}
          testID="company-rating-inherited"
        >
          <Text style={styles.inherited}>
            Rated as part of <Text style={styles.link}>{rating.ratedAs.name}</Text>
          </Text>
        </Pressable>
      ) : null}
      {rating.overall?.rationale ? (
        <Text style={styles.rationale} testID="company-rating-overall-rationale">
          {rating.overall.rationale}
        </Text>
      ) : null}
      {rating.categories.map((c) => (
        <View key={c.category} style={styles.category} testID={`company-rating-${c.category}`}>
          <View style={styles.categoryHead}>
            <Text style={styles.categoryName}>{CATEGORY_LABELS[c.category]}</Text>
            <RatingPill rating={c.rating} testID={`company-rating-${c.category}-pill`} />
          </View>
          {c.rationale ? <Text style={styles.rationale}>{c.rationale}</Text> : null}
          <Sources citations={c.citations} testID={`company-rating-${c.category}-sources`} />
        </View>
      ))}
      <View style={styles.footer}>
        <Text style={styles.opinion} testID="company-rating-opinion">
          This rating is Sarvis’s opinion, based on the sources listed above.
        </Text>
        <View style={styles.footerLinks}>
          <Pressable
            onPress={() => router.push('/method')}
            accessibilityRole="link"
            hitSlop={8}
            testID="company-rating-method"
          >
            <Text style={styles.footerLink}>How we rate</Text>
          </Pressable>
          <Pressable
            onPress={() =>
              void Linking.openURL(contactMailto(correctionSubject(rating.ratedAs.name)))
            }
            accessibilityRole="link"
            hitSlop={8}
            testID="company-rating-correction"
          >
            <Text style={styles.footerLink}>Report a correction</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 20,
    padding: 16,
    gap: 12,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  kicker: { ...Typography.kicker, color: M3Colors.outline },
  top: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  topText: { flex: 1, gap: 6, alignItems: 'flex-start' },
  meta: { ...Typography.meta, color: M3Colors.outline },
  stale: { color: M3Colors.onSurfaceVariant, fontWeight: FontWeight.semibold },
  inherited: { ...Typography.secondary, color: M3Colors.onSurfaceVariant },
  link: { color: M3Colors.primary, fontWeight: FontWeight.bold },
  rationale: { ...Typography.body, color: M3Colors.onSurfaceVariant },
  category: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: M3Colors.surfaceContainerHigh,
  },
  categoryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  categoryName: { fontSize: 15, fontWeight: FontWeight.bold, color: M3Colors.onSurface },
  sources: { gap: 4 },
  sourcesLabel: { ...Typography.kicker, color: M3Colors.outline },
  source: { paddingVertical: 4 },
  sourceTitle: { fontSize: 13, fontWeight: FontWeight.semibold, color: M3Colors.primary },
  sourceMeta: { ...Typography.meta, color: M3Colors.outline },
  footer: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: M3Colors.surfaceContainerHigh,
  },
  opinion: { ...Typography.secondary, color: M3Colors.onSurfaceVariant },
  footerLinks: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  footerLink: { fontSize: 13, fontWeight: FontWeight.bold, color: M3Colors.primary },
});
