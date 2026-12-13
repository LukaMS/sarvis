// /admin/review/brand/<id> (P5.4): one brand on one screen. Who owns it (current and pending edges
// with their sources), the candidates, what users see for it, and the decisions, all through the
// P5.2 RPCs. Every action asks for confirmation first and reports what changed.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  brandQueueRow,
  isCurrentOwner,
  candidateViews,
  describeResult,
  edgeViews,
  neighbours,
  type CandidateView,
  type EdgeView,
} from '../../../lib/admin/brandReviewLogic';
import {
  brandQueueIds,
  sampleProducts,
  searchCompanies,
  userView,
  type CompanyHit,
  type SampleProduct,
  type UserView,
} from '../../../lib/admin/brandReview';
import {
  acceptBrandCandidate,
  addBrandOwner,
  closeEdge,
  getBrandReview,
  isCitationUrl,
  rejectCandidate,
  resolveQueueRow,
  reviewEdge,
  reviewEntity,
  type AdminError,
  type BrandReview,
  type DecisionResult,
} from '../../../lib/admin/review';
import { subjectHref } from '../../../lib/admin/queueLogic';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { MergeBrandDialog } from '../catalog/MergeBrandDialog';
import { EntriesPanel } from '../entry/EntriesPanel';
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
  run: (note: string) => Promise<DecisionResult>;
  what: string;
};

const messageOf = (e: unknown) =>
  (e as Partial<AdminError>)?.message ?? (e instanceof Error ? e.message : 'Something went wrong.');

