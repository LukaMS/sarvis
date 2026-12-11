// Sorting and paging for AdminTable's client-side mode. Pure, so it is unit tested.
export type SortDir = 'asc' | 'desc';

export function sortRows<T>(
  rows: readonly T[],
  value: ((row: T) => string | number | null | undefined) | undefined,
  dir: SortDir,
): T[] {
  if (!value) return [...rows];
  const sign = dir === 'asc' ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: value(row) }))
    .sort((a, b) => {
      // Empty values go last in either direction; ties keep their input order.
      if (a.v == null && b.v == null) return a.i - b.i;
      if (a.v == null) return 1;
      if (b.v == null) return -1;
      const c =
        typeof a.v === 'number' && typeof b.v === 'number'
          ? a.v - b.v
          : String(a.v).localeCompare(String(b.v), undefined, { numeric: true });
      return c === 0 ? a.i - b.i : c * sign;
    })
    .map((x) => x.row);
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}

export function pageSlice<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const p = Math.min(Math.max(0, page), pageCount(rows.length, pageSize) - 1);
  return rows.slice(p * pageSize, (p + 1) * pageSize);
}
