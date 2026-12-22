// /admin/companies/<id> (P5.10): one company with every field, its parents and subsidiaries and
// the brands it owns, each edge with its evidence, the provenance of the row and its audit history.
import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { fetchCompanyDetail } from '../../../lib/admin/catalog';
import { SUBJECT_ENTRY_TABLES } from '../../../lib/admin/entryLogic';
import { subjectHref } from '../../../lib/admin/queueLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { isFrozen } from '../../../lib/admin/editLogic';
import { AdminLoading } from '../AdminLoading';
import { Banner, Card, ErrorPanel, PageHeader, StatusPill } from '../primitives';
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

export default function CompanyDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoaded(() => fetchCompanyDetail(id), id);
  if (error) return <ErrorPanel message={error} onRetry={reload} testID="company-detail-error" />;
  if (loading && !data) return <AdminLoading testID="admin-loading" />;
  if (!data)
    return (
      <View>
        <PageHeader title="Company not found" testID="admin-page-company-detail" />
        <Link label="Back to companies" href="/admin/companies" testID="company-detail-back" />
      </View>
    );
  const status = String(data.fields.status ?? '');
  const review = String(data.fields.review_status ?? '');
  return (
    <View testID="company-detail">
      <PageHeader
        title={data.name}
        subtitle={`Company · ${data.slug}`}
        testID="admin-page-company-detail"
        actions={
          <View style={s.row}>
            <StatusPill status={review} testID="company-detail-review" />
            <StatusPill status={status} testID="company-detail-status" />
          </View>
        }
      />
      <View style={s.links}>
        <Link label="← Companies" href="/admin/companies" testID="company-detail-back" />
        <Link
          label="Review screen"
          href={subjectHref('company', data.id)}
          testID="company-detail-review-link"
        />
      </View>
      {data.fields.merged_into_id ? (
        <Banner tone="info" testID="company-detail-merged">
          This company was merged into another one; its facts here are frozen.
        </Banner>
      ) : null}
      <TwoColumns
        left={
          <>
            <EditPanel
              table="companies"
              id={data.id}
              fields={data.fields}
              locked={data.provenance.lockedFields}
              frozen={isFrozen(data.fields)}
              onSaved={reload}
              testID="company-detail-edit"
            />
            <EntriesPanel
              subject={{ table: 'companies', id: data.id }}
              tables={SUBJECT_ENTRY_TABLES.companies}
              testID="company-detail-entries"
            />
            <FieldsPanel
              fields={data.fields}
              locked={data.provenance.lockedFields}
              testID="company-detail-fields"
            />
            <AuditHistory entries={data.audit} testID="company-detail-audit" />
          </>
        }
        right={
          <>
            <ProvenancePanel provenance={data.provenance} testID="company-detail-provenance" />
            <Card title="Ownership chain" testID="company-detail-chain">
              <Text style={s.body}>
                {data.ultimateParent ? (
                  <>Ultimate parent: </>
                ) : (
                  <>No approved parent above this company.</>
                )}
              </Text>
              {data.ultimateParent ? (
                <Link
                  label={`${data.ultimateParent.name} (${data.ultimateParent.depth} up)`}
                  href={`/admin/companies/${data.ultimateParent.id}`}
                  testID="company-detail-ultimate"
                />
              ) : null}
              <Text style={s.dim}>Products under its brands: {data.productCount}</Text>
            </Card>
            <EdgeList
              edges={data.parents}
              title="Parents"
              emptyText="No parent edges."
              testID="company-detail-parents"
            />
            <EdgeList
              edges={data.subsidiaries}
              title="Subsidiaries"
              emptyText="No subsidiary edges."
              testID="company-detail-subsidiaries"
            />
            <EdgeList
              edges={data.brands}
              title="Brands owned"
              emptyText="No brand owner edges."
              testID="company-detail-brands"
            />
          </>
        }
      />
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  links: { flexDirection: 'row', gap: 20, marginBottom: 14 },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
});
