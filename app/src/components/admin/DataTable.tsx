// Admin data table: sortable headers and paging over rows held in memory. Server-paged lists (the
// catalog browser) pass `total` and `onPageChange`/`onSortChange` instead and the table only renders.
// The table fits its container (P5.21): fixed-width columns shrink in proportion, down to their
// `minWidth`, and a column without a width takes the space left. When the minimums don't fit, the
// columns keep their preferred widths and the table scrolls sideways.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useMemo, useState, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';

import { AdminColors, AdminRadius, AdminType } from '../../theme/admin';
import { isHovered } from './hover';
import { AdminButton, EmptyState } from './primitives';
import { pageCount, pageSlice, sortRows, type SortDir } from './tableLogic';

export type Column<T> = {
  key: string;
  header: string;
  /** Cell content; defaults to the sort value as text. */
  render?: (row: T) => ReactNode;
  /** Makes the column sortable (client-side unless `onSortChange` is given). */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Preferred width. Without one the column takes the space the others leave. */
  width?: number;
  /** The narrowest the column may shrink to (default: 75% of `width`, or 140 without one). */
  minWidth?: number;
  align?: 'left' | 'right';
};

/** The narrowest a column may get before the table scrolls sideways. */
export function columnMin(c: { width?: number; minWidth?: number }): number {
  return c.minWidth ?? (c.width ? Math.round(c.width * 0.75) : 140);
}

function cellSize(c: { width?: number; minWidth?: number }) {
  const minWidth = columnMin(c);
  return c.width
    ? { flexBasis: c.width, flexGrow: 0, flexShrink: 1, minWidth }
    : { flexBasis: 0, flexGrow: 1, flexShrink: 1, minWidth };
}

export type DataTableProps<T> = {
  columns: Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  testID: string;
  pageSize?: number;
  onRowPress?: (row: T) => void;
  emptyTitle?: string;
  emptyMessage?: string;
  /** Server mode: total row count and controlled page/sort. `rows` is then the current page. */
  total?: number;
  page?: number;
  onPageChange?: (page: number) => void;
  sort?: { key: string; dir: SortDir };
  onSortChange?: (sort: { key: string; dir: SortDir }) => void;
};

