// Web hover state for a Pressable. react-native-web sets `hovered`, but RN's typings don't declare
// it (the Expo-generated typings that do are gitignored, so a clean checkout fails typecheck).
import type { PressableStateCallbackType } from 'react-native';

export function isHovered(state: PressableStateCallbackType): boolean {
  return (state as PressableStateCallbackType & { hovered?: boolean }).hovered === true;
}
