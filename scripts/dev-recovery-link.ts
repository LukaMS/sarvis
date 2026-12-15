// Prints a password-reset link for a user on the local Supabase stack, without sending an email (P1.15).
// Uses the stack's service-role key, so it is Node-only and never bundled; any target but the local
// stack is refused (P6.15, D-168).
//
// Since P1.18 the app only accepts PKCE links, which only the device that asked for the reset can
// redeem. This admin link is an implicit-flow link (tokens in the fragment), so the app refuses it with
// "That link is out of date"; e2e uses it to check exactly that. `recoverySessionJson` gives e2e a real
// session for a user, to answer the stubbed code exchange (D-028).
//
//   npm run dev:recovery-link -- --email you+test@example.com [--redirect exp://127.0.0.1:8081/--/]
//
// --redirect defaults to the web dev server. It must be in the local stack's allowed redirect URLs (supabase/config.toml), or
// Supabase falls back to the Site URL. The link signs its holder in once, within an hour: treat it like
// a password and only use it for local test users.
import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { localAdminEnv } from './dev-create-test-user.ts';

export const DEFAULT_REDIRECT = 'http://localhost:8081/';

export async function generateRecoveryLink(
  email: string,
  redirectTo: string = DEFAULT_REDIRECT,
): Promise<string> {
  const { url, key } = localAdminEnv();
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.admin.generateLink({
    type: 'recovery',
    email: email.trim().toLowerCase(),
    options: { redirectTo },
  });
  if (error) throw error;
  return data.properties.action_link;
}

/**
 * A real session for `email`, as the auth server's JSON answer to a code exchange. Redeems a fresh
 * recovery token server-side, so it signs nobody in anywhere else. e2e only.
 */
export async function recoverySessionJson(email: string): Promise<string> {
  const { url, key } = localAdminEnv();
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await client.auth.admin.generateLink({
    type: 'recovery',
    email: email.trim().toLowerCase(),
  });
  if (error) throw error;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!anonKey) throw new Error('EXPO_PUBLIC_SUPABASE_ANON_KEY must be set in the repo-root .env.');
  const res = await fetch(`${url}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'recovery', token_hash: data.properties.hashed_token }),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`verify failed: ${res.status} ${body.slice(0, 200)}`);
  return body;
}

async function main() {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, redirect: { type: 'string' } },
  });
  if (!values.email) {
    console.error('Usage: npm run dev:recovery-link -- --email <email> [--redirect <url>]');
    process.exit(1);
  }
  console.log(await generateRecoveryLink(values.email, values.redirect));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
