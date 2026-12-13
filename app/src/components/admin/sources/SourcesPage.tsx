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
import { AdminColors, AdminTones, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { AdminButton, Badge, ErrorPanel, PageHeader, StatusPill } from '../primitives';

const SOURCES_MD = 'https://github.com/LukaMS/sarvis/blob/main/docs/catalog/SOURCES.md';

function ExtLink({
  url,
  label,
  testID,
  small,
}: {
  url: string | null;
  label: string;
  testID: string;
  small?: boolean;
}) {
  // Without a URL the label still shows, as plain text (a licence with no page of its own).
  if (!url)
    return (
      <Text style={small ? s.dim : s.body} testID={testID}>
        {label}
      </Text>
    );
  return (
    <Pressable onPress={() => void Linking.openURL(url)} accessibilityRole="link" testID={testID}>
      <Text style={small ? s.linkSmall : s.link}>{label}</Text>
    </Pressable>
  );
}

/** The run's status as a dot colour, in the StatusPill tones. */
function runDot(status: string): string {
  if (status === 'completed') return AdminTones.accent.fg;
  if (status === 'failed') return AdminTones.danger.fg;
  if (status === 'running') return AdminTones.info.fg;
  if (status === 'completed_with_errors') return AdminTones.warning.fg;
  return AdminTones.neutral.fg;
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

  // Eleven columns didn't fit 1280 px (P5.21): the rate limit sits under the kind, the terms link
  // and its check date under the licence, and the three last runs share one column.
  const columns: Column<SourceRow>[] = [
    {
      key: 'source',
      header: 'Source',
      minWidth: 160,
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
      header: 'Kind / rate',
      width: 105,
      sortValue: (r) => r.kind,
      render: (r) => (
        <View>
          <Text style={s.body}>{r.kind.replace(/_/g, ' ')}</Text>
          <Text style={s.dim} numberOfLines={1}>
            {rateText(r.rateLimitPerSec)}
          </Text>
        </View>
      ),
    },
    {
      key: 'verdict',
      header: 'Verdict',
      width: 125,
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
      header: 'Licence / terms',
      width: 185,
      minWidth: 175,
      render: (r) =>
        r.licence || r.termsUrl || r.termsCheckedAt ? (
          <View style={s.stack}>
            {r.licence ? (
              <ExtLink url={r.licenceUrl} label={r.licence} testID={`sources-licence-${r.key}`} />
            ) : null}
            {r.termsUrl || r.termsCheckedAt ? (
              <View style={s.inline}>
                {r.termsUrl ? (
                  <ExtLink url={r.termsUrl} label="Terms" testID={`sources-terms-${r.key}`} small />
                ) : null}
                {r.termsCheckedAt ? (
                  <Text style={s.dim} numberOfLines={1}>
                    checked {r.termsCheckedAt}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        ) : (
          <Text style={s.dim}>–</Text>
        ),
    },
    {
      key: 'auto',
      header: 'Approved without review',
      width: 115,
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
    {
      key: 'runs',
      header: 'Last runs',
      width: 190,
      minWidth: 180,
      render: (r) => {
        const runs = RUN_MODES.flatMap((mode) => {
          const run = r.lastRuns[mode];
          return run ? [{ mode, run }] : [];
        });
        if (runs.length === 0) return <Text style={s.dim}>–</Text>;
        return (
          <View style={s.stack}>
            {runs.map(({ mode, run }) => (
              <Pressable
                key={mode}
                onPress={() => router.push(`/admin/runs/${run.id}` as never)}
                accessibilityRole="link"
                accessibilityLabel={`Last ${mode} run, ${run.status.replace(/_/g, ' ')}`}
                style={s.inline}
                testID={`sources-run-${r.key}-${mode}`}
              >
                <View style={[s.dot, { backgroundColor: runDot(run.status) }]} />
                <Text style={s.dim}>{mode}</Text>
                <Text style={s.linkSmall} numberOfLines={1}>
                  {formatWhen(run.startedAt)}
                </Text>
              </Pressable>
            ))}
          </View>
        );
      },
    },
    {
      key: 'share',
      header: 'Catalog share',
      width: 110,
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
  body: { ...AdminType.cell, color: AdminColors.text },
  link: { ...AdminType.cell, color: AdminColors.accent, fontWeight: '600' },
  linkSmall: { ...AdminType.small, color: AdminColors.accent, fontWeight: '600' },
  strong: { ...AdminType.cell, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  stack: { gap: 2 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 },
});
