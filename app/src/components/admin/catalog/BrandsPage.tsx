// /admin/brands (P5.10): every brand with search, filters, sorting and paging.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchBrands, type BrandListRow, type Tri } from '../../../lib/admin/catalog';
import { ENTITY_STATUSES, formatTime, type Sort } from '../../../lib/admin/catalogLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { Badge, ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { ChipFilter, TriFilter, reviewOptions, useSources } from './ListControls';
import { useLoaded } from './parts';

export default function BrandsPage() {
  const router = useRouter();
  const sources = useSources();
  const [q, setQ] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [hasOwner, setHasOwner] = useState<Tri>(null);
  const [privateLabel, setPrivateLabel] = useState<Tri>(null);
  const [sort, setSort] = useState<Sort>({ key: 'name', dir: 'asc' });
  const [page, setPage] = useState(0);
  const key = JSON.stringify([q, review, status, sourceId, hasOwner, privateLabel, sort, page]);
  const { data, error, reload } = useLoaded(
    () => fetchBrands({ q, review, status, sourceId, hasOwner, privateLabel, sort }, page),
    key,
  );
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };

  const columns: Column<BrandListRow>[] = [
    {
      key: 'name',
      header: 'Name',
      minWidth: 220,
      sortValue: (r) => r.name,
      render: (r) => (
        <View style={s.row}>
          <Text style={s.strong}>{r.name}</Text>
          {r.isPrivateLabel ? <Badge label="private label" tone="info" /> : null}
        </View>
      ),
    },
    { key: 'slug', header: 'Slug', width: 200, render: (r) => <Text style={s.dim}>{r.slug}</Text> },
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
      width: 120,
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
    <View testID="brands-page">
      <PageHeader
        title="Brands"
        subtitle="Every brand, with its owner and where each fact came from."
        testID="admin-page-brands"
      />
      <FilterBar
        testID="brands-search"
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
      <TriFilter label="Has owner" id="has-owner" value={hasOwner} onChange={reset(setHasOwner)} />
      <TriFilter
        label="Private label"
        id="private-label"
        value={privateLabel}
        onChange={reset(setPrivateLabel)}
      />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="brands-error" />
      ) : data ? (
        <DataTable
          testID="brands-table"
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
          onRowPress={(r) => router.push(`/admin/brands/${r.id}` as never)}
          emptyTitle="No brands match"
        />
      ) : (
        <Text style={s.dim} testID="brands-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  body: { ...AdminType.cell, color: AdminColors.text },
  strong: { ...AdminType.cell, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
});
