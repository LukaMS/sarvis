// Creates (or resets) a confirmed email/password user on the local Supabase stack, for the e2e suite
// and manual checks (D-015 option a). Local stack only (P6.15, D-168): the npm script runs through
// scripts/local-stack.mjs, and `localAdminEnv` refuses any other PIPELINE_TARGET, so no test user is
// ever made on the hosted project. To make a real person an admin there, use `npm run admin:set-role`.
// Uses the stack's service-role key, so it is Node-only and never bundled.
//
//   npm run dev:test-user -- --email you+test@example.com --password '<8+ chars>' [--name 'Test User'] [--role admin]
//
// Idempotent: an existing user with that email gets the new password, is marked confirmed, and keeps
// its id (and so its profiles row). `--role` sets profiles.role; without it the role is left as it is.
import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { parseEnv, requireTarget } from '../pipeline/src/env.ts';

export interface TestUserOptions {
  email: string;
  password: string;
  displayName?: string;
  /** Sets profiles.role. Leave it out to keep the current role (new users get 'user'). */
  role?: TestUserRole;
}

export type TestUserRole = 'user' | 'admin';

/**
 * The local stack's URL and service-role key (P6.15, D-168). The pipeline's env module checks the
 * URL against the target, and any target but `local` is refused: test users and the e2e's admin
 * client never reach the hosted project.
 */
export function localAdminEnv(env: NodeJS.ProcessEnv = process.env): { url: string; key: string } {
  const parsed = parseEnv(env);
  requireTarget(parsed, 'local', 'Making test users');
  return { url: parsed.supabaseUrl, key: parsed.serviceRoleKey };
}

/** Creates the user, or resets an existing one. Returns the user's id. */
export async function ensureTestUser({
  email,
  password,
  displayName,
  role,
}: TestUserOptions): Promise<string> {
  if (password.length < 8) throw new Error('The password needs at least 8 characters.');
  const { url, key } = localAdminEnv();
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const id = await upsertAuthUser(client.auth.admin, email, password, displayName);
  if (role) {
    // Clients can't write profiles.role (column privileges); the service role can.
    const { error } = await client.from('profiles').update({ role }).eq('id', id);
    if (error) throw error;
  }
  return id;
}

export type Admin = ReturnType<typeof createClient>['auth']['admin'];

async function upsertAuthUser(
  admin: Admin,
  email: string,
  password: string,
  displayName: string | undefined,
): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const metadata = { display_name: displayName ?? normalized.split('@')[0] };

  const existing = await findUserByEmail(admin, normalized);
  if (existing) {
    const { error } = await admin.updateUserById(existing, {
      password,
      email_confirm: true,
      user_metadata: metadata,
    });
    if (error) throw error;
    return existing;
  }

  const { data, error } = await admin.createUser({
    email: normalized,
    password,
    email_confirm: true,
    user_metadata: metadata,
  });
  if (error) throw error;
  return data.user.id;
}

export async function findUserByEmail(admin: Admin, email: string): Promise<string | null> {
  const perPage = 200;
  for (let page = 1; ; page++) {
    const { data, error } = await admin.listUsers({ page, perPage });
    if (error) throw error;
    const match = data.users.find((u) => u.email?.toLowerCase() === email);
    if (match) return match.id;
    if (data.users.length < perPage) return null;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      password: { type: 'string' },
      name: { type: 'string' },
      role: { type: 'string' },
    },
  });
  const role = values.role;
  if (!values.email || !values.password || (role && role !== 'user' && role !== 'admin')) {
    console.error(
      'Usage: npm run dev:test-user -- --email <email> --password <password> [--name <name>] [--role user|admin]',
    );
    process.exit(1);
  }
  const id = await ensureTestUser({
    email: values.email,
    password: values.password,
    displayName: values.name,
    role: role as TestUserRole | undefined,
  });
  // The id, email and role only; never the password or key.
  console.log(
    `Test user ready on the local stack: ${values.email.trim().toLowerCase()} (${id})${role ? `, role ${role}` : ''}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
