// /admin/manual-entry (P5.19): find a company, brand or product and add its certifications,
// benchmark ratings, own statements and events right here (the same EntriesPanel as its detail page),
// plus the latest entries across the catalog with their citations. Pressing a row opens its
// subject above, so a legacy entry still waiting for a citation can be cited and approved here.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';

import { formatTime } from '../../../lib/admin/catalogLogic';
import {
  ENTRY_LABEL,
  fetchRecentEntries,
  entryTitle,
  RECENT_PAGE_SIZE,
  searchSubjects,
  SUBJECT_ENTRY_TABLES,
  SUBJECT_LABEL,
  subjectDetailHref,
  type EntryOrigin,
  type RecentEntry,
  type SubjectHit,
  type SubjectTable,
} from '../../../lib/admin/entry';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { DataTable, type Column } from '../DataTable';
import { isHovered } from '../hover';
import { ChipFilter } from '../catalog/ListControls';
import { Link, useLoaded } from '../catalog/parts';
import { AdminButton, Banner, Card, PageHeader, StatusPill } from '../primitives';
import { EntriesPanel } from './EntriesPanel';

const KINDS: { value: SubjectTable; label: string }[] = [
  { value: 'companies', label: 'Company' },
  { value: 'brands', label: 'Brand' },
  { value: 'products', label: 'Product' },
];

const ORIGINS = [
  { value: 'manual', label: 'Entered here' },
  { value: 'legacy', label: 'Legacy import' },
];

type Subject = { table: SubjectTable; id: string; name: string };

