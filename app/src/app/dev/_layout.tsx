// The dev routes (/dev/gallery, /dev/error-boundary) exist only in development. In a production build
// every one of them shows the not-found screen (review L-2).
import { Slot } from 'expo-router';

import NotFound from '../+not-found';

export default function DevLayout() {
  if (!__DEV__) return <NotFound />;
  return <Slot />;
}
