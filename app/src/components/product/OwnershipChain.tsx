// Brand → owner → top parent for the product page. Each company opens its page (P4B.4). A product with no
// brand or no approved owner says so plainly.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { ChainCompany } from '../../lib/catalog/product';
import { FontWeight, M3Colors, Radius, Spacing, Typography } from '../../theme';

interface OwnershipChainProps {
  brandName: string | null;
  chain: ChainCompany[];
}

export function OwnershipChain({ brandName, chain }: OwnershipChainProps) {
  const router = useRouter();
  const steps: { key: string; role: string; name: string; slug?: string }[] = [];
  // A brand that is the owning company itself (Kashi owned by Kashi) is one step, not two.
  const brandIsOwner = !!brandName && chain[0]?.name.toLowerCase() === brandName.toLowerCase();
  if (brandName && !brandIsOwner) steps.push({ key: 'brand', role: 'Brand', name: brandName });
  chain.forEach((c, i) => {
    const last = i === chain.length - 1;
    steps.push({
      key: `company-${c.slug}`,
      role: i === 0 ? (brandIsOwner ? 'Brand' : 'Owned by') : last ? 'Ultimate parent' : 'Parent',
      name: c.name,
      slug: c.slug,
    });
  });

  let note: string | null = null;
  if (!brandName)
    note = "We haven't identified this product's brand yet, so we can't say who owns it.";
  else if (chain.length === 0) note = `We haven't confirmed who owns ${brandName} yet.`;

  return (
    <View testID="product-ownership">
      {steps.map((s, i) => (
        <View key={s.key}>
          {i > 0 ? (
            <MaterialCommunityIcons
              name="arrow-down"
              size={18}
              color={M3Colors.outlineVariant}
              style={styles.arrow}
            />
          ) : null}
          <Pressable
            disabled={!s.slug}
            onPress={() => s.slug && router.push(`/company/${s.slug}`)}
            style={styles.step}
            accessibilityRole={s.slug ? 'button' : 'text'}
            accessibilityLabel={`${s.role}: ${s.name}`}
            testID={`product-chain-${s.key}`}
          >
            <View style={styles.stepText}>
              <Text style={styles.role}>{s.role}</Text>
              <Text style={styles.name}>{s.name}</Text>
            </View>
            {s.slug ? (
              <MaterialCommunityIcons
                name="chevron-right"
                size={20}
                color={M3Colors.outlineVariant}
              />
            ) : null}
          </Pressable>
        </View>
      ))}
      {note ? (
        <Text style={styles.note} testID="product-ownership-note">
          {note}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.lg + 4,
    backgroundColor: M3Colors.surfaceContainerLowest,
  },
  stepText: { flex: 1 },
  role: { ...Typography.kicker, color: M3Colors.outline },
  name: { fontSize: 16, fontWeight: FontWeight.bold, color: M3Colors.onSurface, marginTop: 2 },
  arrow: { alignSelf: 'center', marginVertical: 4 },
  note: { ...Typography.body, color: M3Colors.onSurfaceVariant, marginTop: Spacing.listRowGap },
});
