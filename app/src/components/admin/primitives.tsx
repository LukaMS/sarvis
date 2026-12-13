// Small shared admin pieces: Badge, StatusPill, Banner, EmptyState, ErrorPanel, KeyValuePanel, Card,
// PageHeader, AdminButton. Web only; used by every Phase 5 page.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AdminColors,
  AdminRadius,
  AdminShadow,
  AdminTones,
  AdminType,
  type AdminTone,
} from '../../theme/admin';

type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Badge({
  label,
  tone = 'neutral',
  testID,
}: {
  label: string;
  tone?: AdminTone;
  testID?: string;
}) {
  const t = AdminTones[tone];
  return (
    <View style={[s.badge, { backgroundColor: t.bg, borderColor: t.border }]} testID={testID}>
      <Text style={[s.badgeText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

const STATUS_TONES: Record<string, AdminTone> = {
  approved: 'accent',
  completed: 'accent',
  completed_with_errors: 'warning',
  open: 'warning',
  pending: 'warning',
  running: 'info',
  rejected: 'danger',
  failed: 'danger',
  merged: 'neutral',
  defunct: 'neutral',
  cancelled: 'neutral',
};

/** A status word (approved, pending, failed ...) as a dot and label in its tone. */
export function StatusPill({ status, testID }: { status: string; testID?: string }) {
  const t = AdminTones[STATUS_TONES[status] ?? 'neutral'];
  return (
    <View style={[s.pill, { backgroundColor: t.bg }]} testID={testID}>
      <View style={[s.dot, { backgroundColor: t.fg }]} />
      <Text style={[s.badgeText, { color: t.fg }]}>{status.replace(/_/g, ' ')}</Text>
    </View>
  );
}

const BANNER_ICONS: Record<AdminTone, IconName> = {
  neutral: 'information-outline',
  accent: 'check-circle-outline',
  danger: 'alert-circle-outline',
  warning: 'alert-outline',
  info: 'information-outline',
};

export function Banner({
  tone = 'info',
  title,
  children,
  testID,
}: {
  tone?: AdminTone;
  title?: string;
  children?: ReactNode;
  testID?: string;
}) {
  const t = AdminTones[tone];
  return (
    <View
      style={[s.banner, { backgroundColor: t.bg, borderColor: t.border }]}
      testID={testID}
      accessibilityRole="alert"
    >
      <MaterialCommunityIcons name={BANNER_ICONS[tone]} size={18} color={t.fg} />
      <View style={s.flex1}>
        {title ? <Text style={[s.bannerTitle, { color: t.fg }]}>{title}</Text> : null}
        {typeof children === 'string' ? <Text style={s.body}>{children}</Text> : children}
      </View>
    </View>
  );
}

export function EmptyState({
  title,
  message,
  testID,
}: {
  title: string;
  message?: string;
  testID?: string;
}) {
  return (
    <View style={s.empty} testID={testID}>
      <Text style={s.emptyTitle}>{title}</Text>
      {message ? <Text style={s.dim}>{message}</Text> : null}
    </View>
  );
}

export function ErrorPanel({
  title = 'Something went wrong',
  message,
  onRetry,
  testID,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
  testID?: string;
}) {
  return (
    <View style={s.empty} testID={testID}>
      <MaterialCommunityIcons name="alert-circle-outline" size={28} color={AdminColors.danger} />
      <Text style={s.emptyTitle}>{title}</Text>
      {message ? <Text style={s.dim}>{message}</Text> : null}
      {onRetry ? (
        <AdminButton
          label="Try again"
          variant="secondary"
          onPress={onRetry}
          testID={`${testID ?? 'error'}-retry`}
        />
      ) : null}
    </View>
  );
}

export function Card({
  children,
  title,
  testID,
}: {
  children: ReactNode;
  title?: string;
  testID?: string;
}) {
  return (
    <View style={s.card} testID={testID}>
      {title ? <Text style={s.cardTitle}>{title}</Text> : null}
      {children}
    </View>
  );
}

/** Label/value rows: the later provenance panel (source, fetched at, method) is one of these. */
export function KeyValuePanel({
  rows,
  testID,
}: {
  rows: { label: string; value: ReactNode; mono?: boolean }[];
  testID?: string;
}) {
  return (
    <View style={s.kv} testID={testID}>
      {rows.map((r, i) => (
        <View key={r.label} style={[s.kvRow, i > 0 && s.kvRowBorder]}>
          <Text style={s.kvLabel}>{r.label}</Text>
          {typeof r.value === 'string' || typeof r.value === 'number' ? (
            <Text style={[s.body, s.flex1, r.mono && s.mono]} selectable>
              {r.value}
            </Text>
          ) : (
            <View style={s.flex1}>{r.value}</View>
          )}
        </View>
      ))}
    </View>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  testID,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  testID?: string;
}) {
  return (
    <View style={s.header}>
      <View style={s.flex1}>
        <Text style={s.h1} accessibilityRole="header" testID={testID}>
          {title}
        </Text>
        {subtitle ? <Text style={s.dim}>{subtitle}</Text> : null}
      </View>
      {actions}
    </View>
  );
}

export function AdminButton({
  label,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  testID,
}: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: IconName;
  disabled?: boolean;
  testID: string;
}) {
  const fg =
    variant === 'primary'
      ? AdminColors.onAccent
      : variant === 'danger'
        ? AdminColors.danger
        : AdminColors.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      testID={testID}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        s.button,
        variant === 'primary' && {
          backgroundColor: pressed || hovered ? AdminColors.accentStrong : AdminColors.accent,
          borderColor: AdminColors.accent,
        },
        variant !== 'primary' && {
          backgroundColor: pressed || hovered ? AdminColors.surface2 : AdminColors.surface,
          borderColor: variant === 'danger' ? AdminTones.danger.border : AdminColors.borderStrong,
        },
        disabled && s.disabled,
      ]}
    >
      {icon ? <MaterialCommunityIcons name={icon} size={15} color={fg} /> : null}
      <Text style={[s.buttonText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  flex1: { flex: 1 },
  body: { ...AdminType.body, color: AdminColors.text },
  dim: { ...AdminType.body, color: AdminColors.textDim },
  mono: { fontFamily: AdminType.mono },
  h1: { ...AdminType.h1, color: AdminColors.text },
  badge: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 1,
  },
  badgeText: { ...AdminType.small, fontWeight: '600' },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  banner: {
    flexDirection: 'row',
    gap: 10,
    borderWidth: 1,
    borderRadius: AdminRadius.md,
    padding: 12,
    alignItems: 'flex-start',
  },
  bannerTitle: { ...AdminType.body, fontWeight: '600' },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 36,
    paddingHorizontal: 16,
  },
  emptyTitle: { ...AdminType.h2, color: AdminColors.text },
  card: {
    backgroundColor: AdminColors.surface,
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.lg,
    padding: 18,
    gap: 10,
    boxShadow: AdminShadow.sm,
  } as object,
  cardTitle: { ...AdminType.h2, color: AdminColors.text },
  kv: {
    borderWidth: 1,
    borderColor: AdminColors.border,
    borderRadius: AdminRadius.md,
    backgroundColor: AdminColors.surface,
  },
  kvRow: { flexDirection: 'row', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  kvRowBorder: { borderTopWidth: 1, borderTopColor: AdminColors.border },
  kvLabel: { ...AdminType.small, color: AdminColors.textDim, width: 140, paddingTop: 2 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 20 },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: AdminRadius.sm,
    // The legacy .btn: 7 × 13 px padding, 13 px text, 35 px tall.
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  buttonText: { ...AdminType.cell, fontWeight: '600' },
  disabled: { opacity: 0.5 },
});
