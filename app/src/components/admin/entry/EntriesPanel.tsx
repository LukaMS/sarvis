// Manual entry (P5.14, D-139): the certifications, benchmark ratings, own statements and events of one
// company (certifications only for a brand or product), each with the page it came from, and the
// forms to add, edit and retract them. Every save needs a citation URL and the date it was seen.
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  BBFAW_TIER_LABELS,
  BBFAW_TIERS,
  buildCertification,
  buildEvent,
  buildRating,
  buildStatement,
  CERT_SCHEMES,
  CERT_STATUSES,
  citationProblem,
  ENTRY_LABEL,
  entryDetail,
  entryTitle,
  EVENT_KINDS,
  EVENT_STATUSES,
  fetchEntries,
  formFromRow,
  PAGE_KINDS,
  POLICY_COVER_LABELS,
  POLICY_COVERS,
  RATING_SCHEME_LABELS,
  RATING_SCHEMES,
  retractEntry,
  SCHEME_LABELS,
  SEVERITIES,
  saveEntry,
  STATEMENT_CATEGORIES,
  STATEMENT_CATEGORY_LABELS,
  type Built,
  type EntryRow,
  type EntryTable,
  type Form,
  type SubjectTable,
  withRatingScheme,
} from '../../../lib/admin/entry';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminModal } from '../Modal';
import { AdminButton, Badge, Banner, Card, StatusPill } from '../primitives';
import { Link, useLoaded } from '../catalog/parts';
import { useToast } from '../Toast';

const messageOf = (e: unknown) =>
  (e as { message?: string })?.message ?? 'Something went wrong. Nothing was changed.';

interface FieldDef {
  key: string;
  label: string;
  kind: 'text' | 'long' | 'choice';
  options?: readonly string[];
  optionLabels?: Record<string, string>;
  placeholder?: string;
  /** Choice fields that can be left empty get a "none" choice. */
  optional?: boolean;
  /** Rating fields that only these benchmarks have. */
  schemes?: readonly string[];
}

const FIELDS: Record<EntryTable, FieldDef[]> = {
  certifications: [
    {
      key: 'scheme',
      label: 'Scheme',
      kind: 'choice',
      options: CERT_SCHEMES,
      optionLabels: SCHEME_LABELS,
    },
    { key: 'scheme_name', label: 'Scheme name (needed for Other)', kind: 'text' },
    { key: 'status', label: 'Status', kind: 'choice', options: CERT_STATUSES },
    { key: 'certified_on', label: 'Certified on (YYYY-MM-DD)', kind: 'text' },
    { key: 'expires_on', label: 'Expires on (YYYY-MM-DD)', kind: 'text' },
    { key: 'score', label: 'Score (B Corp overall score)', kind: 'text' },
  ],
  external_ratings: [
    {
      key: 'scheme',
      label: 'Benchmark',
      kind: 'choice',
      options: RATING_SCHEMES,
      optionLabels: RATING_SCHEME_LABELS,
    },
    { key: 'period', label: 'Edition (2024 or 2024-06)', kind: 'text' },
    {
      key: 'published_on',
      label: 'The report’s own date (YYYY-MM-DD; without one the rating’s confidence is lower)',
      kind: 'text',
    },
    { key: 'score', label: 'Score', kind: 'text', schemes: ['knowthechain'] },
    { key: 'max_score', label: 'Maximum score', kind: 'text', schemes: ['knowthechain'] },
    {
      key: 'score',
      label: 'Tier',
      kind: 'choice',
      options: BBFAW_TIERS,
      optionLabels: BBFAW_TIER_LABELS,
      schemes: ['bbfaw'],
    },
    {
      key: 'cage_free_policy',
      label: 'Cage-free egg policy',
      kind: 'choice',
      options: POLICY_COVERS,
      optionLabels: POLICY_COVER_LABELS,
      schemes: ['mfa_canada'],
    },
    {
      key: 'cage_free_deadline',
      label: 'Cage-free deadline (year; empty when it gives none)',
      kind: 'text',
      schemes: ['mfa_canada'],
    },
    {
      key: 'score',
      label: 'Cage-free eggs in percent (empty when not reported)',
      kind: 'text',
      schemes: ['mfa_canada'],
    },
    {
      key: 'better_chicken_policy',
      label: 'Better Chicken Commitment policy',
      kind: 'choice',
      options: POLICY_COVERS,
      optionLabels: POLICY_COVER_LABELS,
      schemes: ['mfa_canada'],
    },
  ],
  company_statements: [
    {
      key: 'category',
      label: 'Category it is about',
      kind: 'choice',
      options: STATEMENT_CATEGORIES,
      optionLabels: STATEMENT_CATEGORY_LABELS,
    },
    {
      key: 'quote',
      label: 'One sentence, copied word for word (20 to 300 characters)',
      kind: 'long',
    },
    { key: 'page_title', label: 'The page’s title', kind: 'text' },
    {
      key: 'published_on',
      label: 'The page’s own date (YYYY-MM-DD; empty when it gives none)',
      kind: 'text',
    },
  ],
  company_events: [
    { key: 'kind', label: 'Kind', kind: 'choice', options: EVENT_KINDS },
    { key: 'title', label: 'Title', kind: 'text' },
    { key: 'description', label: 'Description', kind: 'long' },
    { key: 'event_date', label: 'Event date (YYYY-MM-DD)', kind: 'text' },
    { key: 'status', label: 'Status', kind: 'choice', options: EVENT_STATUSES },
    { key: 'severity', label: 'Severity', kind: 'choice', options: SEVERITIES, optional: true },
    {
      key: 'page_kind',
      label: 'The cited page is',
      kind: 'choice',
      options: PAGE_KINDS,
    },
  ],
};

