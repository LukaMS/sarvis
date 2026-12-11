// Toasts: `useToast().show('Saved', 'accent')` from any admin page under AdminShell.
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  AdminColors,
  AdminRadius,
  AdminShadow,
  AdminTones,
  AdminType,
  type AdminTone,
} from '../../theme/admin';

type ToastItem = { id: number; message: string; tone: AdminTone };
type ToastApi = { show: (message: string, tone?: AdminTone) => void };

const ToastContext = createContext<ToastApi>({ show: () => {} });
export const useToast = () => useContext(ToastContext);

const DURATION_MS = 4000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(0);
  const show = useCallback((message: string, tone: AdminTone = 'neutral') => {
    const id = next.current++;
    setItems((xs) => [...xs, { id, message, tone }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), DURATION_MS);
  }, []);
  const api = useMemo(() => ({ show }), [show]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <View style={s.stack} pointerEvents="none" testID="admin-toasts">
        {items.map((t) => (
          <View
            key={t.id}
            style={[s.toast, { borderLeftColor: AdminTones[t.tone].fg }]}
            role="status"
            testID="admin-toast"
          >
            <Text style={s.text}>{t.message}</Text>
          </View>
        ))}
      </View>
    </ToastContext.Provider>
  );
}

const s = StyleSheet.create({
  stack: { position: 'fixed', right: 20, bottom: 20, gap: 8, zIndex: 200 } as object,
  toast: {
    backgroundColor: AdminColors.surface,
    borderRadius: AdminRadius.md,
    borderLeftWidth: 4,
    borderWidth: 1,
    borderColor: AdminColors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    boxShadow: AdminShadow.md,
  } as object,
  text: { ...AdminType.body, color: AdminColors.text },
});
