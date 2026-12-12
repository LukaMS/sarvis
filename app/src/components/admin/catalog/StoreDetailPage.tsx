// /admin/stores/<id> (P5.13): one store with every field, its banner and name editable (audited and
// locked against imports), its provenance, the prices seen there and its audit history.
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import type { Sort } from '../../../lib/admin/catalogLogic';
import {
  bannerValue,
  editStore,
  fetchBannerChoices,
  fetchPrices,
  fetchStoreDetail,
  unlockStoreField,
  type StoreDetail,
} from '../../../lib/admin/stores';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminLoading } from '../AdminLoading';
import { AdminModal } from '../Modal';
import {
  AdminButton,
  Badge,
  Banner,
  Card,
  ErrorPanel,
  PageHeader,
  StatusPill,
} from '../primitives';
import { useToast } from '../Toast';
import { AuditHistory, FieldsPanel, Link, ProvenancePanel, TwoColumns, useLoaded } from './parts';
import { PriceTable } from './StoresPage';

type StoreField = 'name' | 'banner_id';
const FIELDS: { field: StoreField; label: string }[] = [
  { field: 'name', label: 'Name' },
  { field: 'banner_id', label: 'Banner' },
];

const messageOf = (e: unknown) =>
  (e as { message?: string })?.message ?? 'Something went wrong. Nothing was changed.';

export default function StoreDetailPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, loading, reload } = useLoaded(() => fetchStoreDetail(id), id);
  if (error) return <ErrorPanel message={error} onRetry={reload} testID="store-detail-error" />;
  if (loading && !data) return <AdminLoading testID="admin-loading" />;
  if (!data)
    return (
      <View>
        <PageHeader title="Store not found" testID="admin-page-store-detail" />
        <Link label="Back to stores" href="/admin/stores?tab=stores" testID="store-detail-back" />
      </View>
    );
  return <Loaded data={data} reload={reload} />;
}

function Loaded({ data, reload }: { data: StoreDetail; reload: () => void }) {
  const [sort, setSort] = useState<Sort>({ key: 'observed_on', dir: 'desc' });
  const [page, setPage] = useState(0);
  const prices = useLoaded(
    () =>
      fetchPrices({ storeId: data.id, productId: null, sourceId: null, kind: null, sort }, page),
    JSON.stringify([data.id, sort, page]),
  );
  const status = String(data.fields.status ?? '');
  return (
    <View testID="store-detail">
      <PageHeader
        title={data.name}
        subtitle={`Store · ${data.slug}`}
        testID="admin-page-store-detail"
        actions={<StatusPill status={status} testID="store-detail-status" />}
      />
      <View style={s.links}>
        <Link label="← Stores" href="/admin/stores?tab=stores" testID="store-detail-back" />
        <Link
          label={`All prices at this store (${data.priceCount})`}
          href={`/admin/stores?tab=prices&store=${data.id}`}
          testID="store-detail-prices-link"
        />
      </View>
      <TwoColumns
        left={
          <>
            <StoreEditCard data={data} frozen={status === 'rejected'} onSaved={reload} />
            <FieldsPanel
              fields={data.fields}
              locked={data.provenance.lockedFields}
              testID="store-detail-fields"
            />
            <AuditHistory entries={data.audit} testID="store-detail-audit" />
          </>
        }
        right={
          <>
            <ProvenancePanel provenance={data.provenance} testID="store-detail-provenance" />
            <Card
              title={`Prices here (${prices.data?.total ?? data.priceCount})`}
              testID="store-detail-prices"
            >
              {prices.error ? <Text style={s.dim}>{prices.error}</Text> : null}
              {prices.data ? (
                <PriceTable
                  rows={prices.data.rows}
                  total={prices.data.total}
                  page={page}
                  setPage={setPage}
                  sort={sort}
                  setSort={setSort}
                  showStore={false}
                  testID="store-detail-price-table"
                />
              ) : (
                <Text style={s.dim}>Loading…</Text>
              )}
            </Card>
          </>
        }
      />
    </View>
  );
}

