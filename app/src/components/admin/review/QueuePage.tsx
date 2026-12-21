// /admin/review: the review queue grouped by the brand, company or product each open row is about
// (P5.3). Grouping, filtering and paging happen in the `admin_review_queue` RPC.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { articlesHref } from '../../../lib/admin/articleReviewLogic';
import { fetchReviewQueue } from '../../../lib/admin/queue';
import {
  QUEUE_PAGE_SIZE,
  QUEUE_TYPES,
  ageLabel,
  legacyTables,
  queueRowHref,
  typeCountLabel,
  type QueuePage as QueueData,
  type QueueSubject,
} from '../../../lib/admin/queueLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { AdminLoading } from '../AdminLoading';
import { AdminButton, Badge, ErrorPanel, PageHeader } from '../primitives';

const KIND_LABEL: Record<string, string> = {
  brand: 'Brand',
  company: 'Company',
  product: 'Product',
  story: 'Story',
  other: 'Other',
};

const COLUMNS: Column<QueueSubject>[] = [
  {
    key: 'name',
    header: 'Subject',
    render: (r) => (
      <View style={s.subject}>
        <Text style={s.name} numberOfLines={1}>
          {r.name}
        </Text>
        <Badge
          label={KIND_LABEL[r.kind] ?? r.kind}
          tone={r.kind === 'brand' ? 'accent' : 'neutral'}
        />
      </View>
    ),
  },
  {
    key: 'open',
    header: 'Open',
    width: 170,
    render: (r) => (
      <View>
        {Object.entries(r.types).map(([k, n]) => (
          <Text key={k} style={s.small}>
            {typeCountLabel(k, n)}
          </Text>
        ))}
      </View>
    ),
  },
  {
    key: 'reason',
    header: 'Why',
    width: 380,
    render: (r) => (
      <Text style={s.small} numberOfLines={2}>
        {r.reasons[0]?.reason ?? ''}
      </Text>
    ),
  },
  {
    key: 'products',
    header: 'Products',
    width: 90,
    align: 'right',
    render: (r) => <Text style={s.small}>{r.products.toLocaleString('en-CA')}</Text>,
  },
  {
    key: 'oldest',
    header: 'Oldest',
    width: 90,
    align: 'right',
    render: (r) => <Text style={s.small}>{ageLabel(r.oldest)}</Text>,
  },
];

export default function QueuePage() {
  const router = useRouter();
  const [type, setType] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<QueueData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latest = useRef(0);
  // The chip counts come from the unfiltered side of the response; keep the last full set.
  const [chips, setChips] = useState<Record<string, number>>({});

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(() => {
    const id = ++latest.current;
    fetchReviewQueue({ type, search: debounced }, page).then(
      (d) => {
        if (id !== latest.current) return;
        setData(d);
        setChips(d.byType);
        setError(null);
      },
      (e: unknown) => {
        if (id !== latest.current) return;
        const m = (e as { message?: unknown } | null)?.message;
        setError(typeof m === 'string' && m ? m : 'Could not load the queue.');
      },
    );
  }, [type, debounced, page]);

  useEffect(() => {
    load();
  }, [load, attempt]);

  const onType = (v: string | null) => {
    setType(v);
    setPage(0);
  };
  const onSearch = (v: string) => {
    setSearch(v);
    setPage(0);
  };

  const legacy = type?.startsWith('legacy_fact') ? legacyTables(chips) : [];

  return (
    <>
      <PageHeader
        title="Queue"
        subtitle={
          data
            ? `${data.openRows.toLocaleString('en-CA')} open rows, grouped by what they are about`
            : 'Open review work, grouped by what it is about'
        }
        testID="admin-page-queue"
        actions={
          <AdminButton
            label="Articles"
            variant="secondary"
            icon="newspaper-variant-outline"
            onPress={() => router.push(articlesHref() as never)}
            testID="queue-articles"
          />
        }
      />
      <FilterBar
        testID="queue-filter"
        search={search}
        onSearch={onSearch}
        placeholder="Search by name or slug"
        options={QUEUE_TYPES.map((t) => ({
          value: t.key,
          label: `${t.label} (${chips[t.key] ?? 0})`,
        }))}
        selected={type?.startsWith('legacy_fact') ? 'legacy_fact' : type}
        onSelect={onType}
      />
      {legacy.length > 0 ? (
        <View style={s.sub} testID="queue-legacy-tables">
          <FilterBar
            testID="queue-legacy"
            search=""
            onSearch={() => {}}
            options={legacy.map((t) => ({ value: t.key, label: `${t.label} (${t.n})` }))}
            selected={type === 'legacy_fact' ? null : type}
            onSelect={(v) => onType(v ?? 'legacy_fact')}
            hideSearch
          />
        </View>
      ) : null}
      {error ? (
        <ErrorPanel testID="queue-error" message={error} onRetry={() => setAttempt((a) => a + 1)} />
      ) : !data ? (
        <AdminLoading testID="queue-loading" />
      ) : (
        <DataTable
          testID="queue-table"
          columns={COLUMNS}
          rows={data.rows}
          total={data.total}
          page={page}
          onPageChange={setPage}
          pageSize={QUEUE_PAGE_SIZE}
          rowKey={(r) => `${r.kind}-${r.id}`}
          onRowPress={(r) => router.push(queueRowHref(r) as never)}
          emptyTitle="Nothing in the queue"
          emptyMessage="No open rows match this filter."
        />
      )}
    </>
  );
}

const s = StyleSheet.create({
  subject: { gap: 4 },
  name: { ...AdminType.body, fontWeight: '600', color: AdminColors.text },
  small: { ...AdminType.small, color: AdminColors.textDim },
  sub: { marginTop: -6 },
});
