// npm run test:sql [-- <file.sql> ...]: runs supabase/tests/*.sql on the local Supabase stack
// (`supabase start`, then `supabase db reset --local` for a clean replay of the migrations) and
// fails if any check row has ok = false (P5B.3).
//
// Each file is one transaction that ends in `rollback` and whose only top-level select lists its
// checks as (n, check_name, ok, detail). psql runs inside the stack's database container, so
// neither psql nor a Postgres driver is needed on the host.
//
// Waits while another folder uses the stack (scripts/stack-lock.mjs). To test this folder's migrations:
// `node scripts/local-stack.mjs --fresh npm run test:sql`.
//
// A check whose name contains "[dev-data]" needs dev's data volume (a timing on the real catalog,
// a count of real rows). It runs on dev, and is reported as skipped here.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { projectId } from './local-stack-env.mjs';
import { holdStack } from './stack-lock.mjs';

const root = join(import.meta.dirname, '..');
const testsDir = join(root, 'supabase', 'tests');
const DEV_DATA = '[dev-data]';

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and newlines. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let started = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
      } else {
        field += c;
      }
      continue;
    }
    if (c === '"') {
      quoted = true;
      started = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
      started = true;
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      if (started || field !== '') {
        row.push(field);
        rows.push(row);
      }
      row = [];
      field = '';
      started = false;
    } else {
      field += c;
      started = true;
    }
  }
  if (started || field !== '') {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function runFile(container, file) {
  const sql = readFileSync(file, 'utf8');
  const started = Date.now();
  const res = spawnSync(
    'docker',
    [
      'exec',
      '-i',
      container,
      'psql',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-X',
      '-q',
      '-t',
      '--csv',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const seconds = (Date.now() - started) / 1000;
  if (res.error) throw res.error;
  if (res.status !== 0) {
    return { error: (res.stderr || res.stdout || `psql exited ${res.status}`).trim(), seconds };
  }
  const rows = parseCsv(res.stdout).filter((r) => r.length === 4);
  return { rows, seconds };
}

await holdStack();

const args = process.argv.slice(2);
const files = (
  args.length > 0
    ? args.map((a) => (a.includes('/') || a.includes('\\') ? a : join(testsDir, a)))
    : readdirSync(testsDir)
        .filter((f) => f.endsWith('.sql'))
        .sort()
        .map((f) => join(testsDir, f))
).map((f) => (f.endsWith('.sql') ? f : `${f}.sql`));

const container = `supabase_db_${projectId()}`;
const ping = spawnSync('docker', ['exec', container, 'pg_isready', '-U', 'postgres'], {
  encoding: 'utf8',
});
if (ping.status !== 0) {
  console.error(
    `The local database (${container}) isn't running. Start it with \`supabase start\`, then ` +
      '`supabase db reset --local` for a clean replay of the migrations.',
  );
  process.exit(1);
}

let failedFiles = 0;
let passed = 0;
let failed = 0;
let skipped = 0;
const totalStart = Date.now();
for (const file of files) {
  const name = basename(file);
  const result = runFile(container, file);
  if (result.error) {
    failedFiles++;
    console.log(`FAIL ${name}: ${result.error.split('\n').slice(0, 6).join('\n  ')}`);
    continue;
  }
  if (result.rows.length === 0) {
    failedFiles++;
    console.log(
      `FAIL ${name}: no check rows (expected the last select to list n, check_name, ok, detail)`,
    );
    continue;
  }
  let filePassed = 0;
  let fileSkipped = 0;
  const failures = [];
  for (const [n, check, ok, detail] of result.rows) {
    if (check.includes(DEV_DATA)) {
      fileSkipped++;
    } else if (ok === 't') {
      filePassed++;
    } else {
      failures.push(`  #${n} ${check}${detail ? ` (${detail.slice(0, 200)})` : ''}`);
    }
  }
  passed += filePassed;
  skipped += fileSkipped;
  failed += failures.length;
  if (failures.length > 0) failedFiles++;
  const skippedNote = fileSkipped > 0 ? `, ${fileSkipped} skipped (dev data)` : '';
  console.log(
    `${failures.length > 0 ? 'FAIL' : 'ok  '} ${name}: ${filePassed}/${filePassed + failures.length}` +
      `${skippedNote} (${result.seconds.toFixed(1)} s)`,
  );
  for (const line of failures) console.log(line);
}
const total = ((Date.now() - totalStart) / 1000).toFixed(1);
console.log(
  `\n${files.length} files, ${passed} checks passed, ${failed} failed, ${skipped} skipped; ` +
    `${failedFiles} file(s) failed (${total} s)`,
);
process.exit(failedFiles > 0 ? 1 : 0);