function StoreEditCard({
  data,
  frozen,
  onSaved,
}: {
  data: StoreDetail;
  frozen: boolean;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<StoreField | null>(null);
  const [unlocking, setUnlocking] = useState<StoreField | null>(null);
  const locked = data.provenance.lockedFields;
  const shown = (f: StoreField) => (f === 'name' ? data.name : (data.banner?.name ?? 'No banner'));
  return (
    <Card title="Edit" testID="store-edit">
      <Text style={s.dim}>
        An edit locks the field, so imports and banner-seed leave it alone, and is recorded as a
        manual change with your note.
      </Text>
      {frozen ? (
        <Banner tone="info" testID="store-edit-frozen">
          This store is rejected, so it can&apos;t be edited.
        </Banner>
      ) : null}
      {FIELDS.map(({ field, label }) => (
        <View key={field} style={s.row} testID={`store-edit-row-${field}`}>
          <View style={s.flex1}>
            <View style={s.labelRow}>
              <Text style={s.label}>{label}</Text>
              {locked.includes(field) ? (
                <Badge label="locked" tone="info" testID={`store-edit-locked-${field}`} />
              ) : null}
            </View>
            <Text style={s.value} testID={`store-edit-value-${field}`}>
              {shown(field)}
            </Text>
          </View>
          {!frozen ? (
            <View style={s.actions}>
              {locked.includes(field) ? (
                <AdminButton
                  label="Unlock"
                  variant="secondary"
                  onPress={() => setUnlocking(field)}
                  testID={`store-edit-unlock-${field}`}
                />
              ) : null}
              <AdminButton
                label="Edit"
                variant="secondary"
                onPress={() => setEditing(field)}
                testID={`store-edit-edit-${field}`}
              />
            </View>
          ) : null}
        </View>
      ))}
      {editing ? (
        <EditModal
          data={data}
          field={editing}
          onClose={() => setEditing(null)}
          onDone={(changed) => {
            setEditing(null);
            toast.show(changed ? 'Saved and locked.' : 'Nothing changed.', 'accent');
            onSaved();
          }}
        />
      ) : null}
      {unlocking ? (
        <UnlockModal
          id={data.id}
          field={unlocking}
          onClose={() => setUnlocking(null)}
          onDone={() => {
            setUnlocking(null);
            toast.show('Unlocked.', 'accent');
            onSaved();
          }}
        />
      ) : null}
    </Card>
  );
}

function EditModal({
  data,
  field,
  onClose,
  onDone,
}: {
  data: StoreDetail;
  field: StoreField;
  onClose: () => void;
  onDone: (changed: boolean) => void;
}) {
  const [name, setName] = useState(data.name);
  const [banner, setBanner] = useState<string | null>(data.banner?.id ?? null);
  const [choices, setChoices] = useState<{ id: string; name: string }[]>([]);
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (field === 'banner_id') fetchBannerChoices().then(setChoices, () => setChoices([]));
  }, [field]);

  const submit = async () => {
    let value: string | null;
    if (field === 'name') {
      value = name.trim();
      if (!value || value.length > 200) return setErr('A name is 1 to 200 characters.');
    } else {
      value = bannerValue(banner, choices);
    }
    setBusy(true);
    setErr(null);
    try {
      const r = await editStore({ id: data.id, field, value, sourceUrl: url, note });
      onDone(r.changed);
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible
      title={field === 'name' ? 'Edit name' : 'Edit banner'}
      onClose={() => !busy && onClose()}
      testID="store-edit-modal"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="store-edit-modal-cancel"
          />
          <AdminButton
            label="Save and lock"
            disabled={busy}
            onPress={submit}
            testID="store-edit-modal-save"
          />
        </>
      }
    >
      {field === 'name' ? (
        <TextInput
          value={name}
          onChangeText={setName}
          style={s.input}
          testID="store-edit-modal-input"
        />
      ) : (
        <View style={s.choices}>
          <Choice
            label="No banner"
            active={banner === null}
            onPress={() => setBanner(null)}
            testID="store-edit-modal-choice-none"
          />
          {choices.map((b) => (
            <Choice
              key={b.id}
              label={b.name}
              active={banner === b.id}
              onPress={() => setBanner(b.id)}
              testID={`store-edit-modal-choice-${b.id}`}
            />
          ))}
        </View>
      )}
      <TextInput
        value={url}
        onChangeText={setUrl}
        placeholder="Citation URL (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        autoCapitalize="none"
        testID="store-edit-modal-url"
      />
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note: why this change (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID="store-edit-modal-note"
      />
      {err ? (
        <Banner tone="danger" testID="store-edit-modal-error">
          {err}
        </Banner>
      ) : null}
    </AdminModal>
  );
}

function UnlockModal({
  id,
  field,
  onClose,
  onDone,
}: {
  id: string;
  field: StoreField;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await unlockStoreField(id, field, note);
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
      title={`Unlock ${field === 'name' ? 'name' : 'banner'}`}
      onClose={() => !busy && onClose()}
      testID="store-unlock-modal"
      footer={
        <>
          <AdminButton
            label="Cancel"
            variant="secondary"
            disabled={busy}
            onPress={onClose}
            testID="store-unlock-modal-cancel"
          />
          <AdminButton
            label="Unlock"
            disabled={busy}
            onPress={submit}
            testID="store-unlock-modal-confirm"
          />
        </>
      }
    >
      <Text style={s.value}>
        The value stays as it is, but the next import or banner-seed run may change it again.
      </Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID="store-unlock-modal-note"
      />
      {err ? (
        <Banner tone="danger" testID="store-unlock-modal-error">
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
      style={[s.choice, active && s.choiceActive]}
      accessibilityRole="button"
      testID={testID}
    >
      <Text style={[s.value, active && s.choiceTextActive]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  links: { flexDirection: 'row', gap: 20, marginBottom: 14 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: AdminColors.border,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  label: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  value: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  actions: { flexDirection: 'row', gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...AdminType.body,
    color: AdminColors.text,
  },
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
