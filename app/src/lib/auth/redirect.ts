// Auth email links (sign-up confirmation, password reset) come back to the app as a URL. With the PKCE
// flow (D-028, amended in P1.18) a good link carries `?code=<uuid>` (plus `sb_flow_id`), and a used or
// expired one carries `error` / `error_description`. Pure parsing, so it's unit tested.

/** Result of reading an auth link. `tokens` is an implicit-flow link, which the app refuses (P1.18). */
export type AuthRedirect =
  | { kind: 'code'; code: string; flowId: string | null }
  | { kind: 'error'; errorDescription: string }
  | { kind: 'tokens' };

function params(url: string): URLSearchParams {
  const hashAt = url.indexOf('#');
  const queryAt = url.indexOf('?');
  const merged = new URLSearchParams();
  // PKCE results and errors arrive in the query; implicit-flow results and errors in the fragment.
  if (queryAt !== -1 && (hashAt === -1 || queryAt < hashAt)) {
    const end = hashAt === -1 ? url.length : hashAt;
    new URLSearchParams(url.slice(queryAt + 1, end)).forEach((v, k) => merged.set(k, v));
  }
  if (hashAt !== -1) {
    new URLSearchParams(url.slice(hashAt + 1)).forEach((v, k) => merged.set(k, v));
  }
  return merged;
}

// Supabase's auth codes are UUIDs. Requiring the shape keeps an app route's own `?code=` (a barcode,
// say) from being mistaken for an auth link.
const AUTH_CODE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns the auth result carried by `url`, or null when it isn't an auth email link. */
export function parseAuthRedirect(url: string | null | undefined): AuthRedirect | null {
  if (!url) return null;
  const p = params(url);
  // A bare `error=` is not enough: an app route may carry one of its own. Supabase always sends
  // `error_code` or `error_description` with a failed link.
  const description = p.get('error_description');
  const errorCode = p.get('error_code');
  if (description || errorCode) {
    return { kind: 'error', errorDescription: description ?? p.get('error') ?? errorCode ?? '' };
  }
  const code = p.get('code');
  if (code && AUTH_CODE.test(code)) {
    return { kind: 'code', code, flowId: p.get('sb_flow_id') };
  }
  if (p.get('access_token') || p.get('refresh_token')) return { kind: 'tokens' };
  return null;
}