export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, rows, rowKey, testID, pageSize = 25, onRowPress } = props;
  const server = props.total !== undefined;
  const [localPage, setLocalPage] = useState(0);
  const [localSort, setLocalSort] = useState<{ key: string; dir: SortDir } | undefined>();
  const sort = props.sort ?? localSort;
  const [fitWidth, setFitWidth] = useState<number | null>(null);
  const minTotal = columns.reduce((sum, c) => sum + columnMin(c), 0);
  // When even the minimums don't fit, the table scrolls anyway, so give it the preferred widths.
  const preferredTotal = columns.reduce((sum, c) => sum + Math.max(c.width ?? 0, columnMin(c)), 0);
  const onLayout = (e: LayoutChangeEvent) => {
    // The wrap has a 1 px border on each side.
    const w = Math.floor(e.nativeEvent.layout.width) - 2;
    if (w > 0 && w !== fitWidth) setFitWidth(w);
  };

  const visible = useMemo(() => {
    if (server) return [...rows];
    const col = columns.find((c) => c.key === sort?.key);
    return pageSlice(sortRows(rows, col?.sortValue, sort?.dir ?? 'asc'), localPage, pageSize);
  }, [server, rows, columns, sort, localPage, pageSize]);

  const total = props.total ?? rows.length;
  const pages = pageCount(total, pageSize);
  const page = Math.min(props.page ?? localPage, pages - 1);
  const setPage = (p: number) => (props.onPageChange ?? setLocalPage)(p);

  const toggleSort = (key: string) => {
    const next = {
      key,
      dir: sort?.key === key && sort.dir === 'asc' ? ('desc' as const) : ('asc' as const),
    };
    (props.onSortChange ?? setLocalSort)(next);
    if (!server) setLocalPage(0);
  };

  return (
    <View style={s.wrap} testID={testID} onLayout={onLayout}>
      <ScrollView horizontal contentContainerStyle={s.scrollContent}>
        <View
          style={fitWidth ? { width: fitWidth >= minTotal ? fitWidth : preferredTotal } : s.table}
        >
          <View style={s.headRow}>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              const cell = [s.cell, cellSize(c), c.align === 'right' && s.right];
              return c.sortValue || (props.onSortChange && c.sortValue) ? (
                <Pressable
                  key={c.key}
                  style={cell}
                  onPress={() => toggleSort(c.key)}
                  accessibilityRole="button"
                  testID={`${testID}-sort-${c.key}`}
                >
                  <View style={s.headInner}>
                    <Text style={s.headText}>{c.header}</Text>
                    <MaterialCommunityIcons
                      name={
                        active
                          ? sort.dir === 'asc'
                            ? 'arrow-up'
                            : 'arrow-down'
                          : 'unfold-more-horizontal'
                      }
                      size={13}
                      color={active ? AdminColors.accent : AdminColors.textFaint}
                    />
                  </View>
                </Pressable>
              ) : (
                <View key={c.key} style={cell}>
                  <Text style={s.headText}>{c.header}</Text>
                </View>
              );
            })}
          </View>
          {visible.length === 0 ? (
            <EmptyState
              title={props.emptyTitle ?? 'Nothing here'}
              message={props.emptyMessage}
              testID={`${testID}-empty`}
            />
          ) : (
            visible.map((row) => {
              const id = rowKey(row);
              const cells = columns.map((c) => (
                <View key={c.key} style={[s.cell, cellSize(c), c.align === 'right' && s.right]}>
                  {c.render ? (
                    c.render(row)
                  ) : (
                    <Text style={s.cellText}>{String(c.sortValue?.(row) ?? '')}</Text>
                  )}
                </View>
              ));
              return onRowPress ? (
                <Pressable
                  key={id}
                  style={(state) => [s.row, isHovered(state) && s.rowHover]}
                  onPress={() => onRowPress(row)}
                  accessibilityRole="button"
                  testID={`${testID}-row-${id}`}
                >
                  {cells}
                </Pressable>
              ) : (
                <View key={id} style={s.row} testID={`${testID}-row-${id}`}>
                  {cells}
                </View>
              );
            })
          )}
        </View>
      </ScrollView>
      {total > pageSize ? (
        <View style={s.footer}>
          <Text style={s.footText} testID={`${testID}-range`}>
            {page * pageSize + 1}–{Math.min(total, (page + 1) * pageSize)} of {total}
          </Text>
          <View style={s.pager}>
            <AdminButton
              label="Previous"
              variant="secondary"
              disabled={page <= 0}
              onPress={() => setPage(page - 1)}
              testID={`${testID}-prev`}
            />
            <AdminButton
              label="Next"
              variant="secondary"
              disabled={page >= pages - 1}
              onPress={() => setPage(page + 1)}
              testID={`${testID}-next`}
            />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: {
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.lg,
    overflow: 'hidden',
  },
  scrollContent: { flexGrow: 1 },
  table: { flex: 1 },
  headRow: {
    flexDirection: 'row',
    backgroundColor: AdminColors.surface2,
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
  },
  headInner: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  headText: { ...AdminType.label, color: AdminColors.textDim, textTransform: 'uppercase' },
  row: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
    alignItems: 'center',
  },
  rowHover: { backgroundColor: AdminColors.surface2 },
  // The legacy admin's td: 9 × 13 px padding, 13 px text.
  cell: { paddingHorizontal: 13, paddingVertical: 9 },
  right: { alignItems: 'flex-end' },
  cellText: { ...AdminType.cell, color: AdminColors.text },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
  },
  footText: { ...AdminType.small, color: AdminColors.textDim },
  pager: { flexDirection: 'row', gap: 8 },
});
