// "Ownership ended" (P5B.18): end an approved ownership edge on a date, with the page that says so.
// The edge stays approved as history (admin_end_edge), unlike "Close as wrong", which rejects it and
// blocks the pair from future candidates. Used by the brand and company review screens.
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';

import {
  endEdge,
  endEdgeProblem,
  type AdminError,
  type DecisionResult,
  type EdgeTable,
} from '../../../lib/admin/review';
import { AdminColors, AdminRadius, AdminType } from '../../../theme/admin';
import { AdminModal } from '../Modal';
import { AdminButton, Banner } from '../primitives';

const messageOf = (e: unknown) =>
  (e as Partial<AdminError>)?.message ?? (e instanceof Error ? e.message : 'Something went wrong.');

/** Today in the admin's local time, as YYYY-MM-DD. */
function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export interface EndEdgeTarget {
  table: EdgeTable;
  id: string;
  /** Who owned what, for the title: "Acme's ownership of Brand X". */
  label: string;
  validFrom: string | null;
  /** What happens next, in plain words. */
  lines: string[];
}

export function EndEdgeDialog({
  target,
  onClose,
  onDone,
  testID,
}: {
  target: EndEdgeTarget | null;
  onClose: () => void;
  onDone: (r: DecisionResult) => void | Promise<void>;
  testID: string;
}) {
  const [validTo, setValidTo] = useState('');
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setValidTo('');
    setUrl('');
    setNote('');
    setErr(null);
  }, [target?.id]);

  const submit = async () => {
    if (!target) return;
    const problem = endEdgeProblem({
      validTo,
      sourceUrl: url,
      validFrom: target.validFrom,
      today: today(),
    });
    if (problem) return setErr(problem);
    setBusy(true);
    setErr(null);
    try {
      const r = await endEdge(target.table, target.id, {
        validTo: validTo.trim(),
        sourceUrl: url.trim(),
        note: note.trim() || undefined,
      });
      await onDone(r);
    } catch (e) {
      setErr(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AdminModal
      visible={!!target}
      title={target ? `Ownership ended: ${target.label}` : ''}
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
            label="End ownership"
            disabled={busy}
            onPress={submit}
            testID={`${testID}-submit`}
          />
        </>
      }
    >
      {target?.lines.map((l, i) => (
        <Text key={i} style={s.body}>
          {l}
        </Text>
      ))}
      <View style={s.field}>
        <Text style={s.label}>
          Ended on (YYYY-MM-DD){target?.validFrom ? `, started ${target.validFrom}` : ''}
        </Text>
        <TextInput
          value={validTo}
          onChangeText={setValidTo}
          placeholder="2025-06-30"
          placeholderTextColor={AdminColors.textFaint}
          style={s.input}
          testID={`${testID}-date`}
        />
      </View>
      <View style={s.field}>
        <Text style={s.label}>Citation URL (required): the page that says it ended</Text>
        <TextInput
          value={url}
          onChangeText={setUrl}
          placeholder="https://"
          placeholderTextColor={AdminColors.textFaint}
          autoCapitalize="none"
          style={s.input}
          testID={`${testID}-url`}
        />
      </View>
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
  field: { gap: 4 },
  label: { ...AdminType.small, color: AdminColors.textDim, fontWeight: '600' },
  body: { ...AdminType.body, color: AdminColors.text },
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
