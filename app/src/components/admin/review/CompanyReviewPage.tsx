// /admin/review/company/<id> (P5.6): one company on one screen. Its approval, parent edges (with
// sources), the brands it owns, and the legacy facts attached to it (scores, certifications,
// events) with approve or dismiss. Every decision goes through the P5.2 / P5.6 RPCs, asks for
// confirmation first and reports what changed.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { brandQueueIds, searchCompanies, type CompanyHit } from '../../../lib/admin/brandReview';
import { describeResult, neighbours } from '../../../lib/admin/brandReviewLogic';
import {
  brandEdgeViews,
  certificationViews,
  eventViews,
  hasCurrentParent,
  parentChain,
  parentEdgeViews,
  pendingLegacyScores,
  rejectCompanyEffects,
  SCORE_DISMISS_NOTE,
  scoreViews,
  type CompanyFacts,
  type FactView,
  type ParentEdgeView,
} from '../../../lib/admin/companyReviewLogic';
import { subjectHref } from '../../../lib/admin/queueLogic';
import {
  addCompanyParent,
  closeEdge,
  dismissLegacyScores,
  getCompanyFacts,
  getCompanyReview,
  isCitationUrl,
  resolveQueueRow,
  reviewEdge,
  reviewEntity,
  reviewLegacyFact,
  type AdminError,
  type CompanyReview,
  type DecisionResult,
} from '../../../lib/admin/review';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { AdminModal } from '../Modal';
import { useToast } from '../Toast';
import { EndEdgeDialog, type EndEdgeTarget } from './EndEdgeDialog';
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

type Pending = {
  title: string;
  lines: string[];
  confirm: string;
  danger?: boolean;
  noteLabel?: string;
  noteRequired?: boolean;
  /** Pre-filled note. */
  note?: string;
  run: (note: string) => Promise<DecisionResult>;
  what: string;
};

const messageOf = (e: unknown) =>
  (e as Partial<AdminError>)?.message ?? (e instanceof Error ? e.message : 'Something went wrong.');