export default function ManualEntryPage() {
  const [subject, setSubject] = useState<Subject | null>(null);
  const [origin, setOrigin] = useState<EntryOrigin>('manual');
  const [page, setPage] = useState(0);
  const [tick, setTick] = useState(0);
  const recent = useLoaded(
    () => fetchRecentEntries(origin, page),
    `${origin ?? 'all'}:${page}:${tick}`,
  );

  const columns: Column<RecentEntry>[] = [
    {
      key: 'updated',
      header: 'Updated',
      width: 150,
      render: (r) => <Text style={s.cell}>{formatTime(String(r.row.updated_at ?? ''))}</Text>,
    },
    {
      key: 'entry',
      header: 'Entry',
      render: (r) => (
        <View>
          <Text style={[s.cell, s.strong]}>{entryTitle(r.entryTable, r.row)}</Text>
          <Text style={s.dim}>{ENTRY_LABEL[r.entryTable]}</Text>
        </View>
      ),
    },
    {
      key: 'subject',
      header: 'Subject',
      width: 190,
      render: (r) => (
        <View>
          <Text style={s.cell} numberOfLines={1}>
            {r.subjectName ?? r.subjectId}
          </Text>
          <Text style={s.dim}>{SUBJECT_LABEL[r.subjectTable]}</Text>
        </View>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      width: 100,
      render: (r) => <StatusPill status={r.row.review_status} />,
    },
    {
      key: 'citation',
      header: 'Citation',
      width: 220,
      render: (r) =>
        typeof r.row.document_url === 'string' && r.row.document_url ? (
          <Link
            label={r.row.document_url}
            href={r.row.document_url}
            external
            testID={`manual-entry-recent-cite-${r.row.id}`}
          />
        ) : (
          <Text style={s.dim}>none yet</Text>
        ),
    },
  ];

  return (
    <View style={s.stack} testID="manual-entry">
      <PageHeader
        title="Manual entry"
        subtitle="Certifications, benchmark ratings, companies’ own statements and events, each with the page it came from."
        testID="admin-page-manual-entry"
      />
      {subject ? (
        <Card testID="manual-entry-subject">
          <View style={s.subjectHead}>
            <View style={s.flex1}>
              <Text style={s.subjectName} testID="manual-entry-subject-name">
                {subject.name}
              </Text>
              <Text style={s.dim}>{SUBJECT_LABEL[subject.table]}</Text>
            </View>
            <Link
              label={`Open the ${SUBJECT_LABEL[subject.table]} page`}
              href={subjectDetailHref(subject.table, subject.id)}
              testID="manual-entry-subject-open"
            />
            <AdminButton
              label="Choose another"
              variant="secondary"
              icon="magnify"
              onPress={() => setSubject(null)}
              testID="manual-entry-subject-clear"
            />
          </View>
        </Card>
      ) : (
        <Finder onPick={setSubject} />
      )}
      {subject ? (
        <EntriesPanel
          key={`${subject.table}:${subject.id}`}
          subject={{ table: subject.table, id: subject.id }}
          tables={SUBJECT_ENTRY_TABLES[subject.table]}
          onChanged={() => setTick((t) => t + 1)}
          testID="manual-entry-entries"
        />
      ) : null}

      <Card title="Latest entries" testID="manual-entry-recent">
        <ChipFilter
          label="Origin"
          id="manual-entry-origin"
          options={ORIGINS}
          value={origin}
          onChange={(v) => {
            setOrigin(v as EntryOrigin);
            setPage(0);
          }}
        />
        {recent.error ? (
          <Banner tone="danger" testID="manual-entry-recent-error">
            {recent.error}
          </Banner>
        ) : null}
        {recent.loading && !recent.data ? <Text style={s.dim}>Loading…</Text> : null}
        {recent.data ? (
          <DataTable
            testID="manual-entry-recent-table"
            columns={columns}
            rows={recent.data.rows}
            rowKey={(r) => r.row.id}
            total={recent.data.total}
            page={page}
            pageSize={RECENT_PAGE_SIZE}
            onPageChange={setPage}
            onRowPress={(r) =>
              setSubject({
                table: r.subjectTable,
                id: r.subjectId,
                name: r.subjectName ?? r.subjectId,
              })
            }
            emptyTitle={origin === 'manual' ? 'Nothing entered by hand yet' : 'No entries'}
            emptyMessage={
              origin === 'manual'
                ? 'Find a company, brand or product above to add one.'
                : 'No entries with this origin.'
            }
          />
        ) : null}
      </Card>
    </View>
  );
}

function Finder({ onPick }: { onPick: (s: Subject) => void }) {
  const [table, setTable] = useState<SubjectTable>('companies');
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 300);
    return () => clearTimeout(t);
  }, [input]);
  const searching = query.length >= 2;
  const hits = useLoaded<SubjectHit[]>(
    () => (searching ? searchSubjects(table, query) : Promise.resolve([])),
    `${table}:${searching ? query : ''}`,
  );

  return (
    <Card title="Find a company, brand or product" testID="manual-entry-finder">
      <View style={s.kinds}>
        {KINDS.map((k) => {
          const on = k.value === table;
          return (
            <Pressable
              key={k.value}
              onPress={() => setTable(k.value)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={[s.chip, on && s.chipOn]}
              testID={`manual-entry-kind-${k.value}`}
            >
              <Text style={[s.chipText, on && s.chipTextOn]}>{k.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={s.search}>
        <MaterialCommunityIcons name="magnify" size={16} color={AdminColors.textFaint} />
        <TextInput
          value={input}
          onChangeText={setInput}
          placeholder={
            table === 'products'
              ? 'Product name or barcode'
              : `${SUBJECT_LABEL[table][0]!.toUpperCase()}${SUBJECT_LABEL[table].slice(1)} name or slug`
          }
          placeholderTextColor={AdminColors.textFaint}
          accessibilityLabel="Search"
          style={s.input}
          testID="manual-entry-search"
        />
      </View>
      {hits.error ? (
        <Banner tone="danger" testID="manual-entry-search-error">
          {hits.error}
        </Banner>
      ) : null}
      {!searching ? (
        <Text style={s.dim}>
          Type at least two letters. Companies get certifications, ratings, own statements and
          events; brands and products get certifications.
        </Text>
      ) : hits.loading ? (
        <Text style={s.dim}>Searching…</Text>
      ) : (hits.data ?? []).length === 0 ? (
        <Text style={s.dim} testID="manual-entry-search-empty">
          {`No ${table} match “${query}”.`}
        </Text>
      ) : (
        <View testID="manual-entry-hits">
          {(hits.data ?? []).map((h) => (
            <Pressable
              key={h.id}
              onPress={() => onPick({ table, id: h.id, name: h.name })}
              accessibilityRole="button"
              style={(st) => [s.hit, isHovered(st) && s.hitHover]}
              testID={`manual-entry-hit-${h.id}`}
            >
              <View style={s.flex1}>
                <Text style={[s.cell, s.strong]}>{h.name}</Text>
                {h.detail ? <Text style={s.dim}>{h.detail}</Text> : null}
              </View>
              <StatusPill status={h.reviewStatus} />
            </Pressable>
          ))}
        </View>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  stack: { gap: 16 },
  cell: { ...AdminType.body, color: AdminColors.text },
  strong: { fontWeight: '600' },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  subjectHead: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  subjectName: { ...AdminType.body, fontSize: 16, fontWeight: '700', color: AdminColors.text },
  kinds: { flexDirection: 'row', gap: 6 },
  chip: {
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
    backgroundColor: AdminColors.surface,
  },
  chipOn: { backgroundColor: AdminColors.accentSoft, borderColor: AdminColors.accentBorder },
  chipText: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  chipTextOn: { color: AdminColors.accent },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    maxWidth: 480,
  },
  input: {
    ...AdminType.body,
    color: AdminColors.text,
    flex: 1,
    paddingVertical: 7,
    outlineStyle: 'none',
  } as object,
  hit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
  },
  hitHover: { backgroundColor: AdminColors.surface2 },
});
