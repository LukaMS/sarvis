// /admin/companies (P5.10): every company with search, filters, sorting and paging; a row opens
// its detail page.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchCompanies, type CompanyListRow, type Tri } from '../../../lib/admin/catalog';
import { ENTITY_STATUSES, formatTime, type Sort } from '../../../lib/admin/catalogLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { ChipFilter, TriFilter, reviewOptions, useSources } from './ListControls';
import { useLoaded } from './parts';

export default function CompaniesPage() {
  const router = useRouter();
  const sources = useSources();
  const [q, setQ] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [hasParent, setHasParent] = useState<Tri>(null);
  const [sort, setSort] = useState<Sort>({ key: 'name', dir: 'asc' });
  const [page, setPage] = useState(0);
  const key = JSON.stringify([q, review, status, sourceId, hasParent, sort, page]);
  const { data, error, reload } = useLoaded(
    () => fetchCompanies({ q, review, status, sourceId, hasParent, sort }, page),
    key,
  );
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };

  const columns: Column<CompanyListRow>[] = [
    {
      key: 'name',
      header: 'Name',
      minWidth: 170,
      sortValue: (r) => r.name,
      render: (r) => <Text style={s.strong}>{r.name}</Text>,
    },
    { key: 'slug', header: 'Slug', width: 170, render: (r) => <Text style={s.dim}>{r.slug}</Text> },
    {
      key: 'kind',
      header: 'Kind',
      width: 95,
      render: (r) => <Text style={s.body}>{r.kind}</Text>,
    },
    {
      key: 'country',
      header: 'Country',
      width: 85,
      sortValue: (r) => r.country,
      render: (r) => <Text style={s.body}>{r.country ?? '–'}</Text>,
    },
    {
      key: 'review_status',
      header: 'Review',
      width: 115,
      sortValue: (r) => r.reviewStatus,
      render: (r) => <StatusPill status={r.reviewStatus} />,
    },
    {
      key: 'status',
      header: 'Status',
      width: 100,
      sortValue: (r) => r.status,
      render: (r) => <StatusPill status={r.status} />,
    },
    {
      key: 'source',
      header: 'Source',
      width: 110,
      render: (r) => <Text style={s.body}>{r.sourceKey}</Text>,
    },
    {
      key: 'updated_at',
      header: 'Updated',
      width: 160,
      sortValue: (r) => r.updatedAt,
      render: (r) => (
        <Text style={s.dim} numberOfLines={1}>
          {formatTime(r.updatedAt)}
        </Text>
      ),
    },
  ];

  return (
    <View testID="companies-page">
      <PageHeader
        title="Companies"
        subtitle="Every company, with where each fact came from."
        testID="admin-page-companies"
      />
      <FilterBar
        testID="companies-search"
        search={q}
        onSearch={reset(setQ)}
        placeholder="Search name or slug…"
      />
      <ChipFilter
        label="Review"
        id="review"
        options={reviewOptions}
        value={review}
        onChange={reset(setReview)}
      />
      <ChipFilter
        label="Status"
        id="status"
        options={ENTITY_STATUSES}
        value={status}
        onChange={reset(setStatus)}
      />
      <ChipFilter
        label="Source"
        id="source"
        options={sources.map((x) => ({ value: x.id, label: x.key }))}
        value={sourceId}
        onChange={reset(setSourceId)}
      />
      <TriFilter
        label="Has parent"
        id="has-parent"
        value={hasParent}
        onChange={reset(setHasParent)}
      />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="companies-error" />
      ) : data ? (
        <DataTable
          testID="companies-table"
          columns={columns}
          rows={data.rows}
          rowKey={(r) => r.id}
          total={data.total}
          page={page}
          onPageChange={setPage}
          sort={sort}
          onSortChange={(v) => {
            setSort(v);
            setPage(0);
          }}
          onRowPress={(r) => router.push(`/admin/companies/${r.id}` as never)}
          emptyTitle="No companies match"
        />
      ) : (
        <Text style={s.dim} testID="companies-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  body: { ...AdminType.cell, color: AdminColors.text },
  strong: { ...AdminType.cell, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
});
