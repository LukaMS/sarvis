// Filter rows the three catalog lists share (P5.10).
import { useEffect, useState } from 'react';

import { fetchSourceRefs, type SourceRef, type Tri } from '../../../lib/admin/catalog';
import { REVIEW_STATUSES } from '../../../lib/admin/catalogLogic';
import { FilterBar } from '../FilterBar';

const TRI = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export function TriFilter({
  label,
  id,
  value,
  onChange,
}: {
  label: string;
  id: string;
  value: Tri;
  onChange: (v: Tri) => void;
}) {
  return (
    <FilterBar
      testID={`filter-${id}`}
      label={label}
      search=""
      onSearch={() => undefined}
      hideSearch
      options={TRI}
      selected={value}
      onSelect={(v) => onChange(v as Tri)}
    />
  );
}

export function ChipFilter({
  label,
  id,
  options,
  value,
  onChange,
}: {
  label: string;
  id: string;
  options: readonly string[] | { value: string; label: string }[];
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <FilterBar
      testID={`filter-${id}`}
      label={label}
      search=""
      onSearch={() => undefined}
      hideSearch
      options={options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))}
      selected={value}
      onSelect={onChange}
    />
  );
}

export function useSources(): SourceRef[] {
  const [sources, setSources] = useState<SourceRef[]>([]);
  useEffect(() => {
    fetchSourceRefs().then(setSources, () => setSources([]));
  }, []);
  return sources;
}

export const reviewOptions = REVIEW_STATUSES;