const BUILD: Record<EntryTable, (f: Form) => Built> = {
  certifications: buildCertification,
  external_ratings: buildRating,
  company_statements: buildStatement,
  company_events: buildEvent,
};

const TITLES: Record<EntryTable, string> = {
  certifications: 'Certifications',
  external_ratings: 'Benchmark ratings',
  company_statements: 'The company’s own statements',
  company_events: 'Company events',
};

const SUBJECT_NOTE: Record<EntryTable, string> = {
  certifications: 'B Corp, Fairtrade and similar are entered by hand from the scheme’s own page.',
  external_ratings:
    'KnowTheChain (labour), BBFAW and Mercy For Animals (animal welfare), entered by hand from the published report.',
  company_statements:
    'One sentence from the company’s own policy or report page. It is the company’s claim: never a signal, but it can be the second document a rating needs.',
  company_events: 'Boycotts, controversies, recalls, lawsuits and awards, each with its news page.',
};

type Dialog =
  | { mode: 'form'; table: EntryTable; row: EntryRow | null }
  | { mode: 'retract'; table: EntryTable; row: EntryRow };

export function EntriesPanel({
  subject,
  tables,
  testID,
  onChanged,
}: {
  subject: { table: SubjectTable; id: string };
  tables: EntryTable[];
  testID: string;
  /** Called after an entry is added, edited or retracted. */
  onChanged?: () => void;
}) {
  const toast = useToast();
  const { data, error, loading, reload } = useLoaded(
    () => fetchEntries(subject.table, subject.id),
    `${subject.table}:${subject.id}`,
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const rowsOf = (t: EntryTable): EntryRow[] =>
    !data
      ? []
      : t === 'certifications'
        ? data.certifications
        : t === 'external_ratings'
          ? data.ratings
          : t === 'company_statements'
            ? data.statements
            : data.events;

  return (
    <View style={s.stack} testID={testID}>
      {error ? (
        <Banner tone="danger" testID={`${testID}-error`}>
          {error}
        </Banner>
      ) : null}
      {tables.map((t) => {
        const rows = rowsOf(t);
        return (
          <Card key={t} title={TITLES[t]} testID={`${testID}-${t}`}>
            <Text style={s.dim}>{SUBJECT_NOTE[t]}</Text>
            {loading && !data ? <Text style={s.dim}>Loading…</Text> : null}
            {!loading && rows.length === 0 ? (
              <Text style={s.dim} testID={`${testID}-${t}-empty`}>
                None recorded.
              </Text>
            ) : null}
            {rows.map((r) => (
              <EntryRowView
                key={r.id}
                table={t}
                row={r}
                onEdit={() => setDialog({ mode: 'form', table: t, row: r })}
                onRetract={() => setDialog({ mode: 'retract', table: t, row: r })}
                testID={`${testID}-${t}-${r.id}`}
              />
            ))}
            <View style={s.addRow}>
              <AdminButton
                label={`Add ${ENTRY_LABEL[t]}`}
                variant="secondary"
                icon="plus"
                onPress={() => setDialog({ mode: 'form', table: t, row: null })}
                testID={`${testID}-add-${t}`}
              />
            </View>
          </Card>
        );
      })}
      {dialog?.mode === 'form' ? (
        <EntryForm
          table={dialog.table}
          row={dialog.row}
          subject={subject}
          onClose={() => setDialog(null)}
          onSaved={(created) => {
            setDialog(null);
            toast.show(created ? `${cap(ENTRY_LABEL[dialog.table])} added.` : 'Saved.', 'accent');
            reload();
            onChanged?.();
          }}
          testID={`${testID}-form`}
        />
      ) : null}
      {dialog?.mode === 'retract' ? (
        <RetractDialog
          table={dialog.table}
          row={dialog.row}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast.show(`${cap(ENTRY_LABEL[dialog.table])} retracted.`, 'accent');
            reload();
            onChanged?.();
          }}
          testID={`${testID}-retract`}
        />
      ) : null}
    </View>
  );
}

