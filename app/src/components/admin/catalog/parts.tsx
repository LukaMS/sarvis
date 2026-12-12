// Shared pieces of the catalog browser (P5.10): the provenance panel, the every-field table, edge
// lists with their evidence, the audit history and the list shell used by the three list pages.
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import type { EdgeView } from '../../../lib/admin/catalog';
import {
  formatTime,
  isHttp,
  provenanceRows,
  type AuditEntry,
  type ProvenanceInput,
} from '../../../lib/admin/catalogLogic';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { Badge, Card, KeyValuePanel, StatusPill } from '../primitives';

/** Loads once per `key`; the latest request wins. */
export function useLoaded<T>(load: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({
    data: null,
    error: null,
    loading: true,
  });
  const latest = useRef(0);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const n = ++latest.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    load().then(
      (data) => n === latest.current && setState({ data, error: null, loading: false }),
      (e: { message?: string }) =>
        n === latest.current &&
        setState({ data: null, error: e?.message ?? 'Could not load.', loading: false }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the loader's inputs
  }, [key, tick]);
  return { ...state, reload: () => setTick((t) => t + 1) };
}

export function Link({
  label,
  href,
  external,
  testID,
}: {
  label: string;
  href: string;
  external?: boolean;
  testID?: string;
}) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => (external ? void Linking.openURL(href) : router.push(href as never))}
      accessibilityRole="link"
      testID={testID}
    >
      <Text style={s.link}>{label}</Text>
    </Pressable>
  );
}

/** Where a row came from: source, URL, fetch time, method and version, run, review. */
export function ProvenancePanel({
  provenance,
  testID,
  title = 'Provenance',
}: {
  provenance: ProvenanceInput;
  testID: string;
  title?: string;
}) {
  const rows = provenanceRows(provenance)
    .filter((r) => r.value !== null)
    .map((r) => ({
      label: r.label,
      mono: r.mono,
      value: r.href ? (
        <Link
          label={r.value as string}
          href={r.href}
          external={isHttp(r.href)}
          testID={`${testID}-${r.label.toLowerCase().replace(/\s+/g, '-')}`}
        />
      ) : (
        (r.value as string)
      ),
    }));
  return (
    <Card title={title} testID={testID}>
      <KeyValuePanel rows={rows} testID={`${testID}-rows`} />
    </Card>
  );
}

/** Every stored column of the row, locked ones marked. */
export function FieldsPanel({
  fields,
  locked,
  testID,
}: {
  fields: Record<string, unknown>;
  locked: string[];
  testID: string;
}) {
  const rows = Object.entries(fields).map(([k, v]) => ({
    label: locked.includes(k) ? `${k} (locked)` : k,
    mono: true,
    value:
      v === null || v === undefined || (Array.isArray(v) && v.length === 0)
        ? '–'
        : typeof v === 'string'
          ? v
          : JSON.stringify(v),
  }));
  return (
    <Card title="Fields" testID={testID}>
      <KeyValuePanel rows={rows} testID={`${testID}-rows`} />
    </Card>
  );
}

/** Ownership edges with the page that backs each one. */
export function EdgeList({
  edges,
  title,
  emptyText,
  testID,
}: {
  edges: EdgeView[];
  title: string;
  emptyText: string;
  testID: string;
}) {
  return (
    <Card title={`${title} (${edges.length})`} testID={testID}>
      {edges.length === 0 ? <Text style={s.dim}>{emptyText}</Text> : null}
      {edges.map((e) => (
        <View key={e.id} style={s.edge} testID={`${testID}-${e.id}`}>
          <View style={s.edgeHead}>
            {e.other ? (
              <Link
                label={e.other.name}
                href={`/admin/${e.other.kind === 'company' ? 'companies' : 'brands'}/${e.other.id}`}
                testID={`${testID}-${e.id}-link`}
              />
            ) : (
              <Text style={s.body}>(unknown)</Text>
            )}
            <Badge label={e.relation.replace(/_/g, ' ')} />
            <StatusPill status={e.reviewStatus} />
            {e.validTo ? <Badge label={`closed ${e.validTo.slice(0, 10)}`} tone="neutral" /> : null}
            {e.sharePct != null ? <Text style={s.small}>{e.sharePct}%</Text> : null}
            {e.confidence != null ? (
              <Text style={s.small}>confidence {e.confidence.toFixed(2)}</Text>
            ) : null}
          </View>
          <Text style={s.small}>
            {[
              e.provenance.sourceKey,
              e.provenance.method,
              e.provenance.methodVersion,
              formatTime(e.provenance.fetchedAt),
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
          {e.provenance.sourceUrl ? (
            <Link
              label={e.provenance.sourceUrl}
              href={e.provenance.sourceUrl}
              external={isHttp(e.provenance.sourceUrl)}
              testID={`${testID}-${e.id}-url`}
            />
          ) : (
            <Text style={s.small}>No source URL on the edge.</Text>
          )}
          {e.evidence.map((ev) => (
            <View key={ev.id} style={s.evidence} testID={`${testID}-${e.id}-evidence-${ev.id}`}>
              <Text style={s.small}>
                Evidence · {ev.method || 'unknown method'} · {formatTime(ev.fetchedAt) ?? ''}
                {ev.confidence != null ? ` · confidence ${ev.confidence.toFixed(2)}` : ''}
              </Text>
              {ev.sourceUrl ? (
                <Link
                  label={ev.sourceUrl}
                  href={ev.sourceUrl}
                  external={isHttp(ev.sourceUrl)}
                  testID={`${testID}-${e.id}-evidence-${ev.id}-url`}
                />
              ) : null}
            </View>
          ))}
        </View>
      ))}
    </Card>
  );
}

export function AuditHistory({ entries, testID }: { entries: AuditEntry[]; testID: string }) {
  return (
    <Card title={`History (${entries.length})`} testID={testID}>
      {entries.length === 0 ? (
        <Text style={s.dim}>No admin edits or decisions recorded.</Text>
      ) : null}
      {entries.map((a) => (
        <View key={a.id} style={s.edge} testID={`${testID}-${a.id}`}>
          <Text style={s.body}>
            {formatTime(a.at)} · {a.action} ·{' '}
            {a.actor ? `admin ${a.actor.slice(0, 8)}` : 'pipeline'}
          </Text>
          {a.changes.map((c) => (
            <Text key={c} style={[s.small, s.mono]}>
              {c}
            </Text>
          ))}
          {a.note ? <Text style={s.small}>Note: {a.note}</Text> : null}
        </View>
      ))}
    </Card>
  );
}

export function TwoColumns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <View style={s.cols}>
      <View style={s.col}>{left}</View>
      <View style={s.col}>{right}</View>
    </View>
  );
}

const s = StyleSheet.create({
  link: { ...AdminType.body, color: AdminColors.accent, fontWeight: '600' },
  body: { ...AdminType.body, color: AdminColors.text },
  small: { ...AdminType.small, color: AdminColors.textDim },
  dim: { ...AdminType.body, color: AdminColors.textDim },
  mono: { fontFamily: AdminType.mono },
  edge: {
    gap: 4,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
  },
  edgeHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  evidence: {
    marginLeft: 12,
    paddingLeft: 10,
    borderLeftWidth: 2,
    borderLeftColor: AdminColors.accentBorder,
    borderRadius: AdminRadius.sm,
    gap: 2,
  },
  cols: { flexDirection: 'row', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' },
  col: { flex: 1, minWidth: 420, gap: 16 },
});
