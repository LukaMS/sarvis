// A centred dialog over a scrim. Escape and a scrim press close it.
import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AdminColors, AdminRadius, AdminShadow, AdminType } from '../../theme/admin';
import { AdminButton } from './primitives';

export function AdminModal({
  visible,
  title,
  onClose,
  children,
  footer,
  testID,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  testID: string;
}) {
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  if (!visible) return null;
  return (
    <View style={s.overlay} testID={testID}>
      <Pressable
        style={s.scrim}
        onPress={onClose}
        accessibilityLabel="Close dialog"
        testID={`${testID}-scrim`}
      />
      <View style={s.dialog} accessibilityRole="none" aria-modal aria-label={title} role="dialog">
        <Text style={s.title}>{title}</Text>
        <View style={s.content}>{children}</View>
        <View style={s.footer}>
          {footer ?? (
            <AdminButton
              label="Close"
              variant="secondary"
              onPress={onClose}
              testID={`${testID}-close`}
            />
          )}
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  overlay: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 100,
  } as object,
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: AdminColors.scrim,
  },
  dialog: {
    width: 480,
    maxWidth: '92%',
    backgroundColor: AdminColors.surface,
    borderRadius: AdminRadius.lg,
    padding: 22,
    gap: 14,
    boxShadow: AdminShadow.lg,
  } as object,
  title: { ...AdminType.h2, fontSize: 17, color: AdminColors.text },
  content: { gap: 10 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
});
