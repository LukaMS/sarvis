// npm run db:types [-- --check]: the TypeScript types of the public schema, generated from the
// local Supabase stack (the migration files replayed by `supabase db reset --local`), so they
// describe the files rather than whatever dev holds (P5B.3).
//
// The generator is postgres-meta, run in a container on the stack's network, pinned to the version
// whose output matches the dev MCP's `generate_typescript_types` (the CLI's own `gen types` bundles
// an older one that formats differently). --check fails if the file differs; CI runs it.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { projectId } from './local-stack-env.mjs';
import { holdStack } from './stack-lock.mjs';

// The Supabase CLI's own registry variable. In CI setup-cli sets it to ghcr.io, because public.ecr.aws
// refuses anonymous pulls once a runner's IP has used up its data limit (P7.38). Same image on both.
const REGISTRY = process.env.SUPABASE_INTERNAL_IMAGE_REGISTRY || 'public.ecr.aws';
const PG_META_IMAGE = `${REGISTRY}/supabase/postgres-meta:v1.1.1`;
// Written into the types' __InternalSupabase block; dev's PostgREST version.
const POSTGREST_VERSION = '14.18';

const root = join(import.meta.dirname, '..');
const typesFile = join(root, 'packages', 'core', 'src', 'db', 'database.types.ts');
const check = process.argv.includes('--check');

// Another folder may be using the stack, and its schema may differ (scripts/stack-lock.mjs).
await holdStack();

const project = projectId();
const db = `supabase_db_${project}`;

const res = spawnSync(
  'docker',
  [
    'run',
    '--rm',
    '--network',
    `supabase_network_${project}`,
    '-e',
    `PG_META_DB_URL=postgresql://postgres:postgres@${db}:5432/postgres`,
    '-e',
    'PG_META_GENERATE_TYPES=typescript',
    '-e',
    'PG_META_GENERATE_TYPES_INCLUDED_SCHEMAS=public',
    '-e',
    'PG_META_GENERATE_TYPES_DETECT_ONE_TO_ONE_RELATIONSHIPS=true',
    '-e',
    `PG_META_POSTGREST_VERSION=${POSTGREST_VERSION}`,
    PG_META_IMAGE,
    'node',
    'dist/server/server.js',
  ],
  // Git Bash would rewrite the container path into a Windows one.
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, MSYS_NO_PATHCONV: '1' } },
);
if (res.error) throw res.error;
if (res.status !== 0 || !res.stdout.startsWith('export type Json')) {
  console.error(
    `Type generation failed. Is the local stack running (\`supabase start\`)?\n${res.stderr.trim()}`,
  );
  process.exit(1);
}
const generated = res.stdout;

if (!check) {
  writeFileSync(typesFile, generated);
  console.log(`Wrote ${typesFile} from the local database.`);
  process.exit(0);
}

const committed = readFileSync(typesFile, 'utf8').replace(/\r\n/g, '\n');
if (committed === generated) {
  console.log('database.types.ts matches the schema the migrations build.');
  process.exit(0);
}
const a = committed.split('\n');
const b = generated.split('\n');
let line = 0;
while (line < a.length && a[line] === b[line]) line++;
console.error(
  `database.types.ts differs from the schema the migrations build, first at line ${line + 1}:\n` +
    `  committed: ${a[line] ?? '(end of file)'}\n  generated: ${b[line] ?? '(end of file)'}\n` +
    'Run `node scripts/local-stack.mjs --fresh npm run db:types` and commit the result.',
);
process.exit(1);
