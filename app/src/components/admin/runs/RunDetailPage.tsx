// /admin/runs/<id> (P5.8): one run. Counts, the error summary, events, validation failures by rule
// with sample payloads, and the raw files with a download through a one-minute signed URL. A file
// past its retention shows as deleted, and so do events and failures past their 30 days (P6.9).
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { fetchRunDetail, signRawFile, type RunDetail } from '../../../lib/admin/runs';
import {
  countEntries,
  formatBytes,
  formatDuration,
  formatWhen,
  groupFailures,
  modeLabel,
  payloadText,
  rawFileName,
  rawState,
  RUN_DETAIL_DAYS,
  runDetailPurged,
  type RawFile,
} from '../../../lib/admin/runsLogic';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { useToast } from '../Toast';
import {
  AdminButton,
  Badge,
  Banner,
  Card,
  ErrorPanel,
  KeyValuePanel,
  PageHeader,
  StatusPill,
} from '../primitives';

const SEVERITY_TONE = { error: 'danger', warn: 'warning', info: 'info', debug: 'neutral' } as const;

/** Saves a file from a signed URL without leaving the page. */
function startDownload(url: string, name: string) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export default function RunDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [detail, setDetail] = useState<RunDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setDetail(await fetchRunDetail(String(id)));
    } catch (e) {
      setError((e as { message?: string }).message ?? 'Could not load the run.');
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const download = async (f: RawFile) => {
    setBusy(f.id);
    try {
      startDownload(
        await signRawFile(f.storagePath, rawFileName(f.storagePath)),
        rawFileName(f.storagePath),
      );
    } catch (e) {
      toast.show((e as { message?: string }).message ?? 'Could not get a download link.', 'danger');
    } finally {
      setBusy(null);
    }
  };

  const back = (
    <AdminButton
      label="All runs"
      variant="secondary"
      icon="arrow-left"
      onPress={() => router.push('/admin/runs')}
      testID="run-back"
    />
  );

  if (error) {
    return <ErrorPanel message={error} onRetry={() => void load()} testID="run-error" />;
  }
  if (detail === undefined) return <AdminLoading testID="run-loading" />;
  if (detail === null) {
    return (
      <View>
        <PageHeader title="Run not found" actions={back} testID="admin-page-run" />
        <ErrorPanel title="No run with that id" testID="run-not-found" />
      </View>
    );
  }

  const { run, events, failures, raw } = detail;
  const groups = groupFailures(failures);
  const invalid = run.counts.invalid ?? 0;
  const eventsPurged = runDetailPurged(run, events.length);
  const failuresPurged = invalid > 0 && runDetailPurged(run, failures.length);

  return (
    <View testID="run-page">
      <PageHeader
        title={`${run.sourceKey} · ${run.job}`}
        subtitle={`${modeLabel(run)} run, started ${formatWhen(run.startedAt)}`}
        actions={back}
        testID="admin-page-run"
      />
      <View style={s.stack}>
        <Card title="Summary" testID="run-summary">
          <KeyValuePanel
            rows={[
              {
                label: 'Status',
                value: <StatusPill status={run.status} testID="run-status" />,
              },
              { label: 'Source', value: run.sourceName },
              { label: 'Job', value: `${run.job} ${run.jobVersion}` },
              { label: 'Mode', value: modeLabel(run) },
              { label: 'Started', value: formatWhen(run.startedAt) },
              { label: 'Finished', value: formatWhen(run.finishedAt) },
              { label: 'Duration', value: formatDuration(run.startedAt, run.finishedAt) },
              { label: 'Triggered by', value: run.triggeredBy },
              ...(run.gitSha ? [{ label: 'Commit', value: run.gitSha, mono: true }] : []),
              ...(run.expectedTotal !== null
                ? [{ label: 'Expected total', value: run.expectedTotal.toLocaleString('en-CA') }]
                : []),
              ...(run.dumpUrl ? [{ label: 'Dump', value: run.dumpUrl, mono: true }] : []),
              {
                label: 'Actions run',
                value: run.actionsRunUrl ? (
                  <AdminButton
                    label="Open on GitHub"
                    variant="secondary"
                    onPress={() => void Linking.openURL(run.actionsRunUrl as string)}
                    testID="run-actions-link"
                  />
                ) : (
                  'none'
                ),
              },
            ]}
          />
        </Card>

        {run.errorSummary ? (
          <Banner tone="danger" testID="run-error-summary">
            {run.errorSummary}
          </Banner>
        ) : null}

        <Card title="Counts" testID="run-counts">
          <View style={s.counts}>
            {countEntries(run.counts).map((c) => (
              <View key={c.key} style={s.count} testID={`run-count-${c.key}`}>
                <Text style={s.countLabel}>{c.key.replace(/_/g, ' ')}</Text>
                <Text style={s.countValue}>{c.value.toLocaleString('en-CA')}</Text>
              </View>
            ))}
            {Object.keys(run.counts).length === 0 ? (
              <Text style={s.dim}>No counts were recorded.</Text>
            ) : null}
          </View>
        </Card>

        <Card title={`Events (${events.length})`} testID="run-events">
          {eventsPurged ? (
            <Text style={s.dim} testID="run-events-purged">
              {`Events are kept for ${RUN_DETAIL_DAYS} days; this run's were purged.`}
            </Text>
          ) : events.length === 0 ? (
            <Text style={s.dim}>No events.</Text>
          ) : null}
          {events.map((e) => (
            <View key={e.id} style={s.event} testID={`run-event-${e.id}`}>
              <Badge
                label={e.severity}
                tone={SEVERITY_TONE[e.severity as keyof typeof SEVERITY_TONE] ?? 'neutral'}
              />
              <View style={s.flex1}>
                <Text style={s.body}>
                  <Text style={s.mono}>{e.eventType}</Text> {e.message}
                </Text>
                {e.details ? (
                  <Text style={[s.mono, s.dim]}>{payloadText(e.details, 600)}</Text>
                ) : null}
              </View>
              <Text style={s.dim}>{formatWhen(e.at)}</Text>
            </View>
          ))}
        </Card>

        <Card
          title={`Validation failures (${invalid.toLocaleString('en-CA')})`}
          testID="run-failures"
        >
          {failuresPurged ? (
            <Text style={s.dim} testID="run-failures-purged">
              {`Examples are kept for ${RUN_DETAIL_DAYS} days; this run's were purged. The count above is the total.`}
            </Text>
          ) : groups.length === 0 ? (
            <Text style={s.dim}>No records were rejected.</Text>
          ) : null}
          {!failuresPurged && failures.length < invalid ? (
            <Text style={s.dim}>
              {`The run keeps at most ${failures.length.toLocaleString('en-CA')} examples; the count above is the total.`}
            </Text>
          ) : null}
          {groups.map((g) => (
            <View key={g.rule} style={s.group} testID={`run-failure-group-${g.rule}`}>
              <View style={s.groupHead}>
                <Badge label={g.rule} tone="warning" />
                <Text style={s.strong} testID={`run-failure-count-${g.rule}`}>
                  {g.count}
                </Text>
              </View>
              {g.sample.map((f) => (
                <View key={f.id} style={s.sample}>
                  <Text style={s.body}>
                    {f.recordKey ? <Text style={s.mono}>{f.recordKey} </Text> : null}
                    {f.message}
                  </Text>
                  {f.payload ? <Text style={[s.mono, s.dim]}>{payloadText(f.payload)}</Text> : null}
                </View>
              ))}
            </View>
          ))}
        </Card>

        <Card title={`Raw files (${raw.length})`} testID="run-raw">
          {raw.length === 0 ? <Text style={s.dim}>This run stored no raw files.</Text> : null}
          {raw.map((f) => {
            const gone = rawState(f) === 'deleted';
            return (
              <View key={f.id} style={s.rawRow} testID={`run-raw-${f.id}`}>
                <View style={s.flex1}>
                  <Text style={[s.mono, gone && s.dim]} selectable>
                    {f.storagePath}
                  </Text>
                  <Text style={s.dim}>
                    {formatBytes(f.byteSize)} · fetched {formatWhen(f.fetchedAt)}
                    {f.httpStatus ? ` · HTTP ${f.httpStatus}` : ''}
                    {f.requestUrl ? ` · ${f.requestUrl}` : ''}
                  </Text>
                </View>
                {gone ? (
                  <Badge
                    label={`deleted ${formatWhen(f.deletedAt)}`}
                    tone="neutral"
                    testID={`run-raw-deleted-${f.id}`}
                  />
                ) : (
                  <AdminButton
                    label={busy === f.id ? 'Preparing…' : 'Download'}
                    variant="secondary"
                    icon="download"
                    disabled={busy === f.id}
                    onPress={() => void download(f)}
                    testID={`run-raw-download-${f.id}`}
                  />
                )}
              </View>
            );
          })}
        </Card>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  stack: { gap: 16 },
  flex1: { flex: 1 },
  body: { ...AdminType.body, color: AdminColors.text },
  strong: { ...AdminType.body, color: AdminColors.text, fontWeight: '700' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  mono: { ...AdminType.small, color: AdminColors.text, fontFamily: 'monospace' },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  count: {
    minWidth: 130,
    padding: 10,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.md,
    backgroundColor: AdminColors.surface2,
  },
  countLabel: { ...AdminType.label, color: AdminColors.textDim, textTransform: 'uppercase' },
  countValue: { ...AdminType.h2, color: AdminColors.text },
  event: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
  },
  group: {
    gap: 6,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
  },
  groupHead: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  sample: { paddingLeft: 8, gap: 2 },
  rawRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: AdminColors.border,
  },
});
