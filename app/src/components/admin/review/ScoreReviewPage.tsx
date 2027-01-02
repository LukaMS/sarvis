// /admin/review/score/<company> (P7.11): the newest scoring event of one company on one screen. The
// five categories side by side with their evidence, the overall, and the published version beside
// them with the differences marked. Every decision goes through the P7.10 RPCs after a confirm step.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { describeResult } from '../../../lib/admin/brandReviewLogic';
import { subjectHref } from '../../../lib/admin/queueLogic';
import type { AdminError, DecisionResult } from '../../../lib/admin/review';
import {
  approveLines,
  approveScoreEvent,
  categoryColumns,
  CHANGE_LABEL,
  editProblem,
  editScoreCategory,
  EDIT_RATINGS,
  eventFacts,
  getCoverage,
  getScoreReview,
  isDecidable,
  monthYear,
  overallOf,
  quoteText,
  rejectLines,
  rejectScoreEvent,
  removeScoreCitation,
  stanceLabel,
  type CategoryColumn,
  type Coverage,
  type ScoreCitation,
  type ScoreReview,
  type ScoreRow,
} from '../../../lib/admin/scoreReview';
import { AdminColors, AdminRadius, AdminType, type AdminTone } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { AdminModal } from '../Modal';
import { useToast } from '../Toast';
import {
  AdminButton,
  Badge,
  Banner,
  Card,
  EmptyState,
  ErrorPanel,
  PageHeader,
} from '../primitives';

type Pending = {
  title: string;
  lines: string[];
  confirm: string;
  danger?: boolean;
  noteRequired?: boolean;
  run: (note: string) => Promise<DecisionResult>;
  what: string;
};

const messageOf = (e: unknown) =>
  (e as Partial<AdminError>)?.message ?? (e instanceof Error ? e.message : 'Something went wrong.');

const RATING_TONE: Record<string, AdminTone> = { Good: 'accent', Mixed: 'warning', Poor: 'danger' };
const CHANGE_TONE: Record<string, AdminTone> = { new: 'info', changed: 'warning', same: 'neutral' };

function openUrl(url: string | null) {
  if (url) void Linking.openURL(url);
}