const cap = (v: string) => v.charAt(0).toUpperCase() + v.slice(1);

function EntryRowView({
  table,
  row,
  onEdit,
  onRetract,
  testID,
}: {
  table: EntryTable;
  row: EntryRow;
  onEdit: () => void;
  onRetract: () => void;
  testID: string;
}) {
  const closed = row.review_status === 'rejected' || row.review_status === 'superseded';
  const url = typeof row.document_url === 'string' ? row.document_url : null;
  return (
    <View style={[s.row, closed && s.rowClosed]} testID={testID}>
      <View style={s.flex1}>
        <View style={s.titleRow}>
          <Text style={[s.title, closed && s.strike]} testID={`${testID}-title`}>
            {entryTitle(table, row)}
          </Text>
          <StatusPill status={row.review_status} testID={`${testID}-status`} />
          {row.method === 'legacy-import' ? <Badge label="legacy" tone="info" /> : null}
        </View>
        <Text style={s.dim}>{entryDetail(table, row)}</Text>
        {url ? <Link label={url} href={url} external testID={`${testID}-source`} /> : null}
      </View>
      {!closed ? (
        <View style={s.actions}>
          <AdminButton
            label={row.review_status === 'pending' ? 'Cite and approve' : 'Edit'}
            variant="secondary"
            onPress={onEdit}
            testID={`${testID}-edit`}
          />
          <AdminButton
            label={row.review_status === 'pending' ? 'Dismiss' : 'Retract'}
            variant="danger"
            onPress={onRetract}
            testID={`${testID}-retract`}
          />
        </View>
      ) : null}
    </View>
  );
}

