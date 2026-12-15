// Sets a real person's role on the hosted project (P6.15, D-168): the one way to make an admin there,
// now that test users live on the local stack only (`npm run dev:test-user`). The person signs up in
// the app first; this never creates a user or sets a password. PIPELINE_TARGET must be `dev` (the
// hosted project, from the repo-root .env), and the pipeline's env module checks its URL.
//
//   npm run admin:set-role -- --email <email> --role admin|user
//
// Prints the user's id and the new role; never a key. Idempotent.
import { createClient } from '@supabase/supabase-js';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { parseEnv, requireTarget } from '../pipeline/src/env.ts';
import { findUserByEmail, type TestUserRole } from './dev-create-test-user.ts';

const USAGE = 'Usage: npm run admin:set-role -- --email <email> --role admin|user';

/** Sets profiles.role for the user with `email` on the hosted project. Returns the user's id. */
export async function setHostedRole(
  email: string,
  role: TestUserRole,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const parsed = parseEnv(env);
  requireTarget(parsed, 'dev', 'admin:set-role');
  const client = createClient(parsed.supabaseUrl, parsed.serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const id = await findUserByEmail(client.auth.admin, email.trim().toLowerCase());
  if (!id) throw new Error('No user with that email. They sign up in the app first.');
  // Clients can't write profiles.role (column privileges); the service role can.
  const { data, error } = await client
    .from('profiles')
    .update({ role })
    .eq('id', id)
    .select('id, role');
  if (error) throw error;
  if (data.length !== 1) throw new Error(`No profiles row for user ${id}.`);
  return id;
}

async function main() {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, role: { type: 'string' } },
  });
  const role = values.role;
  if (!values.email || (role !== 'user' && role !== 'admin')) {
    console.error(USAGE);
    process.exit(1);
  }
  const id = await setHostedRole(values.email, role);
  console.log(`Hosted project: user ${id} now has role ${role}.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
