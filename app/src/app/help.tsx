// Help & Support placeholder. The header is configured in the root layout. The method link and the
// contact address are real (P7.12).
import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { PlaceholderLink, StackPlaceholder } from '../components/navigation/PlaceholderScreen';
import { CONTACT_EMAIL, contactMailto } from '../lib/contact';
import { FontWeight, M3Colors, Typography } from '../theme';

export default function HelpScreen() {
  return (
    <StackPlaceholder id="help" title="Help & Support">
      <PlaceholderLink href="/method" label="How Sarvis rates companies" testID="help-method" />
      <Text style={styles.label}>Questions, mistakes or rating corrections</Text>
      <Pressable
        onPress={() => void Linking.openURL(contactMailto('Sarvis help'))}
        accessibilityRole="link"
        accessibilityLabel={`Email ${CONTACT_EMAIL}`}
        testID="help-contact-email"
      >
        <Text style={styles.email}>{CONTACT_EMAIL}</Text>
      </Pressable>
    </StackPlaceholder>
  );
}

const styles = StyleSheet.create({
  label: { ...Typography.secondary, color: M3Colors.onSurfaceVariant, marginTop: 8 },
  email: { fontSize: 15, fontWeight: FontWeight.bold, color: M3Colors.primary, paddingVertical: 6 },
});
