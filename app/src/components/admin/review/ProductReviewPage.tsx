// /admin/review/product/<id> (P5.7): one product on one screen. Its facts and sources, the other
// products with the same GTIN, near-duplicates from the matcher, and the legacy features and
// transparency steps attached to it, each with approve or dismiss, and its certifications (cite and
// approve, or retract to dismiss; P5B.18). Approve or reject the product.
// Every decision goes through the P5.2 / P5.6 / P5.7 RPCs, asks for confirmation first and
// reports what changed.
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';

import { offImageUrl } from '../../../lib/catalog/search';
import { brandQueueIds } from '../../../lib/admin/brandReview';
import { describeResult, neighbours } from '../../../lib/admin/brandReviewLogic';
import {
  featureViews,
  hiddenReason,
  matcherLine,
  stepViews,
  type ProductFactView,
} from '../../../lib/admin/productReviewLogic';
import {
  nearDuplicates,
  productUserView,
  type NearDuplicate,
} from '../../../lib/admin/productReview';
import { subjectHref } from '../../../lib/admin/queueLogic';
import {
  getProductReview,
  resolveQueueRow,
  reviewEntity,
  reviewLegacyFact,
  type AdminError,
  type DecisionResult,
  type ProductReview,
} from '../../../lib/admin/review';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { EntriesPanel } from '../entry/EntriesPanel';
import { AdminModal } from '../Modal';
import { useToast } from '../Toast';
import {
  AdminButton,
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

export default function ProductReviewPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const [review, setReview] = useState<ProductReview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const [similar, setSimilar] = useState<NearDuplicate[] | null>(null);
  const [userSees, setUserSees] = useState<{ name: string; brandName: string | null } | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const n = ++latest.current;
    try {
      const r = await getProductReview(id);
      if (n !== latest.current) return;
      setReview(r);
      setError(null);
      productUserView(id).then(
        (v) => n === latest.current && setUserSees(v),
        () => n === latest.current && setUserSees(null),
      );
    } catch (e) {
      if (n === latest.current) setError(messageOf(e));
    }
  }, [id]);

  useEffect(() => {
    setReview(null);
    setSimilar(null);
    setUserSees(null);
    load();
  }, [load]);

  const line = review ? matcherLine(review.product) : '';
  useEffect(() => {
    if (!line) return;
    let live = true;
    nearDuplicates(id, line).then(
      (x) => live && setSimilar(x),
      () => live && setSimilar([]),
    );
    return () => {
      live = false;
    };
  }, [id, line]);

  useEffect(() => {
    let live = true;
    brandQueueIds(id, 12, 'product').then(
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
    return <ErrorPanel testID="product-review-error" message={error} onRetry={() => load()} />;
  if (!review) return <AdminLoading testID="product-review-loading" />;

  const p = review.product;
  const productReview = String(p.review_status ?? 'pending');
  const features = featureViews(review);
  const steps = stepViews(review);
  const hidden = hiddenReason(p);
  const brand = (p.brand ?? null) as Record<string, unknown> | null;
  const category = (p.category ?? null) as Record<string, unknown> | null;
  const imageUrl = offImageUrl(typeof p.image_key === 'string' ? p.image_key : null);
  const nb = neighbours(ids, id);
  const go = (target: string | null) =>
    target && router.push(subjectHref('product', target) as never);
  const rowQueue = review.queue.filter((q) => q.item_table === 'products');

  const decideProduct = (d: 'approve' | 'reject') =>
    ask({
      title: `${d === 'approve' ? 'Approve' : 'Reject'} ${String(p.name)}`,
      lines:
        d === 'approve'
          ? ['Users will find this product in search and scans, with its brand and owner chain.']
          : ['Users will not see this product.'],
      confirm: d === 'approve' ? 'Approve product' : 'Reject product',
      danger: d === 'reject',
      what: `${d === 'approve' ? 'Approved' : 'Rejected'} ${String(p.name)}`,
      run: (n) => reviewEntity('products', String(p.id), d, n || undefined),
    });

  const factAction = (f: ProductFactView, a: 'approve' | 'dismiss') =>
    ask({
      title: `${a === 'approve' ? 'Approve' : 'Dismiss'}: ${f.title}`,
      lines:
        a === 'approve'
          ? ['Users will see this on the product’s page.']
          : ['Users will not see this. The row is kept as rejected, never deleted.'],
      confirm: a === 'approve' ? 'Approve' : 'Dismiss',
      danger: a === 'dismiss',
      noteRequired: true,
      noteLabel: a === 'approve' ? 'What you checked' : 'Why',
      what: a === 'approve' ? 'Approved' : 'Dismissed',
      run: (n) => reviewLegacyFact(f.table, f.id, a, n),
    });

  const closeQueue = (q: { id: number; reason: string | null }) =>
    ask({
      title: 'Dismiss this queue row',
      lines: [q.reason ?? 'The row is dismissed with your note; the product is unchanged.'],
      confirm: 'Dismiss row',
      noteRequired: true,
      noteLabel: 'Why',
      what: 'Dismissed the queue row',
      run: (n) => resolveQueueRow(q.id, 'dismissed', n),
    });

  const factList = (title: string, list: ProductFactView[], key: string) => (
    <Card title={`${title} (${list.length})`} testID={`product-review-${key}`}>
      {list.length === 0 ? <Text style={s.dim}>None.</Text> : null}
      {list.map((f) => (
        <View key={f.id} style={s.item} testID={`product-review-fact-${f.id}`}>
          <View style={s.itemHead}>
            <Text style={s.name}>{f.title}</Text>
            <StatusPill status={f.reviewStatus} />
          </View>
          {f.detail ? <Text style={s.small}>{f.detail}</Text> : null}
          <Text style={s.small}>
            {f.sourceKey} · {f.method}
            {f.note ? ` · ${f.note}` : ''}
            {f.sourceUrl ? ` · ${f.sourceUrl}` : ''}
          </Text>
          {f.canDecide ? (
            <View style={s.row}>
              <AdminButton
                label="Approve"
                onPress={() => factAction(f, 'approve')}
                testID={`product-review-fact-approve-${f.id}`}
              />
              <AdminButton
                label="Dismiss"
                variant="danger"
                onPress={() => factAction(f, 'dismiss')}
                testID={`product-review-fact-dismiss-${f.id}`}
              />
            </View>
          ) : null}
        </View>
      ))}
    </Card>
  );

  return (
    <>
      <PageHeader
        title={String(p.name)}
        subtitle={`${p.gtin ? `GTIN ${String(p.gtin)}` : 'no GTIN'} · ${p.source_key}`}
        testID="product-review-title"
        actions={
          <View style={s.row}>
            <AdminButton
              label="Previous"
              variant="secondary"
              icon="chevron-left"
              disabled={!nb.previous}
              onPress={() => go(nb.previous)}
              testID="product-review-prev"
            />
            <AdminButton
              label="Next"
              variant="secondary"
              icon="chevron-right"
              disabled={!nb.next}
              onPress={() => go(nb.next)}
              testID="product-review-next"
            />
            <AdminButton
              label="Catalog entry"
              variant="secondary"
              icon="open-in-new"
              onPress={() => router.push(`/admin/products/${id}` as never)}
              testID="product-review-catalog"
            />
            <AdminButton
              label="Queue"
              variant="secondary"
              icon="arrow-left"
              onPress={() => router.push('/admin/review' as never)}
              testID="product-review-back"
            />
          </View>
        }
      />
      <View style={s.cols}>
        <View style={s.main}>
          <Card title="Product">
            <View style={s.row}>
              {imageUrl ? (
                <Image source={{ uri: imageUrl }} style={s.image} testID="product-review-image" />
              ) : null}
              <View style={s.grow}>
                <KeyValuePanel
                  testID="product-review-facts"
                  rows={[
                    { label: 'Status', value: <StatusPill status={String(p.status ?? '')} /> },
                    {
                      label: 'Review',
                      value: <StatusPill status={productReview} testID="product-review-status" />,
                    },
                    {
                      label: 'Brand',
                      value: brand
                        ? `${String(brand.name)} (${String(brand.review_status)})`
                        : p.brand_text
                          ? `${String(p.brand_text)} (not linked to a brand)`
                          : 'none',
                    },
                    {
                      label: 'Category',
                      value: category ? String(category.name) : 'none',
                    },
                    {
                      label: 'Size',
                      value: [p.quantity_text, `parse ${String(p.unit_parse_status ?? '?')}`]
                        .filter(Boolean)
                        .join(' · '),
                    },
                    {
                      label: 'Source',
                      value: `${p.source_key} · ${String(p.method ?? '')} · ${String(p.fetched_at ?? '').slice(0, 10)}`,
                    },
                    { label: 'Source URL', value: String(p.source_url ?? 'none') },
                  ]}
                />
              </View>
            </View>
            {hidden ? (
              <Banner tone="warning" testID="product-review-hidden">
                {`Users don't see this product. ${hidden}`}
              </Banner>
            ) : null}
            <View style={s.row}>
              <AdminButton
                label="Approve product"
                disabled={productReview === 'approved'}
                onPress={() => decideProduct('approve')}
                testID="product-review-approve"
              />
              <AdminButton
                label="Reject product"
                variant="danger"
                disabled={productReview === 'rejected'}
                onPress={() => decideProduct('reject')}
                testID="product-review-reject"
              />
            </View>
          </Card>

          {factList('Legacy features', features, 'features')}
          {factList('Transparency steps', steps, 'steps')}
          <EntriesPanel
            subject={{ table: 'products', id: String(p.id) }}
            tables={['certifications']}
            onChanged={() => load()}
            testID="product-review-certs"
          />
        </View>

        <View style={s.side}>
          <Card title="Similar products (matcher)" testID="product-review-similar">
            <Text style={s.small}>{`Line: ${line}`}</Text>
            {similar === null ? <Text style={s.dim}>Looking…</Text> : null}
            {similar && similar.length === 0 ? (
              <Text style={s.dim}>No similar approved product.</Text>
            ) : null}
            {similar?.map((m) => (
              <View key={m.id} style={s.item} testID={`product-review-similar-${m.id}`}>
                <Text style={s.name}>{m.name}</Text>
                <Text style={s.small}>
                  {[m.brandName, m.quantityText, m.gtin].filter(Boolean).join(' · ')}
                </Text>
                <Text
                  style={s.small}
                >{`score ${m.score.toFixed(2)} · ${m.tier} · ${m.reason}`}</Text>
                <AdminButton
                  label="Open"
                  variant="secondary"
                  onPress={() => router.push(subjectHref('product', m.id) as never)}
                  testID={`product-review-similar-open-${m.id}`}
                />
              </View>
            ))}
          </Card>

          <Card title="What users see" testID="product-review-user-view">
            {userSees ? (
              <Text style={s.body}>
                {userSees.name}
                {userSees.brandName ? ` · ${userSees.brandName}` : ' · no brand shown'}
              </Text>
            ) : (
              <Text style={s.dim} testID="product-review-user-hidden">
                Nothing: the product is hidden.
              </Text>
            )}
            <Text style={s.small}>
              Features and steps appear only when approved; the product page doesn&apos;t show them
              yet.
            </Text>
          </Card>

          <Card title={`Open queue rows (${review.queue.length})`} testID="product-review-queue">
            {review.queue.length === 0 ? <Text style={s.dim}>None.</Text> : null}
            {review.queue.map((q) => (
              <View key={q.id} style={s.item}>
                <Text style={s.small}>
                  #{q.id} · {q.item_type} · {String(q.item_table)}
                </Text>
                {q.reason ? <Text style={s.small}>{q.reason}</Text> : null}
                {rowQueue.some((r) => r.id === q.id) ? (
                  <AdminButton
                    label="Dismiss row"
                    variant="secondary"
                    onPress={() => closeQueue(q)}
                    testID={`product-review-queue-dismiss-${q.id}`}
                  />
                ) : null}
              </View>
            ))}
          </Card>
        </View>
      </View>

      <AdminModal
        visible={!!pending}
        title={pending?.title ?? ''}
        onClose={() => !busy && setPending(null)}
        testID="product-review-confirm"
        footer={
          <>
            <AdminButton
              label="Cancel"
              variant="secondary"
              disabled={busy}
              onPress={() => setPending(null)}
              testID="product-review-confirm-cancel"
            />
            <AdminButton
              label={pending?.confirm ?? 'Confirm'}
              variant={pending?.danger ? 'danger' : 'primary'}
              disabled={busy}
              onPress={confirm}
              testID="product-review-confirm-ok"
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
          placeholder={`${pending?.noteLabel ?? 'Note'}${pending?.noteRequired ? ' (required)' : ' (optional)'}`}
          placeholderTextColor={AdminColors.textFaint}
          style={s.input}
          testID="product-review-confirm-note"
        />
        {modalError ? (
          <Banner tone="danger" testID="product-review-confirm-error">
            {modalError}
          </Banner>
        ) : null}
      </AdminModal>
    </>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  grow: { flex: 1, minWidth: 240 },
  cols: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  main: { flex: 2, gap: 16 },
  side: { flex: 1, gap: 16, minWidth: 280 },
  image: {
    width: 96,
    height: 96,
    borderRadius: AdminRadius.sm,
    backgroundColor: AdminColors.border,
  },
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
  input: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...AdminType.body,
    color: AdminColors.text,
  },
});
