// /admin/sources (P5.9): one row per `sources` row with its verdict, licence, terms, rate limit,
// the last run of each mode (linking to the run page) and its share of the catalog. Read only:
// SOURCES.md and a migration stay the way to change a source.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchSources } from '../../../lib/admin/sources';
import {
  RUN_MODES,
  rateText,
  shareText,
  verdictStatus,
  type SourceRow,
} from '../../../lib/admin/sourcesLogic';
import { formatWhen } from '../../../lib/admin/runsLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { AdminButton, Badge, ErrorPanel, PageHeader, StatusPill } from '../primitives';

const SOURCES_MD = 'https://github.com/LukaMS/sarvis/blob/main/docs/catalog/SOURCES.md';

function ExtLink({ url, label, testID }: { url: string | null; label: string; testID: string }) {
  if (!url) return <Text style={s.dim}>–</Text>;
  return (
    <Pressable onPress={() => void Linking.openURL(url)} accessibilityRole="link" testID={testID}>
      <Text style={s.link}>{label}</Text>
    </Pressable>
  );
}

export default function SourcesPage() {
  const router = useRouter();
  const [data, setData] = useState<Awaited<ReturnType<typeof fetchSources>> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await fetchSources());
    } catch (e) {
      setError((e as { message?: string }).message ?? 'Could not load sources.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const total = data?.catalogTotal ?? 0;

  const columns: Column<SourceRow>[] = [
    {
      key: 'source',
      header: 'Source',
      width: 190,
      sortValue: (r) => r.key,
      render: (r) => (
        <View>
          <Text style={s.strong} testID={`sources-key-${r.key}`}>
            {r.key}
          </Text>
          <Text style={s.dim}>
            {r.sourcesMdId ? `${r.sourcesMdId} · ` : ''}
            {r.name}
          </Text>
        </View>
      ),
    },
    {
      key: 'kind',
      header: 'Kind',
      width: 100,
      sortValue: (r) => r.kind,
      render: (r) => <Text style={s.body}>{r.kind.replace(/_/g, ' ')}</Text>,
    },
    {
      key: 'verdict',
      header: 'Verdict',
      width: 150,
      sortValue: (r) => r.verdict,
      render: (r) => (
        <View style={s.stack}>
          <StatusPill status={verdictStatus(r.verdict)} testID={`sources-verdict-${r.key}`} />
          <Text style={s.dim}>
            {r.verdict.replace(/_/g, ' ')}
            {r.enabled ? '' : ' · disabled'}
          </Text>
        </View>
      ),
    },
    {
      key: 'licence',
      header: 'Licence',
      width: 150,
      render: (r) =>
        r.licence ? (
          <ExtLink url={r.licenceUrl} label={r.licence} testID={`sources-licence-${r.key}`} />
        ) : (
          <Text style={s.dim}>–</Text>
        ),
    },
    {
      key: 'terms',
      header: 'Terms',
      width: 130,
      render: (r) => (
        <View>
          <ExtLink url={r.termsUrl} label="Terms" testID={`sources-terms-${r.key}`} />
          {r.termsCheckedAt ? <Text style={s.dim}>checked {r.termsCheckedAt}</Text> : null}
        </View>
      ),
    },
    {
      key: 'rate',
      header: 'Rate limit',
      width: 110,
      render: (r) => <Text style={s.body}>{rateText(r.rateLimitPerSec)}</Text>,
    },
    {
      key: 'auto',
      header: 'Approved without review',
      width: 160,
      sortValue: (r) => r.autoApproved,
      render: (r) =>
        r.autoApproved > 0 ? (
          <Text style={s.body} testID={`sources-auto-${r.key}`}>
            {r.autoApproved.toLocaleString('en-CA')} products
          </Text>
        ) : (
          <Text style={s.dim}>–</Text>
        ),
    },
    ...RUN_MODES.map((mode): Column<SourceRow> => ({
      key: `run-${mode}`,
      header: `Last ${mode} run`,
      width: 190,
      render: (r) => {
        const run = r.lastRuns[mode];
        if (!run) return <Text style={s.dim}>–</Text>;
        return (
          <Pressable
            onPress={() => router.push(`/admin/runs/${run.id}` as never)}
            accessibilityRole="link"
            testID={`sources-run-${r.key}-${mode}`}
          >
            <StatusPill status={run.status} />
            <Text style={s.link}>{formatWhen(run.startedAt)}</Text>
          </Pressable>
        );
      },
    })),
    {
      key: 'share',
      header: 'Catalog share',
      width: 150,
      sortValue: (r) => r.products,
      render: (r) => (
        <Text style={s.body} testID={`sources-share-${r.key}`}>
          {shareText(r.products, total)}
        </Text>
      ),
    },
  ];

  return (
    <View testID="sources-page">
      <PageHeader
        title="Sources"
        subtitle="Where the catalog's data comes from, and what each source allows."
        testID="admin-page-sources"
        actions={
          <>
            <AdminButton
              label="SOURCES.md"
              variant="secondary"
              onPress={() => void Linking.openURL(SOURCES_MD)}
              testID="sources-md-link"
            />
            <AdminButton
              label="Refresh"
              variant="secondary"
              icon="refresh"
              onPress={() => void load()}
              testID="sources-refresh"
            />
          </>
        }
      />
      {error ? (
        <ErrorPanel message={error} onRetry={() => void load()} testID="sources-error" />
      ) : data ? (
        <>
          <View style={s.summary}>
            <Badge label={`${data.rows.length} sources`} testID="sources-count" />
            <Text style={s.dim}>
              Catalog share: products from each source, out of {total.toLocaleString('en-CA')}. To
              change a source, edit SOURCES.md and add a migration.
            </Text>
          </View>
          <DataTable
            testID="sources-table"
            columns={columns}
            rows={data.rows}
            rowKey={(r) => r.key}
            pageSize={50}
            emptyTitle="No sources"
          />
        </>
      ) : (
        <Text style={s.dim} testID="sources-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  body: { ...AdminType.body, color: AdminColors.text },
  link: { ...AdminType.body, color: AdminColors.accent, fontWeight: '600' },
  strong: { ...AdminType.body, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  stack: { gap: 2 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
});
