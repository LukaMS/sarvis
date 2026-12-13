// Who is asking for an on-scan OFF lookup (P5B.10, D-148): the key `off_lookup_claim` counts a
// caller's budget under. A signed-in user is counted by account; a guest by client address (an
// IPv6 address by its /64, which one subscriber usually holds whole). The key is an HMAC of
// either, so `off_lookup_calls` holds no address or user id, and its rows go after a day.
//
// Platform-neutral (Web Crypto): the edge function (Deno) and the tests (Node) both use it.

/**
 * The client address Supabase's gateway sets. `x-forwarded-for` is not used: the gateway passes a
 * caller's own value through unchanged (measured 2026-12-13), while Cloudflare overwrites
 * `cf-connecting-ip` and the gateway overwrites `x-real-ip`.
 */
export function clientAddress(headers: Headers): string | null {
  for (const name of ['cf-connecting-ip', 'x-real-ip']) {
    const v = headers.get(name)?.trim();
    if (v && v.length <= 64 && /^[0-9a-fA-F.:]+$/.test(v)) return v;
  }
  return null;
}

/** The address a budget is kept for: IPv4 as is, IPv6 as its first four groups (the /64). */
export function addressBucket(address: string): string {
  const a = address.trim().toLowerCase();
  if (!a.includes(':')) return a;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
  if (mapped?.[1]) return mapped[1];
  const [head = '', tail] = a.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const groups =
    tail === undefined
      ? left
      : [
          ...left,
          ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'),
          ...right,
        ];
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/** `user:` or `ip:` and 32 hex digits of HMAC-SHA256(secret, kind:id). */
export async function callerKey(kind: 'user' | 'ip', id: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`${kind}:${id}`)));
  const hex = Array.from(mac.slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${kind}:${hex}`;
}

/** The `sub` of a JWT's payload, unverified: only a hint that the token may be a user's. */
export function jwtSubject(token: string): string | null {
  const part = token.split('.')[1];
  if (!part) return null;
  try {
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '='))) as {
      sub?: unknown;
    };
    return typeof payload.sub === 'string' && payload.sub !== '' ? payload.sub : null;
  } catch {
    return null;
  }
}
