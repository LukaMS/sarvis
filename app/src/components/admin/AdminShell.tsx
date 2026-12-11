// The admin layout: 232 px sidebar, content area, toasts. Lazy chunk, rendered by the gate in
// (admin)/_layout.web.tsx only after the server confirms the admin.
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useRouter, usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../lib/auth/AuthProvider';
import { ADMIN_SIDEBAR_WIDTH, AdminColors, AdminRadius, AdminType } from '../../theme/admin';
import { ADMIN_NAV, activeNavItem } from './nav';
import { ToastProvider } from './Toast';

export default function AdminShell({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const active = activeNavItem(usePathname());

  return (
    <ToastProvider>
      <View style={s.root} testID="admin-shell">
        <View style={s.sidebar} role="navigation" aria-label="Admin">
          <View style={s.brand}>
            <View style={s.logo}>
              <MaterialCommunityIcons name="leaf" size={18} color={AdminColors.onAccent} />
            </View>
            <Text style={s.brandText}>Sarvis admin</Text>
          </View>
          <ScrollView style={s.flex1} contentContainerStyle={s.nav}>
            {ADMIN_NAV.map((section) => (
              <View key={section.title} style={s.section}>
                <Text style={s.sectionTitle}>{section.title}</Text>
                {section.items.map((item) => {
                  const on = active?.key === item.key;
                  return (
                    <Pressable
                      key={item.key}
                      onPress={() => router.push(item.href as never)}
                      accessibilityRole="link"
                      aria-current={on ? 'page' : undefined}
                      style={({ hovered }: { hovered?: boolean }) => [
                        s.item,
                        (on || hovered) && s.itemOn,
                      ]}
                      testID={`admin-nav-${item.key}`}
                    >
                      <MaterialCommunityIcons
                        name={item.icon}
                        size={17}
                        color={on ? AdminColors.accent : AdminColors.textDim}
                      />
                      <Text style={[s.itemText, on && s.itemTextOn]}>{item.label}</Text>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
          <View style={s.footer}>
            <Pressable
              onPress={() => router.replace('/')}
              style={s.item}
              accessibilityRole="link"
              testID="admin-nav-back-to-app"
            >
              <MaterialCommunityIcons name="arrow-left" size={17} color={AdminColors.textDim} />
              <Text style={s.itemText}>Back to the app</Text>
            </Pressable>
            <Text style={s.user} numberOfLines={1} testID="admin-user">
              {user?.email}
            </Text>
            <Text style={s.userSub}>Admin</Text>
          </View>
        </View>
        <ScrollView style={s.main} contentContainerStyle={s.content} testID="admin-content">
          {children}
        </ScrollView>
      </View>
    </ToastProvider>
  );
}

const s = StyleSheet.create({
  root: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: AdminColors.bg,
    fontFamily: AdminType.fontFamily,
  } as object,
  flex1: { flex: 1 },
  sidebar: {
    width: ADMIN_SIDEBAR_WIDTH,
    backgroundColor: AdminColors.surface,
    borderRightWidth: 1,
    borderRightColor: AdminColors.border,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  logo: {
    width: 28,
    height: 28,
    borderRadius: AdminRadius.sm,
    backgroundColor: AdminColors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: { ...AdminType.h2, color: AdminColors.text },
  nav: { paddingHorizontal: 10, paddingBottom: 12 },
  section: { marginBottom: 6 },
  sectionTitle: {
    ...AdminType.label,
    color: AdminColors.textDim,
    textTransform: 'uppercase',
    paddingHorizontal: 10,
    paddingTop: 14,
    paddingBottom: 6,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: AdminRadius.sm,
  },
  itemOn: { backgroundColor: AdminColors.accentSoft },
  itemText: { ...AdminType.body, color: AdminColors.textDim, fontWeight: '500' },
  itemTextOn: { color: AdminColors.accent, fontWeight: '600' },
  footer: { borderTopWidth: 1, borderTopColor: AdminColors.border, padding: 10, gap: 2 },
  user: {
    ...AdminType.body,
    color: AdminColors.text,
    fontWeight: '600',
    paddingHorizontal: 10,
    paddingTop: 8,
  },
  userSub: { ...AdminType.small, color: AdminColors.textDim, paddingHorizontal: 10 },
  main: { flex: 1 },
  content: { padding: 28, maxWidth: 1280, width: '100%' },
});
