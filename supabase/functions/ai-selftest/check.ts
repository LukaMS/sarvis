// The same self-test without the edge runtime (P7.1, D-171), from the repo root:
//   npx --yes deno@2 run --no-lock --config supabase/functions/ai-selftest/deno.json supabase/functions/ai-selftest/check.ts
// Prints the canonical rows and exits 1 when they differ from selftest.expected.json.
import { selfTestReport } from './report.ts';

const report = await selfTestReport();
console.log(report.actual);
console.log(`${report.runtime}: ${report.statuses.join(', ')}`);
console.log(report.match ? 'MATCH selftest.expected.json' : 'MISMATCH selftest.expected.json');
if (!report.match) Deno.exit(1);
