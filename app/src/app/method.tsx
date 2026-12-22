// How Sarvis rates (P7.12): the method in plain words, the corrections route and the source credits.
// Open to signed-out visitors (root layout). Linked from About, Help and every rating block.
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CATEGORY_DESCRIPTIONS,
  METHOD_CREDITS,
  METHOD_INTRO,
  METHOD_SECTIONS,
  RATING_MEANINGS,
  type MethodBlock,
} from '../components/company/methodContent';
import { CATEGORY_LABELS } from '../components/company/RatingBlock';
import { RatingPill } from '../components/ui/RatingPill';
import type { RatedCategory } from '../lib/catalog/rating';
import { CONTACT_EMAIL, contactMailto } from '../lib/contact';
import { FontWeight, M3Colors, Radius, Spacing, Typography } from '../theme';

const CATEGORY_ORDER: RatedCategory[] = [
  'environment',
  'animal_welfare',
  'labour',
  'human_rights',
  'politics_tax',
];

function Block({ block }: { block: MethodBlock }) {
  switch (block.kind) {
    case 'p':
      return <Text style={styles.body}>{block.text}</Text>;
    case 'list':
      return (
        <View style={styles.list}>
          {block.items.map((item, i) => (
            <View key={i} style={styles.listRow}>
              <Text style={styles.bullet}>•</Text>
              <Text style={[styles.body, styles.listText]}>{item}</Text>
            </View>
          ))}
        </View>
      );
    case 'categories':
      return (
        <View style={styles.card} testID="method-categories">
          {CATEGORY_ORDER.map((c, i) => (
            <View key={c} style={[styles.cardRow, i > 0 && styles.cardRowDivider]}>
              <Text style={styles.cardTitle}>{CATEGORY_LABELS[c]}</Text>
              <Text style={styles.secondary}>{CATEGORY_DESCRIPTIONS[c]}</Text>
            </View>
          ))}
        </View>
      );
    case 'ratings':
      return (
        <View style={styles.card} testID="method-ratings">
          {RATING_MEANINGS.map((m, i) => (
            <View key={m.rating} style={[styles.cardRow, i > 0 && styles.cardRowDivider]}>
              <RatingPill rating={m.rating} style={styles.pill} />
              <Text style={styles.secondary}>{m.text}</Text>
            </View>
          ))}
        </View>
      );
    case 'contact':
      return (
        <Pressable
          onPress={() => void Linking.openURL(contactMailto('Sarvis rating correction'))}
          accessibilityRole="link"
          accessibilityLabel={`Email ${CONTACT_EMAIL}`}
          style={styles.contact}
          testID="method-contact-email"
        >
          <Text style={styles.contactLabel}>Email</Text>
          <Text style={styles.contactAddress}>{CONTACT_EMAIL}</Text>
        </Pressable>
      );
    case 'credits':
      return (
        <View style={styles.list} testID="method-credits">
          {METHOD_CREDITS.map((c) => (
            <Pressable
              key={c.id}
              onPress={() => void Linking.openURL(c.url)}
              accessibilityRole="link"
              style={styles.credit}
              testID={`method-credit-${c.id}`}
            >
              <Text style={styles.creditText}>{c.text}</Text>
            </Pressable>
          ))}
        </View>
      );
  }
}

export default function MethodScreen() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.fill}
      contentContainerStyle={{
        paddingHorizontal: Spacing.screenGutter,
        paddingTop: 16,
        paddingBottom: insets.bottom + 32,
      }}
      testID="screen-method"
    >
      <Text style={styles.title} testID="method-title">
        How Sarvis rates companies
      </Text>
      <Text style={[styles.body, styles.intro]} testID="method-intro">
        {METHOD_INTRO}
      </Text>
      {METHOD_SECTIONS.map((s) => (
        <View key={s.id} style={styles.section} testID={`method-section-${s.id}`}>
          <Text style={styles.sectionTitle}>{s.title}</Text>
          {s.blocks.map((b, i) => (
            <Block key={i} block={b} />
          ))}
        </View>
      ))}
      <Text style={styles.footer} testID="method-rubric-version">
        This page describes rubric v2, approved December 2026.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: M3Colors.surface },
  title: { ...Typography.largeCardTitle, color: M3Colors.onSurface },
  intro: { marginTop: 8 },
  section: { marginTop: 28, gap: 10 },
  sectionTitle: { ...Typography.sectionHeader, color: M3Colors.onSurface },
  body: { ...Typography.body, color: M3Colors.onSurfaceVariant },
  secondary: { ...Typography.secondary, color: M3Colors.onSurfaceVariant },
  list: { gap: 8 },
  listRow: { flexDirection: 'row', gap: 8 },
  bullet: { ...Typography.body, color: M3Colors.primary, fontWeight: FontWeight.bold },
  listText: { flex: 1 },
  card: {
    padding: 16,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  cardRow: { gap: 6, paddingVertical: 8 },
  cardRowDivider: { borderTopWidth: 1, borderTopColor: M3Colors.surfaceContainerHigh },
  cardTitle: { fontSize: 15, fontWeight: FontWeight.bold, color: M3Colors.onSurface },
  pill: { alignSelf: 'flex-start' },
  contact: {
    padding: 16,
    gap: 2,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  contactLabel: { ...Typography.kicker, color: M3Colors.outline },
  contactAddress: { fontSize: 16, fontWeight: FontWeight.bold, color: M3Colors.primary },
  credit: { paddingVertical: 2 },
  creditText: { ...Typography.secondary, color: M3Colors.primary },
  footer: { ...Typography.meta, color: M3Colors.outline, marginTop: 28 },
});