export default function ScoreReviewPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [review, setReview] = useState<ScoreReview | null>(null);
  const [coverage, setCoverage] = useState<Coverage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [editing, setEditing] = useState<CategoryColumn | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const r = await getScoreReview(id);
      if (n !== latest.current) return;
      setReview(r);
      setError(null);
      getCoverage(id).then(
        (c) => n === latest.current && setCoverage(c),
        () => n === latest.current && setCoverage(null),
      );
    } catch (e) {
      if (n === latest.current) setError(messageOf(e));
    }
  }, [id]);

  useEffect(() => {
    setReview(null);
    setCoverage(null);
    load();
  }, [load]);

  const ask = (p: Pending) => {
    setNote('');
    setModalError(null);
    setPending(p);
  };

  const confirm = async () => {
    if (!pending) return;
    if (pending.noteRequired && !note.trim()) {
      setModalError('A note is required.');
      return;
    }
    setBusy(true);
    try {
      const r = await pending.run(note.trim());
      toast.show(describeResult(r, pending.what), r.changed ? 'accent' : 'neutral');
      setPending(null);
      await load();
    } catch (e) {
      setModalError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  if (error)
    return <ErrorPanel testID="score-review-error" message={error} onRetry={() => load()} />;
  if (!review) return <AdminLoading testID="score-review-loading" />;

  const { company, event, published } = review;
  const decidable = isDecidable(review);
  const cols = categoryColumns(review);
  const overall = overallOf(event?.rows);
  const pubOverall = published ? overallOf(published.rows) : null;
  const facts = eventFacts(review);
  const unchanged = cols.every((c) => c.change === 'same' || c.change === 'none');
  const cov: Coverage = coverage ?? { products: 0, inheriting: [], own: 0 };
  const coverageLoaded = coverage !== null;

  const approve = () =>
    event &&
    ask({
      title: `Approve ${company.name}'s ratings`,
      lines: coverageLoaded
        ? approveLines(company.name, cov, unchanged)
        : ['Approving publishes this event’s ratings. (The product count could not be read.)'],
      confirm: 'Approve all',
      what: `Approved ${company.name}'s ratings`,
      run: (n) => approveScoreEvent(event.id, n || undefined),
    });
  const reject = () =>
    event &&
    ask({
      title: `Reject ${company.name}'s ratings`,
      lines: rejectLines(company.name),
      confirm: 'Reject',
      danger: true,
      noteRequired: true,
      what: `Rejected ${company.name}'s ratings`,
      run: (n) => rejectScoreEvent(event.id, n),
    });
  const removeCitation = (c: ScoreCitation, label: string) =>
    ask({
      title: `Remove a ${label} source`,
      lines: [
        `“${c.title}” is taken off this pending rating. A category needs at least 2 sources to be approved.`,
      ],
      confirm: 'Remove source',
      danger: true,
      what: 'Removed the source',
      run: (n) => removeScoreCitation(c.id, n || undefined),
    });

  return (
    <>
      <PageHeader
        title={`Scores · ${company.name}`}
        subtitle={company.slug}
        testID="admin-score-review"
        actions={
          <View style={s.row}>
            <AdminButton
              label="Company"
              variant="secondary"
              icon="domain"
              onPress={() => router.push(subjectHref('company', company.id) as never)}
              testID="score-review-company"
            />
            <AdminButton
              label="Queue"
              variant="secondary"
              icon="arrow-left"
              onPress={() => router.push('/admin/review' as never)}
              testID="score-review-back"
            />
          </View>
        }
      />

      {!event ? (
        <EmptyState
          title="No scoring event"
          message="This company has not been scored yet."
          testID="score-review-empty"
        />
      ) : (
        <>
          <Card testID="score-review-summary">
            <View style={s.row}>
              <Badge
                label={event.status}
                tone={
                  event.status === 'pending'
                    ? 'warning'
                    : event.status === 'approved'
                      ? 'accent'
                      : 'neutral'
                }
                testID="score-review-status"
              />
              <Text style={s.body} testID="score-review-coverage">
                {coverageLoaded
                  ? `Covers ${cov.products.toLocaleString('en-CA')} products` +
                    (cov.inheriting.length > 0
                      ? `, with ${cov.inheriting.length} subsidiar${cov.inheriting.length === 1 ? 'y' : 'ies'} inheriting: ${cov.inheriting
                          .slice(0, 5)
                          .map((x) => x.name)
                          .join(', ')}${cov.inheriting.length > 5 ? '…' : ''}`
                      : '')
                  : 'Counting products…'}
              </Text>
            </View>
            <Text style={s.small} testID="score-review-facts">
              Rubric {facts.rubric ?? '?'} · prompt{' '}
              {facts.prompts.join(', ') || 'none (edited by hand)'} · model{' '}
              {facts.models.join(', ') || 'none'} · cost {facts.cost} · scored{' '}
              {monthYear(event.createdAt)}
            </Text>
          </Card>

          {!decidable ? (
            <Banner tone="info" testID="score-review-decided">
              {`This event is ${event.status}; that decision stands.`}
            </Banner>
          ) : null}

          <View style={s.grid} testID="score-review-grid">
            {cols.map((c) => (
              <CategoryCard
                key={c.category}
                col={c}
                canEdit={decidable}
                hasPublished={!!published}
                onEdit={() => setEditing(c)}
                onRemove={(cit) => removeCitation(cit, c.label)}
              />
            ))}
          </View>

          <Card title="Overall" testID="score-review-overall">
            <View style={s.row}>
              <Text style={s.big} testID="score-review-overall-new">
                {overall.score === null
                  ? 'Not enough categories rated'
                  : `${overall.score} · ${overall.grade}`}
              </Text>
              {overall.confidence !== null ? (
                <Text style={s.small}>confidence {overall.confidence.toFixed(2)}</Text>
              ) : null}
              {overall.preview && decidable ? (
                <Text style={s.small}>(worked out on approval; {overall.rated} of 5 rated)</Text>
              ) : null}
            </View>
            {pubOverall ? (
              <Text style={s.dim} testID="score-review-overall-published">
                Published now:{' '}
                {pubOverall.score === null
                  ? 'no overall'
                  : `${pubOverall.score} · ${pubOverall.grade}`}
                {published?.reviewedAt ? ` (reviewed ${monthYear(published.reviewedAt)})` : ''}
              </Text>
            ) : (
              <Text style={s.dim} testID="score-review-overall-published">
                Nothing published yet.
              </Text>
            )}
          </Card>

          {decidable ? (
            <View style={s.row}>
              <AdminButton
                label="Approve all"
                onPress={approve}
                icon="check"
                testID="score-approve"
              />
              <AdminButton
                label="Reject"
                variant="danger"
                onPress={reject}
                icon="close"
                testID="score-reject"
              />
            </View>
          ) : null}
        </>
      )}

      <AdminModal
        visible={!!pending}
        title={pending?.title ?? ''}
        onClose={() => !busy && setPending(null)}
        testID="score-review-confirm"
        footer={
          <>
            <AdminButton
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={() => setPending(null)}
              testID="score-review-confirm-cancel"
            />
            <AdminButton
              label={pending?.confirm ?? 'Confirm'}
              variant={pending?.danger ? 'danger' : 'primary'}
              disabled={busy}
              onPress={confirm}
              testID="score-review-confirm-ok"
            />
          </>
        }
      >
        {pending?.lines.map((l, i) => (
          <Text key={i} style={s.body}>
            {l}
          </Text>
        ))}
        <TextInput
          value={note}
          onChangeText={setNote}
          placeholder={`Note (${pending?.noteRequired ? 'required' : 'optional'})`}
          placeholderTextColor={AdminColors.textFaint}
          style={s.input}
          testID="score-review-confirm-note"
        />
        {modalError ? (
          <Banner tone="danger" testID="score-review-confirm-error">
            {modalError}
          </Banner>
        ) : null}
      </AdminModal>

      {event && editing?.row ? (
        <EditDialog
          eventId={event.id}
          col={editing}
          onClose={() => setEditing(null)}
          onDone={async (r) => {
            toast.show(
              describeResult(r, `Edited ${editing.label}`),
              r.changed ? 'accent' : 'neutral',
            );
            setEditing(null);
            await load();
          }}
        />
      ) : null}
    </>
  );
}

function RatingPill({ rating }: { rating: string | null }) {
  return <Badge label={rating ?? 'No rating'} tone={RATING_TONE[rating ?? ''] ?? 'neutral'} />;
}

function CategoryCard({
  col,
  canEdit,
  hasPublished,
  onEdit,
  onRemove,
}: {
  col: CategoryColumn;
  canEdit: boolean;
  hasPublished: boolean;
  onEdit: () => void;
  onRemove: (c: ScoreCitation) => void;
}) {
  const { row, published } = col;
  return (
    <View style={s.cat} testID={`score-cat-${col.category}`}>
      <View style={s.row}>
        <Text style={s.name}>{col.label}</Text>
        {col.change !== 'none' && hasPublished ? (
          <Badge
            label={CHANGE_LABEL[col.change]}
            tone={CHANGE_TONE[col.change] ?? 'neutral'}
            testID={`score-cat-${col.category}-change`}
          />
        ) : null}
      </View>
      {row ? (
        <>
          <View style={s.row}>
            <View testID={`score-cat-${col.category}-rating`}>
              <RatingPill rating={row.rating} />
            </View>
            {row.confidence !== null ? (
              <Text style={s.small}>confidence {row.confidence.toFixed(2)}</Text>
            ) : null}
            {row.method === 'manual' ? <Badge label="edited" tone="info" /> : null}
          </View>
          <Text style={s.body} testID={`score-cat-${col.category}-rationale`}>
            {row.rationale ?? 'No rationale.'}
          </Text>
          <Evidence row={row} category={col.category} canEdit={canEdit} onRemove={onRemove} />
          {canEdit ? (
            <AdminButton
              label="Edit"
              variant="secondary"
              icon="pencil"
              onPress={onEdit}
              testID={`score-cat-${col.category}-edit`}
            />
          ) : null}
        </>
      ) : (
        <Text style={s.dim} testID={`score-cat-${col.category}-none`}>
          Not enough evidence: no rating.
        </Text>
      )}
      {hasPublished ? (
        <View style={s.published} testID={`score-cat-${col.category}-published`}>
          <Text style={s.small}>Published</Text>
          {published ? (
            <>
              <RatingPill rating={published.rating} />
              <Text style={s.small} numberOfLines={4}>
                {published.rationale ?? ''}
              </Text>
            </>
          ) : (
            <Text style={s.small}>No published rating</Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** The document's words in quotation marks and italics; Sarvis's own summary in plain text (D-201). */
function Quote({ quote, testID }: { quote: string; testID: string }) {
  const { text, ownWords } = quoteText(quote);
  return (
    <Text style={ownWords ? s.ownWords : s.quote} testID={testID}>
      {text}
    </Text>
  );
}

function Evidence({
  row,
  category,
  canEdit,
  onRemove,
}: {
  row: ScoreRow;
  category: string;
  canEdit: boolean;
  onRemove: (c: ScoreCitation) => void;
}) {
  if (row.citations.length === 0) return <Text style={s.small}>No sources.</Text>;
  return (
    <View style={s.evidence}>
      <Text style={s.small}>Sources ({row.citations.length})</Text>
      {row.citations.map((c) => (
        <View key={c.id} style={s.item} testID={`score-cit-${c.id}`}>
          {c.quote ? <Quote quote={c.quote} testID={`score-cit-${c.id}-quote`} /> : null}
          <Text style={s.small}>
            {stanceLabel(c.stance)} · {c.publisher ?? 'Unknown publisher'}
            {c.publishedAt ? ` · ${monthYear(c.publishedAt)}` : ''}
          </Text>
          <View style={s.row}>
            <Pressable
              onPress={() => openUrl(c.url)}
              accessibilityRole="link"
              testID={`score-cit-${c.id}-link`}
            >
              <Text style={s.link}>{c.title}</Text>
            </Pressable>
            {canEdit ? (
              <Pressable
                onPress={() => onRemove(c)}
                accessibilityRole="button"
                testID={`score-cit-${c.id}-remove`}
                aria-label={`Remove source from ${category}`}
              >
                <Text style={s.remove}>Remove</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function EditDialog({
  eventId,
  col,
  onClose,
  onDone,
}: {
  eventId: string;
  col: CategoryColumn;
  onClose: () => void;
  onDone: (r: DecisionResult) => Promise<void>;
}) {
  const row = col.row as ScoreRow;
  const [rating, setRating] = useState(row.rating ?? '');
  const [rationale, setRationale] = useState(row.rationale ?? '');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    const problem = editProblem(rating, rationale, row);
    if (problem) return setErr(problem);
    setBusy(true);
    try {
      const patch = {
        ...(rating !== row.rating ? { rating } : {}),
        ...(rationale.trim() !== (row.rationale ?? '') ? { rationale: rationale.trim() } : {}),
      };
      await onDone(await editScoreCategory(eventId, col.category, patch, note.trim() || undefined));
    } catch (e) {
      setErr(messageOf(e));
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title={`Edit ${col.label}`}
      onClose={() => !busy && onClose()}
      testID="score-edit"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="score-edit-cancel"
          />
          <AdminButton
            label="Save edit"
            disabled={busy}
            onPress={submit}
            testID="score-edit-save"
          />
        </>
      }
    >
      <Text style={s.body}>
        Your edit replaces the model’s rating (kept as superseded). The overall is worked out again
        on approval.
      </Text>
      <View style={s.row}>
        {EDIT_RATINGS.map((r) => (
          <Pressable
            key={r}
            onPress={() => setRating(r)}
            accessibilityRole="button"
            accessibilityState={{ selected: rating === r }}
            style={[s.choice, rating === r && s.choiceOn]}
            testID={`score-edit-${r}`}
          >
            <Text style={[s.body, rating === r && s.choiceTextOn]}>{r}</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        value={rationale}
        onChangeText={setRationale}
        multiline
        numberOfLines={5}
        placeholder="Rationale"
        placeholderTextColor={AdminColors.textFaint}
        style={[s.input, s.area]}
        testID="score-edit-rationale"
      />
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID="score-edit-note"
      />
      {err ? (
        <Banner tone="danger" testID="score-edit-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  grid: { flexDirection: 'row', gap: 12, flexWrap: 'wrap', alignItems: 'flex-start' },
  cat: {
    flexGrow: 1,
    flexBasis: 170,
    minWidth: 170,
    maxWidth: 420,
    gap: 8,
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.md,
    padding: 12,
  },
  published: {
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
    paddingTop: 8,
    alignItems: 'flex-start',
  },
  evidence: { gap: 6 },
  item: { gap: 2, borderTopWidth: 1, borderTopColor: AdminColors.border, paddingTop: 6 },
  quote: { ...AdminType.small, color: AdminColors.text, fontStyle: 'italic' },
  ownWords: { ...AdminType.small, color: AdminColors.text },
  name: { ...AdminType.body, fontWeight: '700', color: AdminColors.text },
  body: { ...AdminType.body, color: AdminColors.text },
  big: { ...AdminType.body, fontSize: 20, fontWeight: '700', color: AdminColors.text },
  link: { ...AdminType.small, color: AdminColors.accent, fontWeight: '600' },
  remove: { ...AdminType.small, color: AdminColors.danger, fontWeight: '600' },
  dim: { ...AdminType.body, color: AdminColors.textDim },
  small: { ...AdminType.small, color: AdminColors.textDim },
  input: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...AdminType.body,
    color: AdminColors.text,
  },
  area: { minHeight: 100, textAlignVertical: 'top' },
  choice: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  choiceOn: { backgroundColor: AdminColors.accent, borderColor: AdminColors.accent },
  choiceTextOn: { color: AdminColors.onAccent },
});
