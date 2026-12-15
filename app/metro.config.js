// Expo's default Metro config, with one change (P6.14, D-167): the transform cache is keyed on the
// Supabase project the app is built for. `expo export` inlines EXPO_PUBLIC_SUPABASE_URL and _ANON_KEY into
// the bundle, but Metro's cache key doesn't include them, so an export for the local stack (the e2e) reused
// a module built earlier for the dev project, and the reverse could happen too.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

config.cacheVersion = [
  config.cacheVersion,
  process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
].join('|');

module.exports = config;
