// `npm run e2e`: exports the web app once (P5B.2), then runs the app specs with 4 workers and the admin
// specs one file at a time (D-137), both against the export on port 8082. The `dev` project (specs for
// routes that exist only in a dev build, e.g. /dev/gallery) runs against Metro. Every project runs even
// when an earlier one failed, so one flaky spec doesn't hide the other results (P5.20); the exit code is 1
// if any failed. Extra arguments go to every run; with spec files named, a project that has none of them
// passes instead of failing with "No tests found" (P5B.1).
// E2E_METRO=1 runs every project against Metro instead of the export (to debug one spec).
import { spawnSync } from 'node:child_process';

const extra = process.argv.slice(2);
if (extra.length > 0) extra.push('--pass-with-no-tests');
const shell = process.platform === 'win32';
const allMetro = !!process.env.E2E_METRO;

if (!allMetro) {
  // The repo-root .env holds the Supabase URL and anon key that Expo inlines into the bundle.
  const exported = spawnSync(
    process.execPath,
    [
      '--env-file-if-exists=../.env',
      '../node_modules/expo/bin/cli',
      'export',
      '-p',
      'web',
      '--output-dir',
      '../.e2e-dist',
    ],
    { cwd: 'app', stdio: 'inherit', env: { ...process.env, EXPO_NO_TELEMETRY: '1' } },
  );
  if (exported.status !== 0) {
    console.error('\nweb export failed');
    process.exit(1);
  }
}

const runs = [
  { args: ['--project=mobile-web'] },
  { args: ['--project=admin', '--workers=1'] },
  { args: ['--project=dev', '--workers=2'], metro: true },
];

const failed = [];
for (const { args, metro } of runs) {
  const result = spawnSync('npx', ['playwright', 'test', ...args, ...extra], {
    stdio: 'inherit',
    shell,
    env: metro ? { ...process.env, E2E_METRO: '1' } : process.env,
  });
  if (result.status !== 0) failed.push(args[0].replace('--project=', ''));
}

if (failed.length > 0) {
  console.error(`\ne2e failed in: ${failed.join(', ')}`);
  process.exit(1);
}