const asList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export default function CompanyReviewPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [review, setReview] = useState<CompanyReview | null>(null);
  const [facts, setFacts] = useState<CompanyFacts | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [ending, setEnding] = useState<EndEdgeTarget | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const [r, f] = await Promise.all([getCompanyReview(id), getCompanyFacts(id)]);
      if (n !== latest.current) return;
      setReview(r);
      setFacts(f);
      setError(null);
    } catch (e) {
      if (n === latest.current) setError(messageOf(e));
    }
  }, [id]);

  useEffect(() => {
    setReview(null);
    load();
  }, [load]);

  useEffect(() => {
    let live = true;
    brandQueueIds(id, 12, 'company').then(
      (x) => live && setIds(x),
      () => live && setIds([]),
    );
    return () => {
      live = false;
    };
  }, [id]);

  const ask = (p: Pending) => {
    setNote(p.note ?? '');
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
    return <ErrorPanel testID="company-review-error" message={error} onRetry={() => load()} />;
  if (!review || !facts) return <AdminLoading testID="company-review-loading" />;

  const company = review.company;
  const companyReview = String(company.review_status ?? 'pending');
  const parents = parentEdgeViews(review);
  const brands = brandEdgeViews(review);
  const chain = parentChain(review);
  const scores = scoreViews(facts);
  const certs = certificationViews(facts);
  const events = eventViews(facts);
  const pendingScores = pendingLegacyScores(facts);
  const nb = neighbours(ids, id);
  const go = (to: string | null) => to && router.push(subjectHref('company', to) as never);
  const companyQueue = review.queue.filter((q) => q.item_table === 'companies');

  const decideCompany = (d: 'approve' | 'reject') =>
    ask({
      title: `${d === 'approve' ? 'Approve' : 'Reject'} ${company.name}`,
      lines:
        d === 'approve'
          ? ['Users will see this company, the brands it owns and its approved parents.']
          : rejectCompanyEffects(review),
      confirm: d === 'approve' ? 'Approve company' : 'Reject company',
      danger: d === 'reject',
      what: `${d === 'approve' ? 'Approved' : 'Rejected'} ${company.name}`,
      run: (n) => reviewEntity('companies', company.id, d, n || undefined),
    });

  const edgeAction = (e: ParentEdgeView, a: 'approve' | 'reject' | 'close') =>
    ask({
      title:
        a === 'approve'
          ? `Approve ${e.parentName} as parent`
          : a === 'reject'
            ? `Reject ${e.parentName} as parent`
            : `Close the ${e.parentName} link`,
      lines:
        a === 'approve'
          ? e.parentHidden
            ? [
                `${e.parentName} is ${e.parentHidden}, so the chain stops at this company until the parent is approved.`,
                'Review the parent from its link on the parent card.',
              ]
            : ['Users will see this parent in the company’s chain.']
          : a === 'reject'
            ? ['The link is kept as rejected, never deleted.']
            : ['The link was wrong: it becomes rejected (kept, never deleted).'],
      confirm: a === 'approve' ? 'Approve' : a === 'reject' ? 'Reject' : 'Close as wrong',
      danger: a !== 'approve',
      noteRequired: a === 'close',
      what: a === 'approve' ? `Approved ${e.parentName}` : `Closed ${e.parentName}`,
      run: (n) =>
        a === 'close'
          ? closeEdge('company_ownership', e.id, { note: n })
          : reviewEdge('company_ownership', e.id, a, n || undefined),
    });

  const endLink = (e: ParentEdgeView) =>
    setEnding({
      table: 'company_ownership',
      id: e.id,
      label: `${e.parentName} → ${company.name}`,
      validFrom: e.validFrom,
      lines: [
        `${e.parentName} was a parent of ${company.name} until the date you enter. The link stays approved as history; the chain stops at ${company.name} until a new parent is added.`,
      ],
    });

  const factAction = (f: FactView, a: 'approve' | 'dismiss') =>
    ask({
      title: `${a === 'approve' ? 'Approve' : 'Dismiss'}: ${f.title}`,
      lines:
        a === 'approve'
          ? ['Users will see this on the company’s page.']
          : ['Users will not see this. The row is kept as rejected, never deleted.'],
      confirm: a === 'approve' ? 'Approve' : 'Dismiss',
      danger: a === 'dismiss',
      noteRequired: true,
      noteLabel: a === 'approve' ? 'What you checked' : 'Why',
      what: a === 'approve' ? 'Approved' : 'Dismissed',
      run: (n) => reviewLegacyFact(f.table, f.id, a, n),
    });

  const dismissScores = () =>
    ask({
      title: `Dismiss ${pendingScores} legacy score${pendingScores === 1 ? '' : 's'}`,
      lines: [
        'They are dismissed as “re-scored in Phase 7”. Nothing legacy is shown as a rating; Phase 7 scores the company with cited sources.',
      ],
      confirm: 'Dismiss all',
      danger: true,
      noteRequired: true,
      note: SCORE_DISMISS_NOTE,
      what: `Dismissed ${pendingScores} legacy score(s)`,
      run: (n) => dismissLegacyScores(company.id, n),
    });

  const closeQueue = (q: { id: number; reason: string | null }) =>
    ask({
      title: 'Dismiss this queue row',
      lines: [q.reason ?? 'The row is dismissed with your note; the company is unchanged.'],
      confirm: 'Dismiss row',
      noteRequired: true,
      noteLabel: 'Why',
      what: 'Dismissed the queue row',
      run: (n) => resolveQueueRow(q.id, 'dismissed', n),
    });

  const factList = (title: string, list: FactView[], key: string) => (
    <Card title={`${title} (${list.length})`} testID={`company-review-${key}`}>
      {list.length === 0 ? <Text style={s.dim}>None.</Text> : null}
      {list.map((f) => (
        <View key={f.id} style={s.item} testID={`company-review-fact-${f.id}`}>
          <View style={s.itemHead}>
            <Text style={s.name}>{f.title}</Text>
            <StatusPill status={f.reviewStatus} />
          </View>
          {f.detail ? <Text style={s.small}>{f.detail}</Text> : null}
          <Text style={s.small}>
            {f.sourceKey} · {f.method}
            {f.note ? ` · ${f.note}` : ''}
          </Text>
          {f.canDecide ? (
            <View style={s.row}>
              <AdminButton
                label="Approve"
                disabled={!!f.approveBlocked}
                onPress={() => factAction(f, 'approve')}
                testID={`company-review-fact-approve-${f.id}`}
              />
              <AdminButton
                label="Dismiss"
                variant="danger"
                onPress={() => factAction(f, 'dismiss')}
                testID={`company-review-fact-dismiss-${f.id}`}
              />
              {f.approveBlocked ? <Text style={s.small}>{f.approveBlocked}</Text> : null}
            </View>
          ) : null}
        </View>
      ))}
    </Card>
  );

  return (
    <>
      <PageHeader
        title={company.name}
        subtitle={`${company.slug} · ${review.brand_count.toLocaleString('en-CA')} brands · ${review.product_count.toLocaleString('en-CA')} active products`}
        testID="company-review-title"
        actions={
          <View style={s.row}>
            <AdminButton
              label="Previous"
              variant="secondary"
              icon="chevron-left"
              disabled={!nb.previous}
              onPress={() => go(nb.previous)}
              testID="company-review-prev"
            />
            <AdminButton
              label="Next"
              variant="secondary"
              icon="chevron-right"
              disabled={!nb.next}
              onPress={() => go(nb.next)}
              testID="company-review-next"
            />
            <AdminButton
              label="Catalog entry"
              variant="secondary"
              icon="open-in-new"
              onPress={() => router.push(`/admin/companies/${id}` as never)}
              testID="company-review-catalog"
            />
            <AdminButton
              label="Queue"
              variant="secondary"
              icon="arrow-left"
              onPress={() => router.push('/admin/review' as never)}
              testID="company-review-back"
            />
          </View>
        }
      />
      <View style={s.cols}>
        <View style={s.main}>
          <Card title="Company">
            <KeyValuePanel
              testID="company-review-facts"
              rows={[
                { label: 'Status', value: <StatusPill status={String(company.status ?? '')} /> },
                {
                  label: 'Review',
                  value: <StatusPill status={companyReview} testID="company-review-status" />,
                },
                {
                  label: 'Names',
                  value: [company.name, company.legal_name, ...asList(company.aliases)]
                    .filter((x) => typeof x === 'string' && x)
                    .join(', '),
                },
                {
                  label: 'Kind · country',
                  value: `${String(company.kind ?? '?')} · ${String(company.country ?? '?')}`,
                },
                {
                  label: 'Identifiers',
                  value:
                    [
                      company.wikidata_qid && `Wikidata ${String(company.wikidata_qid)}`,
                      company.stock_ticker && `ticker ${String(company.stock_ticker)}`,
                      company.website && String(company.website),
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'none',
                },
                {
                  label: 'Source',
                  value: `${company.source_key} · ${String(company.method ?? '')} · ${String(company.fetched_at ?? '').slice(0, 10)}`,
                },
              ]}
            />
            {companyReview !== 'approved' ? (
              <Banner tone="warning" testID="company-review-hidden">
                Users don&apos;t see this company yet, so they see no owner for its brands.
              </Banner>
            ) : null}
            <View style={s.row}>
              <AdminButton
                label="Approve company"
                disabled={companyReview === 'approved'}
                onPress={() => decideCompany('approve')}
                testID="company-review-approve"
              />
              <AdminButton
                label="Reject company"
                variant="danger"
                disabled={companyReview === 'rejected'}
                onPress={() => decideCompany('reject')}
                testID="company-review-reject"
              />
            </View>
          </Card>

          <Card title={`Parent (${parents.length})`} testID="company-review-parents">
            {chain ? (
              <Text style={s.body} testID="company-review-chain">
                Chain to the top: {chain}
              </Text>
            ) : null}
            {parents.length === 0 ? (
              <Text style={s.dim} testID="company-review-parents-empty">
                No parent company.
              </Text>
            ) : null}
            {parents.map((e) => (
              <View key={e.id} style={s.item} testID={`company-review-edge-${e.id}`}>
                <View style={s.itemHead}>
                  <Text style={s.name}>{e.parentName}</Text>
                  <StatusPill status={e.reviewStatus} />
                  <Badge label={e.relation} />
                  {e.sharePct != null ? <Badge label={`${e.sharePct}%`} /> : null}
                  {!e.current ? (
                    <Badge label={e.validTo ? `ended ${e.validTo}` : 'ended'} tone="warning" />
                  ) : null}
                </View>
                <Text style={s.dim}>
                  {e.validFrom ? `since ${e.validFrom} · ` : ''}
                  {e.sourceKey} · {e.method}
                  {e.sourceUrl ? ` · ${e.sourceUrl}` : ''}
                </Text>
                {e.sources.map((x, i) => (
                  <Text key={i} style={s.small} selectable>
                    evidence: {x.key} {x.url ?? ''}
                  </Text>
                ))}
                {e.parentHidden && e.current && e.reviewStatus !== 'rejected' ? (
                  <Banner tone="warning" testID={`company-review-edge-hidden-${e.id}`}>
                    <Text style={s.body}>
                      {e.parentName} is {e.parentHidden}: the chain stops at this company until the
                      parent is approved.
                    </Text>
                    {e.parentId ? (
                      <Pressable
                        accessibilityRole="link"
                        onPress={() => router.push(subjectHref('company', e.parentId) as never)}
                        testID={`company-review-edge-company-${e.id}`}
                      >
                        <Text style={s.link}>Review {e.parentName}</Text>
                      </Pressable>
                    ) : null}
                  </Banner>
                ) : null}
                <View style={s.row}>
                  {e.actions.includes('approve') ? (
                    <AdminButton
                      label="Approve"
                      onPress={() => edgeAction(e, 'approve')}
                      testID={`company-review-edge-approve-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('reject') ? (
                    <AdminButton
                      label="Reject"
                      variant="danger"
                      onPress={() => edgeAction(e, 'reject')}
                      testID={`company-review-edge-reject-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('end') ? (
                    <AdminButton
                      label="Ownership ended…"
                      variant="secondary"
                      onPress={() => endLink(e)}
                      testID={`company-review-edge-end-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('close') ? (
                    <AdminButton
                      label="Close as wrong"
                      variant="danger"
                      onPress={() => edgeAction(e, 'close')}
                      testID={`company-review-edge-close-${e.id}`}
                    />
                  ) : null}
                </View>
              </View>
            ))}
            <AdminButton
              label="Add a parent…"
              variant="secondary"
              icon="plus"
              disabled={hasCurrentParent(parents)}
              onPress={() => setAddOpen(true)}
              testID="company-review-add-parent"
            />
            {hasCurrentParent(parents) ? (
              <Text style={s.small}>Close the current parent first to add another.</Text>
            ) : null}
          </Card>

          <Card title={`Legacy scores (${scores.length})`} testID="company-review-scores">
            {pendingScores > 0 ? (
              <Banner tone="info" testID="company-review-scores-note">
                Legacy ratings can&apos;t be published: they have no rubric, confidence or sources.
                Phase 7 scores the company with citations.
              </Banner>
            ) : null}
            {scores.length === 0 ? <Text style={s.dim}>None.</Text> : null}
            {scores.map((f) => (
              <View key={f.id} style={s.item} testID={`company-review-fact-${f.id}`}>
                <View style={s.itemHead}>
                  <Text style={s.name}>{f.title}</Text>
                  <StatusPill status={f.reviewStatus} />
                </View>
                {f.detail ? <Text style={s.small}>{f.detail}</Text> : null}
                <Text style={s.small}>
                  {f.sourceKey} · {f.method}
                </Text>
                {f.canDecide ? (
                  <View style={s.row}>
                    <AdminButton
                      label="Dismiss"
                      variant="danger"
                      onPress={() => factAction(f, 'dismiss')}
                      testID={`company-review-fact-dismiss-${f.id}`}
                    />
                  </View>
                ) : null}
              </View>
            ))}
            {pendingScores > 0 ? (
              <AdminButton
                label={`Dismiss all ${pendingScores} as re-scored in Phase 7`}
                variant="danger"
                onPress={dismissScores}
                testID="company-review-dismiss-scores"
              />
            ) : null}
          </Card>

          {factList('Certifications', certs, 'certifications')}
          {factList('Events', events, 'events')}

          <Card title={`Brands (${brands.length})`} testID="company-review-brands">
            {brands.length === 0 ? <Text style={s.dim}>No brands.</Text> : null}
            {brands.map((b) => (
              <Pressable
                key={b.id}
                onPress={() => router.push(subjectHref('brand', b.brandId) as never)}
                style={s.itemHead}
                testID={`company-review-brand-${b.brandId}`}
              >
                <Text style={s.name}>{b.brandName}</Text>
                <Badge label={b.relation} />
                <StatusPill status={b.reviewStatus} />
                {!b.current ? <Badge label="ended" tone="warning" /> : null}
                <Text style={s.small}>{b.products.toLocaleString('en-CA')} products</Text>
              </Pressable>
            ))}
          </Card>
        </View>

        <View style={s.side}>
          <Card title={`Open queue rows (${review.queue.length})`} testID="company-review-queue">
            {review.queue.length === 0 ? <Text style={s.dim}>Nothing open.</Text> : null}
            {review.queue.map((q) => (
              <View key={q.id}>
                <Badge label={q.item_type} />
                <Text style={s.small}>{q.reason ?? ''}</Text>
              </View>
            ))}
            {companyQueue.map((q) => (
              <AdminButton
                key={q.id}
                label="Dismiss company row…"
                variant="secondary"
                onPress={() => closeQueue(q)}
                testID={`company-review-queue-dismiss-${q.id}`}
              />
            ))}
          </Card>
          <Card title="Ownership" testID="company-review-ownership">
            <Text style={s.body}>
              {review.child_edges.filter((c) => c.review_status === 'approved').length} approved
              subsidiaries, {review.candidates.length} brand candidate(s).
            </Text>
          </Card>
        </View>
      </View>

      <AdminModal
        visible={!!pending}
        title={pending?.title ?? ''}
        onClose={() => !busy && setPending(null)}
        testID="company-review-confirm"
        footer={
          <>
            <AdminButton
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={() => setPending(null)}
              testID="company-review-confirm-cancel"
            />
            <AdminButton
              label={pending?.confirm ?? 'Confirm'}
              variant={pending?.danger ? 'danger' : 'primary'}
              disabled={busy}
              onPress={confirm}
              testID="company-review-confirm-ok"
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
          placeholder={
            (pending?.noteLabel ?? 'Note') + (pending?.noteRequired ? ' (required)' : ' (optional)')
          }
          placeholderTextColor={AdminColors.textFaint}
          style={s.input}
          testID="company-review-confirm-note"
        />
        {modalError ? (
          <Banner tone="danger" testID="company-review-confirm-error">
            {modalError}
          </Banner>
        ) : null}
      </AdminModal>

      <EndEdgeDialog
        target={ending}
        onClose={() => setEnding(null)}
        onDone={async (r) => {
          const label = ending?.label ?? 'link';
          setEnding(null);
          toast.show(describeResult(r, `Ended ${label}`), r.changed ? 'accent' : 'neutral');
          await load();
        }}
        testID="company-review-end"
      />

      <AddParentModal
        visible={addOpen}
        companyId={company.id}
        companyName={company.name}
        onClose={() => setAddOpen(false)}
        onDone={async (r, parent) => {
          setAddOpen(false);
          toast.show(
            describeResult(r, `Added ${parent} as parent`),
            r.changed ? 'accent' : 'neutral',
          );
          await load();
        }}
      />
    </>
  );
}

function AddParentModal({
  visible,
  companyId,
  companyName,
  onClose,
  onDone,
}: {
  visible: boolean;
  companyId: string;
  companyName: string;
  onClose: () => void;
  onDone: (r: DecisionResult, parent: string) => void | Promise<void>;
}) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<CompanyHit[]>([]);
  const [chosen, setChosen] = useState<CompanyHit | null>(null);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) {
      setText('');
      setHits([]);
      setChosen(null);
      setUrl('');
      setNote('');
      setErr(null);
    }
  }, [visible]);

  useEffect(() => {
    if (chosen) return;
    let live = true;
    const t = setTimeout(() => {
      searchCompanies(text).then(
        (h) => live && setHits(h.filter((x) => x.id !== companyId)),
        (e) => live && setErr(messageOf(e)),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, chosen, companyId]);

  const submit = async () => {
    if (!chosen) return setErr('Pick a company.');
    if (!isCitationUrl(url.trim())) return setErr('A citation URL (http or https) is required.');
    setBusy(true);
    try {
      const r = await addCompanyParent({
        childId: companyId,
        parentId: chosen.id,
        sourceUrl: url.trim(),
        note: note.trim() || undefined,
      });
      await onDone(r, chosen.name);
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible={visible}
      title={`Add a parent of ${companyName}`}
      onClose={() => !busy && onClose()}
      testID="company-review-add"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="company-review-add-cancel"
          />
          <AdminButton
            label="Add parent"
            disabled={busy}
            onPress={submit}
            testID="company-review-add-submit"
          />
        </>
      }
    >
      <Text style={s.body}>
        The parent is saved as an approved subsidiary link from the manual source, with your
        citation.
      </Text>
      {chosen ? (
        <View style={s.itemHead}>
          <Text style={s.name} testID="company-review-add-chosen">
            {chosen.name}
          </Text>
          <AdminButton
            label="Change"
            variant="secondary"
            onPress={() => setChosen(null)}
            testID="company-review-add-change"
          />
        </View>
      ) : (
        <>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search companies by name or slug"
            placeholderTextColor={AdminColors.textFaint}
            style={s.input}
            testID="company-review-add-search"
          />
          {hits.map((h) => (
            <Pressable
              key={h.id}
              onPress={() => setChosen(h)}
              style={s.hit}
              testID={`company-review-add-hit-${h.slug}`}
            >
              <Text style={s.body}>
                {h.name}{' '}
                <Text style={s.small}>
                  ({h.slug}
                  {h.country ? `, ${h.country}` : ''}, {h.reviewStatus})
                </Text>
              </Text>
            </Pressable>
          ))}
        </>
      )}
      <TextInput
        value={url}
        onChangeText={setUrl}
        placeholder="Citation URL (https://…)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        autoCapitalize="none"
        testID="company-review-add-url"
      />
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID="company-review-add-note"
      />
      {err ? (
        <Banner tone="danger" testID="company-review-add-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  cols: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  main: { flex: 2, gap: 16 },
  side: { flex: 1, gap: 16, minWidth: 280 },
  item: {
    gap: 4,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
    paddingTop: 10,
  },
  itemHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  name: { ...AdminType.body, fontWeight: '600', color: AdminColors.text },
  body: { ...AdminType.body, color: AdminColors.text },
  link: { ...AdminType.body, color: AdminColors.accent, fontWeight: '600' },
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
  hit: {
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.sm,
    padding: 8,
  },
});
