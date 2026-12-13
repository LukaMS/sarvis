// /admin/runs (P5.8): every pipeline run, newest first, with filters by source and status, paged on
// the server. A row opens the run's detail page.
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { fetchRuns, fetchRunSources } from '../../../lib/admin/runs';
import {
  RUNS_PAGE_SIZE,
  RUN_STATUSES,
  countsSummary,
  formatDuration,
  formatWhen,
  modeLabel,
  type RunRow,
} from '../../../lib/admin/runsLogic';
import { AdminColors, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { FilterBar } from '../FilterBar';
import { AdminButton, ErrorPanel, PageHeader, StatusPill } from '../primitives';

export default function RunsPage() {
  const router = useRouter();
  const [sources, setSources] = useState<{ value: string; label: string }[]>([]);
  const [sourceKey, setSourceKey] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ rows: RunRow[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await fetchRuns({ sourceKey, status }, page));
    } catch (e) {
      setError((e as { message?: string }).message ?? 'Could not load runs.');
    }
  }, [sourceKey, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    fetchRunSources()
      .then((list) => setSources(list.map((s) => ({ value: s.key, label: s.key }))))
      .catch(() => setSources([]));
  }, []);

  // Nine columns didn't fit 1280 px (P5.21): mode sits under the job and the trigger under the
  // start time, and the counts take the space left.
  const columns: Column<RunRow>[] = [
    {
      key: 'source',
      header: 'Source',
      width: 140,
      render: (r) => (
        <Pressable
          onPress={() => router.push(`/admin/runs/${r.id}` as never)}
          accessibilityRole="link"
          testID={`runs-open-${r.id}`}
        >
          <Text style={s.link}>{r.sourceKey}</Text>
        </Pressable>
      ),
    },
    {
      key: 'job',
      header: 'Job / mode',
      width: 160,
      render: (r) => (
        <View>
          <Text style={s.body}>{r.job}</Text>
          <Text style={s.dim}>{modeLabel(r)}</Text>
        </View>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 175,
      minWidth: 170,
      render: (r) => <StatusPill status={r.status} testID={`runs-status-${r.id}`} />,
    },
    {
      key: 'started',
      header: 'Started / by',
      width: 130,
      render: (r) => (
        <View>
          <Text style={s.body} numberOfLines={1}>
            {formatWhen(r.startedAt)}
          </Text>
          <Text style={s.dim}>{r.triggeredBy}</Text>
        </View>
      ),
    },
    {
      key: 'duration',
      header: 'Duration',
      width: 100,
      render: (r) => <Text style={s.body}>{formatDuration(r.startedAt, r.finishedAt)}</Text>,
    },
    {
      key: 'counts',
      header: 'Counts',
      minWidth: 170,
      render: (r) => <Text style={s.body}>{countsSummary(r.counts)}</Text>,
    },
    {
      key: 'actions',
      header: 'Actions',
      width: 85,
      render: (r) =>
        r.actionsRunUrl ? (
          <AdminButton
            label="Open"
            variant="secondary"
            onPress={() => void Linking.openURL(r.actionsRunUrl as string)}
            testID={`runs-actions-${r.id}`}
          />
        ) : (
          <Text style={s.dim}>–</Text>
        ),
    },
  ];

  return (
    <View testID="runs-page">
      <PageHeader
        title="Runs"
        subtitle="Every pipeline run, newest first."
        testID="admin-page-runs"
        actions={
          <AdminButton
            label="Refresh"
            variant="secondary"
            icon="refresh"
            onPress={() => void load()}
            testID="runs-refresh"
          />
        }
      />
      <FilterBar
        testID="runs-source-filter"
        search=""
        onSearch={() => undefined}
        hideSearch
        options={sources}
        selected={sourceKey}
        onSelect={(v) => {
          setSourceKey(v);
          setPage(0);
        }}
      />
      <FilterBar
        testID="runs-status-filter"
        search=""
        onSearch={() => undefined}
        hideSearch
        options={RUN_STATUSES.map((v) => ({ value: v, label: v.replace(/_/g, ' ') }))}
        selected={status}
        onSelect={(v) => {
          setStatus(v);
          setPage(0);
        }}
      />
      {error ? (
        <ErrorPanel message={error} onRetry={() => void load()} testID="runs-error" />
      ) : data ? (
        <DataTable
          testID="runs-table"
          columns={columns}
          rows={data.rows}
          rowKey={(r) => r.id}
          total={data.total}
          page={page}
          onPageChange={setPage}
          pageSize={RUNS_PAGE_SIZE}
          emptyTitle="No runs match"
        />
      ) : (
        <Text style={s.dim} testID="runs-loading">
          Loading…
        </Text>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  body: { ...AdminType.cell, color: AdminColors.text },
  link: { ...AdminType.cell, color: AdminColors.accent, fontWeight: '600' },
  strong: { ...AdminType.cell, color: AdminColors.text, fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
});
