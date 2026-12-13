// `npm run e2e`: the app specs with 4 workers, then the admin specs one file at a time (D-137). The admin
// project runs even when the app project fails, so one flaky app spec doesn't hide the admin results
// (P5.20); the exit code is 1 if either project failed. Extra arguments go to both runs. With spec files
// named, a project that has none of them passes instead of failing with "No tests found" (P5B.1).
import { spawnSync } from 'node:child_process';

const extra = process.argv.slice(2);
if (extra.length > 0) extra.push('--pass-with-no-tests');
const runs = [['--project=mobile-web'], ['--project=admin', '--workers=1']];

const failed = [];
for (const args of runs) {
  const result = spawnSync('npx', ['playwright', 'test', ...args, ...extra], {
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) failed.push(args[0].replace('--project=', ''));
}

if (failed.length > 0) {
  console.error(`\ne2e failed in: ${failed.join(', ')}`);
  process.exit(1);
}
