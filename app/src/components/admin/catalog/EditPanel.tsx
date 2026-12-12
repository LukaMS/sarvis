// The catalog editor (P5.11, D-135): the editable fields of a company, brand or product, each with
// its value, a lock badge, Edit and (when locked) Unlock. An edit opens a dialog with the field's
// input, a citation URL (required for facts) and a note; saving calls the table's edit RPC, which
// locks the field and writes one audit row. One field per save, so each audit row has one reason.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import {
  buildEditValue,
  citationError,
  displayValue,
  editField,
  EDIT_FIELDS,
  fetchCategoryOptions,
  initialInput,
  isFieldLocked,
  searchBrandHits,
  sizeValue,
  unlockField,
  type CategoryOption,
  type EditInput,
  type EditTable,
  type FieldSpec,
  type PickHit,
} from '../../../lib/admin/edit';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminModal } from '../Modal';
import { AdminButton, Badge, Banner, Card } from '../primitives';
import { useToast } from '../Toast';

const messageOf = (e: unknown) =>
  (e as { message?: string })?.message ?? 'Something went wrong. Nothing was changed.';

export function EditPanel({
  table,
  id,
  fields,
  locked,
  names,
  frozen,
  onSaved,
  testID,
}: {
  table: EditTable;
  id: string;
  fields: Record<string, unknown>;
  locked: string[];
  names?: { brand?: string | null; category?: string | null };
  /** Merged or rejected: shown, not editable. */
  frozen: boolean;
  onSaved: () => void;
  testID: string;
}) {
  const toast = useToast();
  const [editing, setEditing] = useState<FieldSpec | null>(null);
  const [unlocking, setUnlocking] = useState<FieldSpec | null>(null);

  return (
    <Card title="Edit" testID={testID}>
      <Text style={s.dim}>
        An edit locks the field, so imports and jobs leave it alone, and is recorded as a manual
        change with your note.
      </Text>
      {frozen ? (
        <Banner tone="info" testID={`${testID}-frozen`}>
          This row is merged or rejected, so it can&apos;t be edited.
        </Banner>
      ) : null}
      {EDIT_FIELDS[table].map((spec) => {
        const isLocked = isFieldLocked(spec, locked);
        return (
          <View key={spec.field} style={s.row} testID={`${testID}-row-${spec.field}`}>
            <View style={s.flex1}>
              <View style={s.labelRow}>
                <Text style={s.label}>{spec.label}</Text>
                {isLocked ? (
                  <Badge label="locked" tone="info" testID={`${testID}-locked-${spec.field}`} />
                ) : null}
                {spec.fact ? <Badge label="needs citation" /> : null}
              </View>
              <Text style={s.value} testID={`${testID}-value-${spec.field}`}>
                {displayValue(spec, fields, names)}
              </Text>
            </View>
            {!frozen ? (
              <View style={s.actions}>
                {isLocked ? (
                  <AdminButton
                    label="Unlock"
                    variant="secondary"
                    onPress={() => setUnlocking(spec)}
                    testID={`${testID}-unlock-${spec.field}`}
                  />
                ) : null}
                <AdminButton
                  label="Edit"
                  variant="secondary"
                  onPress={() => setEditing(spec)}
                  testID={`${testID}-edit-${spec.field}`}
                />
              </View>
            ) : null}
          </View>
        );
      })}
      {editing ? (
        <EditModal
          table={table}
          id={id}
          spec={editing}
          fields={fields}
          names={names}
          onClose={() => setEditing(null)}
          onDone={(changed) => {
            setEditing(null);
            toast.show(
              changed ? `${editing.label} saved and locked.` : 'Nothing changed.',
              'accent',
            );
            onSaved();
          }}
          testID={`${testID}-modal`}
        />
      ) : null}
      {unlocking ? (
        <UnlockModal
          table={table}
          id={id}
          spec={unlocking}
          onClose={() => setUnlocking(null)}
          onDone={() => {
            setUnlocking(null);
            toast.show(`${unlocking.label} unlocked.`, 'accent');
            onSaved();
          }}
          testID={`${testID}-unlock-modal`}
        />
      ) : null}
    </Card>
  );
}

