// /admin/stores (P5.13): banners, stores, prices and reference prices, one tab each. The prices
// tab takes `?store=<id>` or `?product=<id>` from the links on the store and product pages.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Tri } from '../../../lib/admin/catalog';
import { formatTime, isHttp, type Sort } from '../../../lib/admin/catalogLogic';
import {
  PRICE_KINDS,
  STORES_TABS,
  STORE_STATUSES,
  boundVerdict,
  fetchBanners,
  fetchGeographies,
  fetchPrices,
  fetchReferencePrices,
  fetchStores,
  formatBound,
  formatMoney,
  formatUnitPrice,
  idParam,
  parseTab,
  type BannerRow,
  type PriceRow,
  type ReferenceRow,
  type StoreListRow,
  type StoresTab,
} from '../../../lib/admin/stores';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { Badge, ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { ChipFilter, useSources } from './ListControls';
import { Link, useLoaded } from './parts';

export default function StoresPage() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<StoresTab>(parseTab(params.tab));
  useEffect(() => setTab(parseTab(params.tab)), [params.tab]);
  return (
    <View testID="stores-page">
      <PageHeader
        title="Stores and prices"
        subtitle="Banners, stores and the prices seen at them, with where each came from."
        testID="admin-page-stores"
      />
      <View style={s.tabs}>
        {STORES_TABS.map((t) => (
          <Pressable
            key={t.key}
            onPress={() => setTab(t.key)}
            accessibilityRole="tab"
            style={[s.tab, tab === t.key && s.tabActive]}
            testID={`stores-tab-${t.key}`}
          >
            <Text style={[s.tabText, tab === t.key && s.tabTextActive]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
      {tab === 'banners' ? <BannersTab /> : null}
      {tab === 'stores' ? <StoreListTab /> : null}
      {tab === 'prices' ? <PricesTab /> : null}
      {tab === 'reference' ? <ReferenceTab /> : null}
    </View>
  );
}

const sortProps = (sort: Sort, setSort: (s: Sort) => void, setPage: (n: number) => void) => ({
  sort,
  onSortChange: (v: Sort) => {
    setSort(v);
    setPage(0);
  },
});

function BannersTab() {
  const router = useRouter();
  const { data, error, reload } = useLoaded(fetchBanners, 'banners');
  const columns: Column<BannerRow>[] = [
    {
      key: 'name',
      header: 'Banner',
      width: 220,
      sortValue: (r) => r.name,
      render: (r) => <Text style={s.strong}>{r.name}</Text>,
    },
    { key: 'slug', header: 'Slug', width: 180, render: (r) => <Text style={s.dim}>{r.slug}</Text> },
    {
      key: 'operator',
      header: 'Operator',
      width: 220,
      render: (r) =>
        r.operator ? (
          <Link
            label={r.operator.name}
            href={`/admin/companies/${r.operator.id}`}
            testID={`banner-operator-${r.slug}`}
          />
        ) : (
          <Text style={s.dim}>none</Text>
        ),
    },
    {
      key: 'stores',
      header: 'Stores',
      width: 90,
      align: 'right',
      sortValue: (r) => r.stores,
      render: (r) => <Text style={s.body}>{r.stores}</Text>,
    },
    {
      key: 'source',
      header: 'Source',
      width: 130,
      render: (r) => <Text style={s.body}>{r.sourceKey}</Text>,
    },
    {
      key: 'website',
      header: 'Website',
      width: 220,
      render: (r) =>
        r.website ? (
          <Link
            label={r.website}
            href={r.website}
            external={isHttp(r.website)}
            testID={`banner-site-${r.slug}`}
          />
        ) : (
          <Text style={s.dim}>–</Text>
        ),
    },
  ];
  if (error) return <ErrorPanel message={error} onRetry={reload} testID="banners-error" />;
  if (!data) return <Text style={s.dim}>Loading…</Text>;
  return (
    <DataTable
      testID="banners-table"
      columns={columns}
      rows={data}
      rowKey={(r) => r.id}
      pageSize={50}
      onRowPress={(r) => router.push(`/admin/stores?tab=stores&banner=${r.id}` as never)}
      emptyTitle="No banners"
    />
  );
}

function StoreListTab() {
  const router = useRouter();
  const params = useLocalSearchParams<{ banner?: string }>();
  const sources = useSources();
  const [q, setQ] = useState('');
  const [banner, setBanner] = useState<string | null>(idParam(params.banner));
  const [status, setStatus] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [noBanner, setNoBanner] = useState<Tri>(null);
  const [sort, setSort] = useState<Sort>({ key: 'name', dir: 'asc' });
  const [page, setPage] = useState(0);
  const effectiveBanner = noBanner === 'yes' ? 'none' : banner;
  const key = JSON.stringify([q, effectiveBanner, status, sourceId, sort, page]);
  const { data, error, reload } = useLoaded(
    () => fetchStores({ q, banner: effectiveBanner, status, sourceId, sort }, page),
    key,
  );
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };
  const columns: Column<StoreListRow>[] = [
    {
      key: 'name',
      header: 'Store',
      width: 260,
      sortValue: (r) => r.name,
      render: (r) => <Text style={s.strong}>{r.name}</Text>,
    },
    {
      key: 'banner',
      header: 'Banner',
      width: 170,
      render: (r) =>
        r.banner ? (
          <Text style={s.body}>{r.banner.name}</Text>
        ) : (
          <Badge label="no banner" tone="warning" />
        ),
    },
    {
      key: 'city',
      header: 'City',
      width: 150,
      sortValue: (r) => r.city,
      render: (r) => (
        <Text style={s.body}>{[r.city, r.province].filter(Boolean).join(', ') || '–'}</Text>
      ),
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
      width: 130,
      render: (r) => <Text style={s.body}>{r.sourceKey}</Text>,
    },
    {
      key: 'updated_at',
      header: 'Updated',
      width: 170,
      sortValue: (r) => r.updatedAt,
      render: (r) => <Text style={s.dim}>{formatTime(r.updatedAt)}</Text>,
    },
  ];
  return (
    <View>
      <FilterBar
        testID="stores-search"
        search={q}
        onSearch={reset(setQ)}
        placeholder="Search name, slug or city…"
      />
      <ChipFilter
        label="Status"
        id="store-status"
        options={STORE_STATUSES}
        value={status}
        onChange={reset(setStatus)}
      />
      <ChipFilter
        label="Source"
        id="store-source"
        options={sources.map((x) => ({ value: x.id, label: x.key }))}
        value={sourceId}
        onChange={reset(setSourceId)}
      />
      <ChipFilter
        label="No banner"
        id="store-no-banner"
        options={[{ value: 'yes', label: 'Only these' }]}
        value={noBanner}
        onChange={(v) => reset(setNoBanner)(v as Tri)}
      />
      {banner ? (
        <View style={s.chipRow}>
          <Badge label="one banner only" tone="info" testID="stores-banner-filter" />
          <Pressable onPress={() => reset(setBanner)(null)} testID="stores-banner-clear">
            <Text style={s.linkText}>Show all banners</Text>
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="stores-error" />
      ) : data ? (
        <DataTable
          testID="stores-table"
          columns={columns}
          rows={data.rows}
          rowKey={(r) => r.id}
          total={data.total}
          page={page}
          onPageChange={setPage}
          {...sortProps(sort, setSort, setPage)}
          onRowPress={(r) => router.push(`/admin/stores/${r.id}` as never)}
          emptyTitle="No stores match"
        />
      ) : (
        <Text style={s.dim} testID="stores-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

function PricesTab() {
  const params = useLocalSearchParams<{ store?: string; product?: string }>();
  const sources = useSources();
  const storeId = idParam(params.store);
  const productId = idParam(params.product);
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>({ key: 'observed_on', dir: 'desc' });
  const [page, setPage] = useState(0);
  const key = JSON.stringify([storeId, productId, sourceId, kind, sort, page]);
  const { data, error, reload } = useLoaded(
    () => fetchPrices({ storeId, productId, sourceId, kind, sort }, page),
    key,
  );
  const reset =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(0);
    };
  return (
    <View>
      {storeId || productId ? (
        <View style={s.chipRow}>
          <Badge
            label={storeId ? 'one store only' : 'one product only'}
            tone="info"
            testID="prices-scope"
          />
          <Link
            label="Show all prices"
            href="/admin/stores?tab=prices"
            testID="prices-scope-clear"
          />
        </View>
      ) : null}
      <ChipFilter
        label="Source"
        id="price-source"
        options={sources.map((x) => ({ value: x.id, label: x.key }))}
        value={sourceId}
        onChange={reset(setSourceId)}
      />
      <ChipFilter
        label="Kind"
        id="price-kind"
        options={PRICE_KINDS}
        value={kind}
        onChange={reset(setKind)}
      />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="prices-error" />
      ) : data ? (
        <PriceTable
          rows={data.rows}
          total={data.total}
          page={page}
          setPage={setPage}
          sort={sort}
          setSort={setSort}
          showStore={!storeId}
          testID="prices-table"
        />
      ) : (
        <Text style={s.dim} testID="prices-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

/** Price rows with the unit price and the bound it is checked against. Also used on a store page. */
export function PriceTable({
  rows,
  total,
  page,
  setPage,
  sort,
  setSort,
  showStore,
  testID,
}: {
  rows: PriceRow[];
  total: number;
  page: number;
  setPage: (n: number) => void;
  sort: Sort;
  setSort: (s: Sort) => void;
  showStore: boolean;
  testID: string;
}) {
  const columns: Column<PriceRow>[] = [
    {
      key: 'product',
      header: 'Product',
      width: 260,
      render: (r) =>
        r.product ? (
          <Link
            label={r.product.name}
            href={`/admin/products/${r.product.id}`}
            testID={`price-product-${r.id}`}
          />
        ) : (
          <Text style={s.dim}>unmatched listing</Text>
        ),
    },
    ...(showStore
      ? [
          {
            key: 'store',
            header: 'Store',
            width: 200,
            render: (r: PriceRow) =>
              r.store ? (
                <Link
                  label={r.store.name}
                  href={`/admin/stores/${r.store.id}`}
                  testID={`price-store-${r.id}`}
                />
              ) : (
                <Text style={s.dim}>–</Text>
              ),
          } satisfies Column<PriceRow>,
        ]
      : []),
    {
      key: 'price',
      header: 'Price',
      width: 90,
      align: 'right',
      sortValue: (r) => r.price,
      render: (r) => <Text style={s.strong}>{formatMoney(r.price)}</Text>,
    },
    {
      key: 'kind',
      header: 'Kind',
      width: 90,
      render: (r) => <Badge label={r.kind} tone={r.kind === 'sale' ? 'accent' : 'neutral'} />,
    },
    {
      key: 'unit_price',
      header: 'Unit price',
      width: 130,
      align: 'right',
      sortValue: (r) => r.unitPrice,
      render: (r) => <Text style={s.body}>{formatUnitPrice(r.unitPrice, r.unitBasis)}</Text>,
    },
    {
      key: 'bound',
      header: 'Checked against',
      width: 210,
      render: (r) => {
        const v = boundVerdict(r.unitPrice, r.bound);
        return (
          <View style={s.chipRow}>
            <Text style={s.dim}>{r.unitPrice === null ? '–' : formatBound(r.bound)}</Text>
            {v === 'below' || v === 'above' ? <Badge label={`${v} bound`} tone="danger" /> : null}
          </View>
        );
      },
    },
    {
      key: 'observed_on',
      header: 'Seen',
      width: 110,
      sortValue: (r) => r.observedOn,
      render: (r) => <Text style={s.body}>{r.observedOn}</Text>,
    },
    {
      key: 'source',
      header: 'Source',
      width: 220,
      render: (r) => (
        <View>
          <Text style={s.body}>
            {r.sourceKey} · {r.method} {r.methodVersion}
          </Text>
          {r.sourceUrl ? (
            <Link
              label="source page"
              href={r.sourceUrl}
              external={isHttp(r.sourceUrl)}
              testID={`price-url-${r.id}`}
            />
          ) : null}
        </View>
      ),
    },
  ];
  return (
    <DataTable
      testID={testID}
      columns={columns}
      rows={rows}
      rowKey={(r) => String(r.id)}
      total={total}
      page={page}
      onPageChange={setPage}
      {...sortProps(sort, setSort, setPage)}
      emptyTitle="No prices match"
    />
  );
}

function ReferenceTab() {
  const [q, setQ] = useState('');
  const [geography, setGeography] = useState<string | null>(null);
  const [geos, setGeos] = useState<string[]>([]);
  const [sort, setSort] = useState<Sort>({ key: 'ref_month', dir: 'desc' });
  const [page, setPage] = useState(0);
  useEffect(() => {
    fetchGeographies().then(setGeos, () => setGeos([]));
  }, []);
  const { data, error, reload } = useLoaded(
    () => fetchReferencePrices({ q, geography, sort }, page),
    JSON.stringify([q, geography, sort, page]),
  );
  const columns: Column<ReferenceRow>[] = [
    {
      key: 'product_label',
      header: 'Product',
      width: 300,
      sortValue: (r) => r.label,
      render: (r) => <Text style={s.strong}>{r.label}</Text>,
    },
    {
      key: 'category',
      header: 'Category',
      width: 180,
      render: (r) => <Text style={s.body}>{r.category?.name ?? '–'}</Text>,
    },
    {
      key: 'geography',
      header: 'Geography',
      width: 120,
      render: (r) => <Text style={s.body}>{r.geography}</Text>,
    },
    {
      key: 'ref_month',
      header: 'Month',
      width: 100,
      sortValue: (r) => r.month,
      render: (r) => <Text style={s.body}>{r.month.slice(0, 7)}</Text>,
    },
    {
      key: 'value',
      header: 'Value',
      width: 110,
      align: 'right',
      sortValue: (r) => r.value,
      render: (r) => (
        <Text style={s.strong}>
          {formatMoney(r.value)}
          {r.unit ? ` / ${r.unit}` : ''}
        </Text>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      width: 160,
      render: (r) =>
        r.sourceUrl ? (
          <Link
            label={r.vectorId}
            href={r.sourceUrl}
            external={isHttp(r.sourceUrl)}
            testID={`ref-url-${r.id}`}
          />
        ) : (
          <Text style={s.dim}>{r.vectorId}</Text>
        ),
    },
  ];
  return (
    <View>
      <FilterBar
        testID="reference-search"
        search={q}
        onSearch={(v) => {
          setQ(v);
          setPage(0);
        }}
        placeholder="Search the StatCan product label…"
      />
      <ChipFilter
        label="Geography"
        id="ref-geo"
        options={geos}
        value={geography}
        onChange={(v) => {
          setGeography(v);
          setPage(0);
        }}
      />
      {error ? (
        <ErrorPanel message={error} onRetry={reload} testID="reference-error" />
      ) : data ? (
        <DataTable
          testID="reference-table"
          columns={columns}
          rows={data.rows}
          rowKey={(r) => String(r.id)}
          total={data.total}
          page={page}
          onPageChange={setPage}
          {...sortProps(sort, setSort, setPage)}
          emptyTitle="No reference prices match"
        />
      ) : (
        <Text style={s.dim}>Loading…</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  tabs: { flexDirection: 'row', gap: 6, marginBottom: 14 },
  tab: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: AdminRadius.sm,
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
  },
  tabActive: { backgroundColor: AdminColors.accentSoft, borderColor: AdminColors.accent },
  tabText: { ...AdminType.body, color: AdminColors.textDim },
  tabTextActive: { color: AdminColors.accent, fontWeight: '600' },
  chipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
    marginBottom: 8,
  },
  body: { ...AdminType.body, color: AdminColors.text },
  strong: { ...AdminType.body, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  linkText: { ...AdminType.small, color: AdminColors.accent, fontWeight: '600' },
});
