// /admin/brands/<id> (P5.10): one brand with every field, its owner edges and evidence, a sample of
// its products, the provenance of the row and its audit history.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fetchBrandDetail } from '../../../lib/admin/catalog';
import { subjectHref } from '../../../lib/admin/queueLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { isFrozen } from '../../../lib/admin/editLogic';
import { AdminLoading } from '../AdminLoading';
import { AdminButton, Banner, Card, ErrorPanel, PageHeader, StatusPill } from '../primitives';
import { useToast } from '../Toast';
import {
  AuditHistory,
  EdgeList,
  FieldsPanel,
  Link,
  ProvenancePanel,
  TwoColumns,
  useLoaded,
} from './parts';
import { EditPanel } from './EditPanel';
import { EntriesPanel } from '../entry/EntriesPanel';
import { MergeBrandDialog } from './MergeBrandDialog';

export default function BrandDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoaded(() => fetchBrandDetail(id), id);
  const router = useRouter();
  const toast = useToast();
  const [merging, setMerging] = useState(false);
  if (error) return <ErrorPanel message={error} onRetry={reload} testID="brand-detail-error" />;
  if (loading && !data) return <AdminLoading testID="admin-loading" />;
  if (!data)
    return (
      <View>
        <PageHeader title="Brand not found" testID="admin-page-brand-detail" />
        <Link label="Back to brands" href="/admin/brands" testID="brand-detail-back" />
      </View>
    );
  return (
    <View testID="brand-detail">
      <PageHeader
        title={data.name}
        subtitle={`Brand · ${data.slug}`}
        testID="admin-page-brand-detail"
        actions={
          <View style={s.row}>
            <StatusPill
              status={String(data.fields.review_status ?? '')}
              testID="brand-detail-review"
            />
            <StatusPill status={String(data.fields.status ?? '')} testID="brand-detail-status" />
            {!isFrozen(data.fields) ? (
              <AdminButton
                label="Merge into…"
                variant="secondary"
                icon="call-merge"
                onPress={() => setMerging(true)}
                testID="brand-detail-merge"
              />
            ) : null}
          </View>
        }
      />
      <View style={s.links}>
        <Link label="← Brands" href="/admin/brands" testID="brand-detail-back" />
        <Link
          label="Review screen"
          href={subjectHref('brand', data.id)}
          testID="brand-detail-review-link"
        />
      </View>
      {merging ? (
        <MergeBrandDialog
          brand={{ id: data.id, name: data.name, slug: data.slug }}
          onClose={() => setMerging(false)}
          onMerged={(plan) => {
            setMerging(false);
            toast.show(`${plan.from.name} merged into ${plan.into.name}.`, 'accent');
            router.push(`/admin/brands/${plan.into.id}` as never);
          }}
          testID="brand-detail-merge-dialog"
        />
      ) : null}
      {data.mergedInto ? (
        <Banner tone="info" testID="brand-detail-merged">
          {`Merged into ${data.mergedInto.name}.`}
        </Banner>
      ) : null}
      <TwoColumns
        left={
          <>
            <EditPanel
              table="brands"
              id={data.id}
              fields={data.fields}
              locked={data.provenance.lockedFields}
              frozen={isFrozen(data.fields)}
              onSaved={reload}
              testID="brand-detail-edit"
            />
            <EntriesPanel
              subject={{ table: 'brands', id: data.id }}
              tables={['certifications']}
              testID="brand-detail-entries"
            />
            <FieldsPanel
              fields={data.fields}
              locked={data.provenance.lockedFields}
              testID="brand-detail-fields"
            />
            <AuditHistory entries={data.audit} testID="brand-detail-audit" />
          </>
        }
        right={
          <>
            <ProvenancePanel provenance={data.provenance} testID="brand-detail-provenance" />
            <EdgeList
              edges={data.owners}
              title="Owners"
              emptyText="No owner edges: this brand has no owner."
              testID="brand-detail-owners"
            />
            <Card title={`Products (${data.productCount})`} testID="brand-detail-products">
              {data.sampleProducts.length === 0 ? <Text style={s.dim}>No products.</Text> : null}
              {data.sampleProducts.map((p) => (
                <View key={p.id} style={s.row}>
                  <Link
                    label={p.name}
                    href={`/admin/products/${p.id}`}
                    testID={`brand-detail-product-${p.id}`}
                  />
                  <Text style={s.dim}>{p.gtin ?? 'no barcode'}</Text>
                </View>
              ))}
              {data.productCount > data.sampleProducts.length ? (
                <Text style={s.dim}>Showing the first {data.sampleProducts.length}.</Text>
              ) : null}
            </Card>
          </>
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  links: { flexDirection: 'row', gap: 20, marginBottom: 14 },
  dim: { ...AdminType.small, color: AdminColors.textDim },
});