export default function BrandReviewPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [review, setReview] = useState<BrandReview | null>(null);
  const [samples, setSamples] = useState<SampleProduct[]>([]);
  const [view, setView] = useState<UserView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [ending, setEnding] = useState<EndEdgeTarget | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const [r, sp] = await Promise.all([getBrandReview(id), sampleProducts(id)]);
      const v = sp[0] ? await userView(sp[0].id) : null;
      if (n !== latest.current) return;
      setReview(r);
      setSamples(sp);
      setView(v);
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
    brandQueueIds(id).then(
      (x) => live && setIds(x),
      () => live && setIds([]),
    );
    return () => {
      live = false;
    };
  }, [id]);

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
    return <ErrorPanel testID="brand-review-error" message={error} onRetry={() => load()} />;
  if (!review) return <AdminLoading testID="brand-review-loading" />;

  const brand = review.brand;
  const brandReview = String(brand.review_status ?? 'pending');
  const edges = edgeViews(review);
  const candidates = candidateViews(review);
  const queueRow = brandQueueRow(review);
  const hasCurrentOwner = edges.some(isCurrentOwner);
  const nb = neighbours(ids, id);
  const go = (to: string | null) => to && router.push(subjectHref('brand', to) as never);

  const acceptCandidate = (c: CandidateView) =>
    ask({
      title: `Accept ${c.companyName} as the owner`,
      lines: [
        `${brand.name} gets ${c.companyName} as its owner (score ${c.score.toFixed(2)}).`,
        'The other candidates for this brand are superseded and its queue row is resolved.',
        c.companyReview !== 'approved'
          ? `${c.companyName} is ${c.companyReview || 'not approved'}, so users won't see the owner until the company is approved.`
          : 'Users will see this owner right away.',
      ],
      confirm: 'Accept owner',
      what: `Accepted ${c.companyName}`,
      run: (n) => acceptBrandCandidate(c.id, n || undefined),
    });

  const rejectCand = (c: CandidateView) =>
    ask({
      title: `Reject ${c.companyName}`,
      lines: ['This candidate will not be offered again.'],
      confirm: 'Reject candidate',
      danger: true,
      what: `Rejected ${c.companyName}`,
      run: (n) => rejectCandidate(c.id, n || undefined),
    });

  const edgeAction = (e: EdgeView, a: 'approve' | 'reject' | 'close') =>
    ask({
      title:
        a === 'approve'
          ? `Approve ${e.companyName} as owner`
          : a === 'reject'
            ? `Reject ${e.companyName} as owner`
            : `Close the ${e.companyName} ownership`,
      lines:
        a === 'approve'
          ? e.companyHidden
            ? [
                `${e.companyName} is ${e.companyHidden}, so the owner stays hidden until the company is approved.`,
                'Review the company from its link on the owner card.',
              ]
            : ['Users will see this owner and its chain.']
          : a === 'reject'
            ? ['The edge is kept as rejected, never deleted.']
            : [
                'The edge was wrong: it becomes rejected (kept, never deleted) and the brand has no current owner.',
                'If the brand was sold, use “Ownership ended” instead: a rejected owner is never proposed for this brand again.',
              ],
      confirm: a === 'approve' ? 'Approve' : a === 'reject' ? 'Reject' : 'Close as wrong',
      danger: a !== 'approve',
      noteRequired: a === 'close',
      what: a === 'approve' ? `Approved ${e.companyName}` : `Closed ${e.companyName}`,
      run: (n) =>
        a === 'close'
          ? closeEdge('brand_ownership', e.id, { note: n })
          : reviewEdge('brand_ownership', e.id, a, n || undefined),
    });

  const endOwnership = (e: EdgeView) =>
    setEnding({
      table: 'brand_ownership',
      id: e.id,
      label: `${e.companyName} → ${brand.name}`,
      validFrom: e.validFrom,
      lines: [
        `${e.companyName} owned ${brand.name} until the date you enter. The link stays approved as history, so ${e.companyName} can still be proposed as an owner later.`,
        isCurrentOwner(e)
          ? 'The brand has no current owner afterwards and goes back to the queue to find its new owner.'
          : 'This isn’t the brand’s owner link, so the brand’s owner doesn’t change.',
      ],
    });

  const decideBrand = (d: 'approve' | 'reject') =>
    ask({
      title: `${d === 'approve' ? 'Approve' : 'Reject'} ${brand.name}`,
      lines:
        d === 'approve'
          ? ['Users will see this brand on its products.']
          : ['Users will not see this brand. Its products stay, with no brand.'],
      confirm: d === 'approve' ? 'Approve brand' : 'Reject brand',
      danger: d === 'reject',
      what: `${d === 'approve' ? 'Approved' : 'Rejected'} ${brand.name}`,
      run: (n) => reviewEntity('brands', brand.id, d, n || undefined),
    });

  const noOwner = () =>
    queueRow &&
    ask({
      title: 'No owner findable',
      lines: ['The queue row is dismissed with your note. The brand stays with no owner.'],
      confirm: 'Dismiss row',
      noteLabel: 'Where you looked',
      noteRequired: true,
      what: 'Marked no owner findable',
      run: (n) => resolveQueueRow(queueRow.id, 'dismissed', n),
    });

  return (
    <>
      <PageHeader
        title={brand.name}
        subtitle={`${brand.slug} · ${review.product_count.toLocaleString('en-CA')} active products`}
        testID="brand-review-title"
        actions={
          <View style={s.row}>
            <AdminButton
              label="Previous"
              variant="secondary"
              icon="chevron-left"
              disabled={!nb.previous}
              onPress={() => go(nb.previous)}
              testID="brand-review-prev"
            />
            <AdminButton
              label="Next"
              variant="secondary"
              icon="chevron-right"
              disabled={!nb.next}
              onPress={() => go(nb.next)}
              testID="brand-review-next"
            />
            <AdminButton
              label="Catalog entry"
              variant="secondary"
              icon="open-in-new"
              onPress={() => router.push(`/admin/brands/${id}` as never)}
              testID="brand-review-catalog"
            />
            {brand.status !== 'merged' && brand.status !== 'rejected' ? (
              <AdminButton
                label="Merge into…"
                variant="secondary"
                icon="call-merge"
                onPress={() => setMergeOpen(true)}
                testID="brand-review-merge"
              />
            ) : null}
            <AdminButton
              label="Queue"
              variant="secondary"
              icon="arrow-left"
              onPress={() => router.push('/admin/review' as never)}
              testID="brand-review-back"
            />
          </View>
        }
      />
      {mergeOpen ? (
        <MergeBrandDialog
          brand={{ id: brand.id, name: brand.name, slug: brand.slug }}
          onClose={() => setMergeOpen(false)}
          onMerged={(plan) => {
            setMergeOpen(false);
            toast.show(`${plan.from.name} merged into ${plan.into.name}.`, 'accent');
            router.push(subjectHref('brand', plan.into.id) as never);
          }}
          testID="brand-review-merge-dialog"
        />
      ) : null}
      <View style={s.cols}>
        <View style={s.main}>
          <Card title="Brand">
            <KeyValuePanel
              testID="brand-review-facts"
              rows={[
                { label: 'Status', value: <StatusPill status={String(brand.status ?? '')} /> },
                {
                  label: 'Review',
                  value: <StatusPill status={brandReview} testID="brand-review-status" />,
                },
                { label: 'Names', value: [brand.name, ...asList(brand.aliases)].join(', ') },
                {
                  label: 'Private label',
                  value: brand.is_private_label ? 'Yes' : 'No',
                },
                {
                  label: 'Source',
                  value: `${brand.source_key} · ${String(brand.method ?? '')} · ${String(brand.fetched_at ?? '').slice(0, 10)}`,
                },
              ]}
            />
            {brandReview !== 'approved' ? (
              <Banner tone="warning" testID="brand-review-hidden">
                Users don&apos;t see this brand yet, so they see no owner for its products.
              </Banner>
            ) : null}
            <View style={s.row}>
              <AdminButton
                label="Approve brand"
                disabled={brandReview === 'approved'}
                onPress={() => decideBrand('approve')}
                testID="brand-review-approve"
              />
              <AdminButton
                label="Reject brand"
                variant="danger"
                disabled={brandReview === 'rejected'}
                onPress={() => decideBrand('reject')}
                testID="brand-review-reject"
              />
              {queueRow ? (
                <AdminButton
                  label="No owner findable"
                  variant="secondary"
                  onPress={noOwner}
                  testID="brand-review-no-owner"
                />
              ) : null}
            </View>
          </Card>

          <Card title={`Owner (${edges.length})`} testID="brand-review-owners">
            {edges.length === 0 ? (
              <Text style={s.dim} testID="brand-review-owners-empty">
                No owner yet.
              </Text>
            ) : null}
            {edges.map((e) => (
              <View key={e.id} style={s.item} testID={`brand-review-edge-${e.id}`}>
                <View style={s.itemHead}>
                  <Text style={s.name}>{e.companyName}</Text>
                  <StatusPill status={e.reviewStatus} />
                  <Badge label={e.relation} />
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
                {e.companyHidden && e.current && e.reviewStatus !== 'rejected' ? (
                  <Banner tone="warning" testID={`brand-review-edge-hidden-${e.id}`}>
                    <Text style={s.body}>
                      {e.companyName} is {e.companyHidden}: the owner stays hidden until the company
                      is approved.
                    </Text>
                    {e.companyId ? (
                      <Pressable
                        accessibilityRole="link"
                        onPress={() => router.push(subjectHref('company', e.companyId) as never)}
                        testID={`brand-review-edge-company-${e.id}`}
                      >
                        <Text style={s.link}>Review {e.companyName}</Text>
                      </Pressable>
                    ) : null}
                  </Banner>
                ) : null}
                <View style={s.row}>
                  {e.actions.includes('approve') ? (
                    <AdminButton
                      label="Approve"
                      onPress={() => edgeAction(e, 'approve')}
                      testID={`brand-review-edge-approve-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('reject') ? (
                    <AdminButton
                      label="Reject"
                      variant="danger"
                      onPress={() => edgeAction(e, 'reject')}
                      testID={`brand-review-edge-reject-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('end') ? (
                    <AdminButton
                      label="Ownership ended…"
                      variant="secondary"
                      onPress={() => endOwnership(e)}
                      testID={`brand-review-edge-end-${e.id}`}
                    />
                  ) : null}
                  {e.actions.includes('close') ? (
                    <AdminButton
                      label="Close as wrong"
                      variant="danger"
                      onPress={() => edgeAction(e, 'close')}
                      testID={`brand-review-edge-close-${e.id}`}
                    />
                  ) : null}
                </View>
              </View>
            ))}
            <AdminButton
              label="Add an owner…"
              variant="secondary"
              icon="plus"
              disabled={hasCurrentOwner}
              onPress={() => setAddOpen(true)}
              testID="brand-review-add-owner"
            />
            {hasCurrentOwner ? (
              <Text style={s.small}>End or close the current owner first to add another.</Text>
            ) : null}
          </Card>

          <Card title={`Candidates (${candidates.length})`} testID="brand-review-candidates">
            {candidates.length === 0 ? <Text style={s.dim}>No candidates.</Text> : null}
            {candidates.map((c) => (
              <View key={c.id} style={s.item} testID={`brand-review-candidate-${c.id}`}>
                <View style={s.itemHead}>
                  <Text style={s.name}>{c.companyName}</Text>
                  <Badge label={`score ${c.score.toFixed(2)}`} tone="info" />
                  <StatusPill status={c.status} />
                </View>
                <Text style={s.dim}>
                  {c.method}
                  {c.tiers ? ` · ${c.tiers}` : ''}
                </Text>
                {c.reason ? <Text style={s.small}>{c.reason}</Text> : null}
                {c.decidable ? (
                  <View style={s.row}>
                    <AdminButton
                      label="Accept"
                      onPress={() => acceptCandidate(c)}
                      testID={`brand-review-candidate-accept-${c.id}`}
                    />
                    <AdminButton
                      label="Reject"
                      variant="danger"
                      onPress={() => rejectCand(c)}
                      testID={`brand-review-candidate-reject-${c.id}`}
                    />
                  </View>
                ) : null}
              </View>
            ))}
          </Card>

          <EntriesPanel
            subject={{ table: 'brands', id: brand.id }}
            tables={['certifications']}
            onChanged={() => load()}
            testID="brand-review-certs"
          />
        </View>

        <View style={s.side}>
          <Card title="What users see" testID="brand-review-userview">
            {!view ? (
              <Text style={s.dim}>No active products to show.</Text>
            ) : !view.brandVisible ? (
              <Text style={s.dim} testID="brand-review-userview-hidden">
                The brand is hidden: the product page shows no brand and no owner.
              </Text>
            ) : (
              <>
                <Text style={s.body}>Brand: {view.brandName}</Text>
                <Text style={s.body} testID="brand-review-userview-chain">
                  {view.chain.length
                    ? `Owner chain: ${view.chain.map((c) => c.name).join(' → ')}`
                    : 'No owner shown.'}
                </Text>
              </>
            )}
          </Card>
          <Card title="Products" testID="brand-review-products">
            {samples.length === 0 ? <Text style={s.dim}>No active products.</Text> : null}
            {samples.map((p) => (
              <View key={p.id} style={s.product}>
                {p.imageUrl ? (
                  <Image source={{ uri: p.imageUrl }} style={s.img} accessibilityLabel={p.name} />
                ) : (
                  <View style={s.img} />
                )}
                <View style={s.flex1}>
                  <Text style={s.body} numberOfLines={2}>
                    {p.name}
                  </Text>
                  {p.gtin ? <Text style={s.small}>{p.gtin}</Text> : null}
                </View>
              </View>
            ))}
          </Card>
          <Card title={`Open queue rows (${review.queue.length})`} testID="brand-review-queue">
            {review.queue.length === 0 ? <Text style={s.dim}>Nothing open.</Text> : null}
            {review.queue.map((q) => (
              <View key={q.id}>
                <Badge label={q.item_type} />
                <Text style={s.small}>{q.reason ?? ''}</Text>
              </View>
            ))}
          </Card>
        </View>
      </View>

      <AdminModal
        visible={!!pending}
        title={pending?.title ?? ''}
        onClose={() => !busy && setPending(null)}
        testID="brand-review-confirm"
        footer={
          <>
            <AdminButton
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={() => setPending(null)}
              testID="brand-review-confirm-cancel"
            />
            <AdminButton
              label={pending?.confirm ?? 'Confirm'}
              variant={pending?.danger ? 'danger' : 'primary'}
              disabled={busy}
              onPress={confirm}
              testID="brand-review-confirm-ok"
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
          testID="brand-review-confirm-note"
        />
        {modalError ? (
          <Banner tone="danger" testID="brand-review-confirm-error">
            {modalError}
          </Banner>
        ) : null}
      </AdminModal>

      <EndEdgeDialog
        target={ending}
        onClose={() => setEnding(null)}
        onDone={async (r) => {
          const label = ending?.label ?? 'ownership';
          setEnding(null);
          toast.show(describeResult(r, `Ended ${label}`), r.changed ? 'accent' : 'neutral');
          await load();
        }}
        testID="brand-review-end"
      />

      <AddOwnerModal
        visible={addOpen}
        brandId={brand.id}
        brandName={brand.name}
        onClose={() => setAddOpen(false)}
        onDone={async (r, company) => {
          setAddOpen(false);
          toast.show(
            describeResult(r, `Added ${company} as owner`),
            r.changed ? 'accent' : 'neutral',
          );
          await load();
        }}
      />
    </>
  );
}

function asList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
}

function AddOwnerModal({
  visible,
  brandId,
  brandName,
  onClose,
  onDone,
}: {
  visible: boolean;
  brandId: string;
  brandName: string;
  onClose: () => void;
  onDone: (r: DecisionResult, company: string) => void | Promise<void>;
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
        (h) => live && setHits(h),
        (e) => live && setErr(messageOf(e)),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, chosen]);

  const submit = async () => {
    if (!chosen) return setErr('Pick a company.');
    if (!isCitationUrl(url.trim())) return setErr('A citation URL (http or https) is required.');
    setBusy(true);
    try {
      const r = await addBrandOwner({
        brandId,
        companyId: chosen.id,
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
      title={`Add an owner of ${brandName}`}
      onClose={() => !busy && onClose()}
      testID="brand-review-add"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="brand-review-add-cancel"
          />
          <AdminButton
            label="Add owner"
            disabled={busy}
            onPress={submit}
            testID="brand-review-add-submit"
          />
        </>
      }
    >
      <Text style={s.body}>
        The owner is saved as an approved link from the manual source, with your citation.
      </Text>
      {chosen ? (
        <View style={s.itemHead}>
          <Text style={s.name} testID="brand-review-add-chosen">
            {chosen.name}
          </Text>
          <AdminButton
            label="Change"
            variant="secondary"
            onPress={() => setChosen(null)}
            testID="brand-review-add-change"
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
            testID="brand-review-add-search"
          />
          {hits.map((h) => (
            <Pressable
              key={h.id}
              onPress={() => setChosen(h)}
              style={s.hit}
              testID={`brand-review-add-hit-${h.slug}`}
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
        testID="brand-review-add-url"
      />
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID="brand-review-add-note"
      />
      {err ? (
        <Banner tone="danger" testID="brand-review-add-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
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
  dim: { ...AdminType.body, color: AdminColors.textDim },
  small: { ...AdminType.small, color: AdminColors.textDim },
  link: { ...AdminType.body, color: AdminColors.accent, fontWeight: '600' },
  product: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  img: { width: 36, height: 36, borderRadius: 6, backgroundColor: AdminColors.surface2 },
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
