// /admin/products/<id> (P5.10): one product with every field, the chain brand → owner → ultimate
// parent, its identifiers and per-source records, the provenance of the row and its audit history.
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { fetchProductDetail } from '../../../lib/admin/catalog';
import { formatTime, isHttp } from '../../../lib/admin/catalogLogic';
import { subjectHref } from '../../../lib/admin/queueLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { isFrozen } from '../../../lib/admin/editLogic';
import { AdminLoading } from '../AdminLoading';
import { Banner, Card, ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { AuditHistory, FieldsPanel, Link, ProvenancePanel, TwoColumns, useLoaded } from './parts';
import { EditPanel } from './EditPanel';
import { EntriesPanel } from '../entry/EntriesPanel';

export default function ProductDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoaded(() => fetchProductDetail(id), id);
  if (error) return <ErrorPanel message={error} onRetry={reload} testID="product-detail-error" />;
  if (loading && !data) return <AdminLoading testID="admin-loading" />;
  if (!data)
    return (
      <View>
        <PageHeader title="Product not found" testID="admin-page-product-detail" />
        <Link label="Back to products" href="/admin/products" testID="product-detail-back" />
      </View>
    );
  return (
    <View testID="product-detail">
      <PageHeader
        title={data.name}
        subtitle={`Product${data.fields.gtin ? ` · ${String(data.fields.gtin)}` : ''}`}
        testID="admin-page-product-detail"
        actions={
          <View style={s.row}>
            <StatusPill
              status={String(data.fields.review_status ?? '')}
              testID="product-detail-review"
            />
            <StatusPill status={String(data.fields.status ?? '')} testID="product-detail-status" />
          </View>
        }
      />
      <View style={s.links}>
        <Link label="← Products" href="/admin/products" testID="product-detail-back" />
        <Link
          label="Review screen"
          href={subjectHref('product', data.id)}
          testID="product-detail-review-link"
        />
      </View>
      {data.mergedInto ? (
        <Banner tone="info" testID="product-detail-merged">
          {`Merged into ${data.mergedInto.name}.`}
        </Banner>
      ) : null}
      <TwoColumns
        left={
          <>
            <EditPanel
              table="products"
              id={data.id}
              fields={data.fields}
              locked={data.provenance.lockedFields}
              names={{ brand: data.brand?.name ?? null, category: data.category?.name ?? null }}
              frozen={isFrozen(data.fields)}
              onSaved={reload}
              testID="product-detail-edit"
            />
            <EntriesPanel
              subject={{ table: 'products', id: data.id }}
              tables={['certifications']}
              testID="product-detail-entries"
            />
            <FieldsPanel
              fields={data.fields}
              locked={data.provenance.lockedFields}
              testID="product-detail-fields"
            />
            <AuditHistory entries={data.audit} testID="product-detail-audit" />
          </>
        }
        right={
          <>
            <ProvenancePanel provenance={data.provenance} testID="product-detail-provenance" />
            <Card title="Brand and owner" testID="product-detail-chain">
              <ChainLine
                label="Brand"
                item={data.brand}
                href="brands"
                testID="product-detail-brand"
              />
              <ChainLine
                label="Owner"
                item={data.owner}
                href="companies"
                testID="product-detail-owner"
              />
              <ChainLine
                label="Ultimate parent"
                item={data.ultimateParent}
                href="companies"
                testID="product-detail-parent"
              />
              <Text style={s.dim}>Category: {data.category?.name ?? 'none'}</Text>
            </Card>
            <Card
              title={`Identifiers (${data.identifiers.length})`}
              testID="product-detail-identifiers"
            >
              {data.identifiers.length === 0 ? (
                <Text style={s.dim}>None besides the GTIN.</Text>
              ) : null}
              {data.identifiers.map((i) => (
                <View key={`${i.scheme}-${i.value}`} style={s.item}>
                  <Text style={s.body}>
                    {i.scheme}: <Text style={s.mono}>{i.value}</Text>
                  </Text>
                  <Text style={s.dim}>{i.method}</Text>
                  {i.sourceUrl ? (
                    <Link label={i.sourceUrl} href={i.sourceUrl} external={isHttp(i.sourceUrl)} />
                  ) : null}
                </View>
              ))}
            </Card>
            <Card title={`Source records (${data.sources.length})`} testID="product-detail-sources">
              {data.sources.length === 0 ? <Text style={s.dim}>No per-source records.</Text> : null}
              {data.sources.map((r) => (
                <View key={`${r.sourceKey}-${r.externalId}`} style={s.item}>
                  <Text style={s.body}>
                    {r.sourceKey} · <Text style={s.mono}>{r.externalId}</Text>
                  </Text>
                  <Text style={s.dim}>
                    {r.method} · {formatTime(r.fetchedAt)}
                  </Text>
                  {r.sourceUrl ? (
                    <Link
                      label={r.sourceUrl}
                      href={r.sourceUrl}
                      external={isHttp(r.sourceUrl)}
                      testID={`product-detail-source-url-${r.sourceKey}`}
                    />
                  ) : null}
                </View>
              ))}
            </Card>
          </>
        }
      />
    </View>
  );
}

function ChainLine({
  label,
  item,
  href,
  testID,
}: {
  label: string;
  item: { id: string; name: string } | null;
  href: 'brands' | 'companies';
  testID: string;
}) {
  return (
    <View style={s.row}>
      <Text style={s.dim}>{label}:</Text>
      {item ? (
        <Link label={item.name} href={`/admin/${href}/${item.id}`} testID={testID} />
      ) : (
        <Text style={s.dim}>none</Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  links: { flexDirection: 'row', gap: 20, marginBottom: 14 },
  item: { gap: 2, paddingVertical: 6, borderTopWidth: 1, borderTopColor: AdminColors.border },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  mono: { fontFamily: AdminType.mono },
});
