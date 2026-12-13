// /admin/products (P5.10): products by name fragment or barcode, with filters, sorting and paging.
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchProducts, type ProductListRow, type Tri } from '../../../lib/admin/catalog';
import { PRODUCT_STATUSES, formatTime, type Sort } from '../../../lib/admin/catalogLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { ChipFilter, TriFilter, reviewOptions, useSources } from './ListControls';
import { useLoaded } from './parts';

export default function ProductsPage() {
  const router = useRouter();
  const sources = useSources();
  const [q, setQ] = useState('');
  const [review, setReview] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [hasBrand, setHasBrand] = useState<Tri>(null);
  const [hasCategory, setHasCategory] = useState<Tri>(null);
  const [generic, setGeneric] = useState<Tri>(null);
  const [sort, setSort] = useState<Sort>({ key: 'name', dir: 'asc' });
  const [page, setPage] = useState(0);
  const key = JSON.stringify([
    q,
    review,
    status,
    sourceId,
    hasBrand,
    hasCategory,
    generic,
    sort,
    page,
  ]);
  const { data, error, reload } = useLoaded(
    () =>
      fetchProducts({ q, review, status, sourceId, hasBrand, hasCategory, generic, sort }, page),
    key,
  );
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };

  const columns: Column<ProductListRow>[] = [
    {
      key: 'name',
      header: 'Name',
      minWidth: 180,
      sortValue: (r) => r.name,
      // The source sits under the name (P5.21): nine columns don't fit 1280 px.
      render: (r) => (
        <View>
          <Text style={s.strong}>{r.name}</Text>
          <Text style={s.dim}>{r.sourceKey}</Text>
        </View>
      ),
    },
    {
      key: 'brand',
      header: 'Brand',
      width: 130,
      render: (r) => <Text style={s.body}>{r.brandName ?? '–'}</Text>,
    },
    {
      key: 'size',
      header: 'Size',
      width: 75,
      render: (r) => <Text style={s.body}>{r.quantityText ?? '–'}</Text>,
    },
    {
      key: 'gtin',
      header: 'GTIN',
      width: 125,
      sortValue: (r) => r.gtin,
      render: (r) => <Text style={s.mono}>{r.gtin ?? '–'}</Text>,
    },
    {
      key: 'category',
      header: 'Category',
      width: 125,
      render: (r) => <Text style={s.body}>{r.categoryName ?? '–'}</Text>,
    },
    {
      key: 'review_status',
      header: 'Review',
      width: 110,
      sortValue: (r) => r.reviewStatus,
      render: (r) => <StatusPill status={r.reviewStatus} />,
    },
    {
      key: 'status',
      header: 'Status',
      width: 105,
      sortValue: (r) => r.status,
      render: (r) => <StatusPill status={r.status} />,
    },
    {
      key: 'updated_at',
      header: 'Updated',
      width: 150,
      sortValue: (r) => r.updatedAt,
      render: (r) => (
        <Text style={s.dim} numberOfLines={1}>
          {formatTime(r.updatedAt)}
        </Text>
      ),
    },
  ];

  return (
    <View testID="products-page">
      <PageHeader
        title="Products"
        subtitle="Search by name or barcode. Every product shows where its facts came from."
        testID="admin-page-products"
      />
      <FilterBar
        testID="products-search"
        search={q}
        onSearch={reset(setQ)}
        placeholder="Search name or barcode…"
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
        options={PRODUCT_STATUSES}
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
      <TriFilter label="Has brand" id="has-brand" value={hasBrand} onChange={reset(setHasBrand)} />
      <TriFilter
        label="Has category"
        id="has-category"
        value={hasCategory}
        onChange={reset(setHasCategory)}
      />
      <TriFilter label="Generic item" id="generic" value={generic} onChange={reset(setGeneric)} />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="products-error" />
      ) : data ? (
        <DataTable
          testID="products-table"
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
          onRowPress={(r) => router.push(`/admin/products/${r.id}` as never)}
          emptyTitle="No products match"
        />
      ) : (
        <Text style={s.dim} testID="products-loading">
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
  mono: { ...AdminType.small, color: AdminColors.text, fontFamily: AdminType.mono },
});
