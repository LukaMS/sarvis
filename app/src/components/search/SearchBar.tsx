// Search input (THEME.md › SearchBar): surfaceContainerHigh row, magnify icon, clear button when non-empty.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { M3Colors, Radius, Spacing } from '../../theme';

interface SearchBarProps {
  value: string;
  onChangeText: (text: string) => void;
  testID: string;
}

export function SearchBar({ value, onChangeText, testID }: SearchBarProps) {
  return (
    <View style={styles.bar}>
      <MaterialCommunityIcons name="magnify" size={20} color={M3Colors.outline} />
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChangeText}
        placeholder="Search products, brands, companies..."
        placeholderTextColor={M3Colors.outline}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search products, brands and companies"
        testID={testID}
      />
      {value.length > 0 ? (
        <Pressable
          onPress={() => onChangeText('')}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          testID={`${testID}-clear`}
        >
          <MaterialCommunityIcons name="close-circle" size={18} color={M3Colors.outlineVariant} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: Spacing.screenGutter,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: Radius.lg,
    backgroundColor: M3Colors.surfaceContainerHigh,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: M3Colors.onSurface,
    padding: 0,
    outlineStyle: 'none',
  } as never,
});
