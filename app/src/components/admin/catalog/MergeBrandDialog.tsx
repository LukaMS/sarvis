// Merge a duplicate brand into another (P5.12, D-136). Pick the brand to keep, read the preview
// (the server's own plan: products, aliases, edges, queue rows), add a citation or note, confirm.
// Opened from the brand detail page and the brand review screen.
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { searchBrandHits, type PickHit } from '../../../lib/admin/edit';
import { mergeBrand, planLines, previewBrandMerge, type MergePlan } from '../../../lib/admin/merge';
import { isCitationUrl } from '../../../lib/admin/reviewLogic';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminModal } from '../Modal';
import { AdminButton, Banner } from '../primitives';

const messageOf = (e: unknown) =>
  (e as { message?: string })?.message ?? 'Something went wrong. Nothing was changed.';

export function MergeBrandDialog({
  brand,
  onClose,
  onMerged,
  testID,
}: {
  brand: { id: string; name: string; slug: string };
  onClose: () => void;
  onMerged: (plan: MergePlan) => void;
  testID: string;
}) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<PickHit[]>([]);
  const [into, setInto] = useState<PickHit | null>(null);
  const [plan, setPlan] = useState<MergePlan | null>(null);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      searchBrandHits(text).then(
        (h) => live && setHits(h.filter((x) => x.id !== brand.id)),
        (e) => live && setErr(messageOf(e)),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, brand.id]);

  useEffect(() => {
    setPlan(null);
    if (!into) return;
    let live = true;
    setErr(null);
    previewBrandMerge(brand.id, into.id).then(
      (p) => live && setPlan(p),
      (e) => live && setErr(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [into, brand.id]);

  const submit = async () => {
    if (!into || !plan) return;
    if (url.trim() && !isCitationUrl(url.trim())) {
      return setErr('The citation must be an http or https URL.');
    }
    setBusy(true);
    setErr(null);
    try {
      onMerged(await mergeBrand({ from: brand.id, into: into.id, sourceUrl: url, note }));
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title={`Merge ${brand.name} into another brand`}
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
            label={into ? `Merge into ${into.label}` : 'Merge'}
            variant="danger"
            disabled={busy || !plan}
            onPress={submit}
            testID={`${testID}-confirm`}
          />
        </>
      }
    >
      <Text style={s.dim}>
        {brand.name} ({brand.slug}) is the duplicate. It stays as a merged row and can&apos;t be
        edited afterwards; a merge isn&apos;t undone from here.
      </Text>
      <View style={s.labelRow}>
        <Text style={s.label}>Keep</Text>
        <Text style={s.value} testID={`${testID}-picked`}>
          {into ? `${into.label} (${into.detail})` : 'Pick the brand to keep'}
        </Text>
        {into ? (
          <AdminButton
            label="Change"
            variant="secondary"
            onPress={() => setInto(null)}
            testID={`${testID}-change`}
          />
        ) : null}
      </View>
      {!into ? (
        <>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Search brands by name or slug"
            placeholderTextColor={AdminColors.textFaint}
            style={s.input}
            autoCapitalize="none"
            testID={`${testID}-search`}
          />
          {hits.map((h) => (
            <Pressable
              key={h.id}
              onPress={() => {
                setInto(h);
                setText('');
              }}
              style={s.hit}
              testID={`${testID}-hit-${h.id}`}
            >
              <Text style={s.body}>
                {h.label} <Text style={s.dim}>({h.detail})</Text>
              </Text>
            </Pressable>
          ))}
        </>
      ) : null}
      {into && !plan && !err ? <Text style={s.dim}>Reading what would move…</Text> : null}
      {plan ? (
        <View style={s.plan} testID={`${testID}-preview`}>
          <Text style={s.label}>What the merge does</Text>
          {planLines(plan).map((l, i) => (
            <Text key={i} style={s.body} testID={`${testID}-line-${i}`}>
              • {l}
            </Text>
          ))}
          {plan.warnings.map((w, i) => (
            <Banner key={i} tone="warning" testID={`${testID}-warning-${i}`}>
              {w}
            </Banner>
          ))}
        </View>
      ) : null}
      {plan ? (
        <>
          <TextInput
            value={url}
            onChangeText={setUrl}
            placeholder="Citation URL (optional)"
            placeholderTextColor={AdminColors.textFaint}
            style={s.input}
            autoCapitalize="none"
            testID={`${testID}-url`}
          />
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Note: why these are one brand (optional)"
            placeholderTextColor={AdminColors.textFaint}
            style={s.input}
            testID={`${testID}-note`}
          />
        </>
      ) : null}
      {err ? (
        <Banner tone="danger" testID={`${testID}-error`}>
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

const s = StyleSheet.create({
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  label: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  value: { ...AdminType.body, color: AdminColors.text, flexShrink: 1 },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  plan: {
    gap: 6,
    padding: 10,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.sm,
  },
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