function EditModal({
  table,
  id,
  spec,
  fields,
  names,
  onClose,
  onDone,
  testID,
}: {
  table: EditTable;
  id: string;
  spec: FieldSpec;
  fields: Record<string, unknown>;
  names?: { brand?: string | null; category?: string | null };
  onClose: () => void;
  onDone: (changed: boolean) => void;
  testID: string;
}) {
  const [input, setInput] = useState<EditInput>(() => initialInput(spec, fields));
  const [pickedLabel, setPickedLabel] = useState<string | null>(
    spec.kind === 'brand' ? (names?.brand ?? null) : (names?.category ?? null),
  );
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const built = buildEditValue(table, spec, input);
    if (!built.ok) return setErr(built.error);
    const cite = citationError(spec, built.value, url);
    if (cite) return setErr(cite);
    setBusy(true);
    setErr(null);
    try {
      const r = await editField({
        table,
        id,
        field: spec.field,
        value: built.value,
        sourceUrl: url,
        note,
      });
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
      title={`Edit ${spec.label.toLowerCase()}`}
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
            label="Save and lock"
            disabled={busy}
            onPress={submit}
            testID={`${testID}-save`}
          />
        </>
      }
    >
      {spec.hint ? <Text style={s.dim}>{spec.hint}</Text> : null}
      <FieldInput
        spec={spec}
        input={input}
        setInput={setInput}
        pickedLabel={pickedLabel}
        setPickedLabel={setPickedLabel}
        testID={testID}
      />
      <TextInput
        value={url}
        onChangeText={setUrl}
        placeholder={spec.fact ? 'Citation URL (required)' : 'Citation URL (optional)'}
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        autoCapitalize="none"
        testID={`${testID}-url`}
      />
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note: why this change (optional)"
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

function FieldInput({
  spec,
  input,
  setInput,
  pickedLabel,
  setPickedLabel,
  testID,
}: {
  spec: FieldSpec;
  input: EditInput;
  setInput: (i: EditInput) => void;
  pickedLabel: string | null;
  setPickedLabel: (l: string | null) => void;
  testID: string;
}) {
  switch (spec.kind) {
    case 'boolean':
      return (
        <View style={s.choices}>
          {[true, false].map((v) => (
            <Choice
              key={String(v)}
              label={v ? 'Yes' : 'No'}
              active={input.flag === v}
              onPress={() => setInput({ flag: v })}
              testID={`${testID}-choice-${v ? 'yes' : 'no'}`}
            />
          ))}
        </View>
      );
    case 'select':
      return (
        <View style={s.choices}>
          {(spec.options ?? []).map((o) => (
            <Choice
              key={o}
              label={o}
              active={input.text === o}
              onPress={() => setInput({ text: o })}
              testID={`${testID}-choice-${o}`}
            />
          ))}
        </View>
      );
    case 'brand':
    case 'category':
      return (
        <Picker
          kind={spec.kind}
          pickedLabel={pickedLabel}
          onPick={(hit) => {
            setInput({ id: hit?.id ?? null });
            setPickedLabel(hit?.label ?? null);
          }}
          testID={testID}
        />
      );
    case 'size':
      return (
        <SizeInput text={input.text ?? ''} setText={(t) => setInput({ text: t })} testID={testID} />
      );
    case 'aliases':
      return (
        <TextInput
          value={input.text ?? ''}
          onChangeText={(t) => setInput({ text: t })}
          multiline
          numberOfLines={5}
          style={[s.input, s.multiline]}
          testID={`${testID}-input`}
        />
      );
    default:
      return (
        <TextInput
          value={input.text ?? ''}
          onChangeText={(t) => setInput({ text: t })}
          style={s.input}
          autoCapitalize="none"
          testID={`${testID}-input`}
        />
      );
  }
}

function SizeInput({
  text,
  setText,
  testID,
}: {
  text: string;
  setText: (t: string) => void;
  testID: string;
}) {
  const parsed = useMemo(() => sizeValue(text), [text]);
  return (
    <>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder="e.g. 6 x 355 mL"
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        testID={`${testID}-input`}
      />
      <Text style={s.dim} testID={`${testID}-parse`}>
        {parsed.unit_parse_status === 'ok'
          ? `Parsed: ${parsed.net_quantity} ${parsed.net_unit}${parsed.pack_count ? `, pack of ${parsed.pack_count}` : ''}`
          : `Not parsed (${parsed.unit_parse_status}); the text is kept without a unit price.`}
      </Text>
    </>
  );
}

function Picker({
  kind,
  pickedLabel,
  onPick,
  testID,
}: {
  kind: 'brand' | 'category';
  pickedLabel: string | null;
  onPick: (hit: PickHit | null) => void;
  testID: string;
}) {
  const [text, setText] = useState('');
  const [hits, setHits] = useState<PickHit[]>([]);
  const [cats, setCats] = useState<CategoryOption[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (kind !== 'category') return;
    let live = true;
    fetchCategoryOptions().then(
      (c) => live && setCats(c),
      (e) => live && setErr(messageOf(e)),
    );
    return () => {
      live = false;
    };
  }, [kind]);

  useEffect(() => {
    let live = true;
    if (kind === 'category') {
      const q = text.trim().toLowerCase();
      setHits(
        q.length < 2 || !cats
          ? []
          : cats
              .filter((c) => c.path.toLowerCase().includes(q) || c.slug.includes(q))
              .slice(0, 10)
              .map((c) => ({ id: c.id, label: c.name, detail: c.path })),
      );
      return;
    }
    const t = setTimeout(() => {
      searchBrandHits(text).then(
        (h) => live && setHits(h),
        (e) => live && setErr(messageOf(e)),
      );
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, kind, cats]);

  return (
    <View style={s.picker}>
      <View style={s.labelRow}>
        <Text style={s.value} testID={`${testID}-picked`}>
          {pickedLabel ?? 'None'}
        </Text>
        {pickedLabel ? (
          <AdminButton
            label="Clear"
            variant="secondary"
            onPress={() => onPick(null)}
            testID={`${testID}-clear`}
          />
        ) : null}
      </View>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={kind === 'brand' ? 'Search brands by name or slug' : 'Search categories'}
        placeholderTextColor={AdminColors.textFaint}
        style={s.input}
        autoCapitalize="none"
        testID={`${testID}-search`}
      />
      {hits.map((h) => (
        <Pressable
          key={h.id}
          onPress={() => {
            onPick(h);
            setText('');
          }}
          style={s.hit}
          testID={`${testID}-hit-${h.id}`}
        >
          <Text style={s.body}>
            {h.label} <Text style={s.small}>({h.detail})</Text>
          </Text>
        </Pressable>
      ))}
      {err ? <Text style={s.error}>{err}</Text> : null}
    </View>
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

function UnlockModal({
  table,
  id,
  spec,
  onClose,
  onDone,
  testID,
}: {
  table: EditTable;
  id: string;
  spec: FieldSpec;
  onClose: () => void;
  onDone: () => void;
  testID: string;
}) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      await unlockField(table, id, spec.field, note);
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
      title={`Unlock ${spec.label.toLowerCase()}`}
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
            label="Unlock"
            disabled={busy}
            onPress={submit}
            testID={`${testID}-confirm`}
          />
        </>
      }
    >
      <Text style={s.body}>
        The value stays as it is, but the next import or job may change it again.
      </Text>
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder="Note (optional)"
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

const s = StyleSheet.create({
  flex1: { flex: 1 },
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
  actions: { flexDirection: 'row', gap: 8 },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.small, color: AdminColors.textDim },
  small: { ...AdminType.small, color: AdminColors.textDim },
  error: { ...AdminType.small, color: AdminColors.danger },
  input: {
    borderWidth: 1,
    borderColor: AdminColors.borderStrong,
    borderRadius: AdminRadius.sm,
    paddingHorizontal: 10,
    paddingVertical: 7,
    ...AdminType.body,
    color: AdminColors.text,
  },
  multiline: { minHeight: 100, textAlignVertical: 'top' },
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
  picker: { gap: 8 },
  hit: {
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.sm,
    padding: 8,
  },
});