function EntryForm({
  table,
  row,
  subject,
  onClose,
  onSaved,
  testID,
}: {
  table: EntryTable;
  row: EntryRow | null;
  subject: { table: SubjectTable; id: string };
  onClose: () => void;
  onSaved: (created: boolean) => void;
  testID: string;
}) {
  const [form, setForm] = useState<Form>(() => formFromRow(table, row));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: string, v: string) =>
    setForm((f) =>
      table === 'external_ratings' && k === 'scheme' ? withRatingScheme(f, v) : { ...f, [k]: v },
    );
  const fields = FIELDS[table].filter((f) => !f.schemes || f.schemes.includes(form.scheme ?? ''));
  const label = ENTRY_LABEL[table];

  const submit = async () => {
    const built = BUILD[table](form);
    if (!built.ok) return setErr(built.error);
    const cite = citationProblem(form.source_url ?? '', form.seen_on ?? '');
    if (cite) return setErr(cite);
    setBusy(true);
    setErr(null);
    try {
      await saveEntry({
        table,
        id: row?.id ?? null,
        subject,
        values: built.values,
        sourceUrl: form.source_url ?? '',
        seenOn: form.seen_on ?? '',
        note: form.note,
        pageKind: form.page_kind,
      });
      onSaved(!row);
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title={row ? `Edit ${label}` : `Add ${label}`}
      onClose={() => !busy && onClose()}
      testID={testID}
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID={`${testID}-cancel`}
          />
          <AdminButton
            label={row ? 'Save' : `Add ${label}`}
            disabled={busy}
            onPress={submit}
            testID={`${testID}-save`}
          />
        </>
      }
    >
      <Text style={s.dim}>
        Saved as a manual entry, approved by you, with your note. The page below is stored as the
        source.
      </Text>
      {fields.map((f) => (
        <View key={f.key} style={s.field}>
          <Text style={s.label}>{f.label}</Text>
          {f.kind === 'choice' ? (
            <View style={s.choices}>
              {f.optional ? (
                <Choice
                  label="none"
                  active={(form[f.key] ?? '') === ''}
                  onPress={() => set(f.key, '')}
                  testID={`${testID}-${f.key}-none`}
                />
              ) : null}
              {(f.options ?? []).map((o) => (
                <Choice
                  key={o}
                  label={f.optionLabels?.[o] ?? o}
                  active={form[f.key] === o}
                  onPress={() => set(f.key, o)}
                  testID={`${testID}-${f.key}-${o}`}
                />
              ))}
            </View>
          ) : (
            <TextInput
              value={form[f.key] ?? ''}
              onChangeText={(v) => set(f.key, v)}
              multiline={f.kind === 'long'}
              placeholderTextColor={AdminColors.textFaint}
              style={[s.input, f.kind === 'long' && s.multiline]}
              testID={`${testID}-${f.key}`}
            />
          )}
        </View>
      ))}
      <View style={s.field}>
        <Text style={s.label}>Citation URL (required): the page you read this on</Text>
        <TextInput
          value={form.source_url ?? ''}
          onChangeText={(v) => set('source_url', v)}
          autoCapitalize="none"
          placeholder="https://"
          placeholderTextColor={AdminColors.textFaint}
          style={s.input}
          testID={`${testID}-source_url`}
        />
      </View>
      <View style={s.field}>
        <Text style={s.label}>Date seen (YYYY-MM-DD)</Text>
        <TextInput
          value={form.seen_on ?? ''}
          onChangeText={(v) => set('seen_on', v)}
          style={s.input}
          testID={`${testID}-seen_on`}
        />
      </View>
      <View style={s.field}>
        <Text style={s.label}>Note (optional)</Text>
        <TextInput
          value={form.note ?? ''}
          onChangeText={(v) => set('note', v)}
          style={s.input}
          testID={`${testID}-note`}
        />
      </View>
      {err ? (
        <Banner tone="danger" testID={`${testID}-error`}>
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

function RetractDialog({
  table,
  row,
  onClose,
  onDone,
  testID,
}: {
  table: EntryTable;
  row: EntryRow;
  onClose: () => void;
  onDone: () => void;
  testID: string;
}) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (note.trim() === '') return setErr('Say why you are retracting it.');
    setBusy(true);
    setErr(null);
    try {
      await retractEntry(table, row.id, note);
      onDone();
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AdminModal
      visible
      title={`${row.review_status === 'pending' ? 'Dismiss' : 'Retract'} ${ENTRY_LABEL[table]}`}
      onClose={() => !busy && onClose()}
      testID={testID}
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID={`${testID}-cancel`}
          />
          <AdminButton
            label="Retract"
            variant="danger"
            disabled={busy}
            onPress={submit}
            testID={`${testID}-confirm`}
          />
        </>
      }
    >
      <Text style={s.body}>{entryTitle(table, row)}</Text>
      <Text style={s.dim}>
        The entry is marked rejected and kept in the history; it stops counting. Adding the same
        entry again brings it back.
      </Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Why (required)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID={`${testID}-note`}
      />
      {err ? (
        <Banner tone="danger" testID={`${testID}-error`}>
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

function Choice({
  label,
  active,
  onPress,
  testID,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      style={[s.choice, active && s.choiceActive]}
      testID={testID}
    >
      <Text style={[s.body, active && s.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  stack: { gap: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
  },
  rowClosed: { opacity: 0.6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  title: { ...AdminType.body, color: AdminColors.text, fontWeight: '600' },
  strike: { textDecorationLine: 'line-through' },
  actions: { flexDirection: 'row', gap: 8 },
  addRow: { flexDirection: 'row', marginTop: 8 },
  field: { gap: 4 },
  label: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  input: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...AdminType.body,
    color: AdminColors.text,
  },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  choiceActive: { backgroundColor: AdminColors.accentSoft, borderColor: AdminColors.accent },
  choiceTextActive: { color: AdminColors.accent, fontWeight: '600' },
});
