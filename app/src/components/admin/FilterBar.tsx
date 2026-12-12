// A search box plus chip filters. Controlled: the page owns the values.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AdminColors, AdminRadius, AdminType } from '../../theme/admin';

export type FilterOption = { value: string; label: string };

export function FilterBar({
  search,
  onSearch,
  placeholder = 'Search…',
  options,
  selected,
  onSelect,
  hideSearch,
  label,
  testID,
}: {
  search: string;
  onSearch: (text: string) => void;
  placeholder?: string;
  options?: FilterOption[];
  /** The chosen option's value, or null for "All". */
  selected?: string | null;
  onSelect?: (value: string | null) => void;
  /** Chips only. */
  hideSearch?: boolean;
  /** A small caption before the chips. */
  label?: string;
  testID: string;
}) {
  return (
    <View style={s.bar} testID={testID}>
      {hideSearch ? null : (
        <View style={s.search}>
          <MaterialCommunityIcons name="magnify" size={16} color={AdminColors.textFaint} />
          <TextInput
            value={search}
            onChangeText={onSearch}
            placeholder={placeholder}
            placeholderTextColor={AdminColors.textFaint}
            style={s.input}
            accessibilityLabel={placeholder}
            testID={`${testID}-search`}
          />
        </View>
      )}
      {options && onSelect ? (
        <View style={s.chips}>
          {label ? <Text style={s.caption}>{label}</Text> : null}
          {[{ value: '', label: 'All' }, ...options].map((o) => {
            const on = (selected ?? '') === o.value;
            return (
              <Pressable
                key={o.value || 'all'}
                onPress={() => onSelect(o.value || null)}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                style={[s.chip, on && s.chipOn]}
                testID={`${testID}-chip-${o.value || 'all'}`}
              >
                <Text style={[s.chipText, on && s.chipTextOn]}>{o.label}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginBottom: 14 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 260,
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
  },
  input: {
    ...AdminType.body,
    flex: 1,
    paddingVertical: 7,
    color: AdminColors.text,
    outlineStyle: 'none',
  } as object,
  caption: { ...AdminType.small, color: AdminColors.textDim, alignSelf: 'center', marginRight: 2 },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', flexShrink: 1, maxWidth: '100%' },
  chip: {
    borderWidth: 1,
    borderColor: AdminColors.border,
    backgroundColor: AdminColors.surface,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  chipOn: { backgroundColor: AdminColors.accentSoft, borderColor: AdminColors.accentBorder },
  chipText: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  chipTextOn: { color: AdminColors.accent },
});
