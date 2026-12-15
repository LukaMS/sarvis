// The Deno half of the two-runtime proof (P7.1, D-171): runs the shared module's mock self-test and
// compares it with selftest.expected.json, which the Node half (pipeline/src/ai/shared-module.test.ts)
// compares with too. Mock transport only: no key, no network.
import expected from '../_shared/ai/selftest.expected.json' with { type: 'json' };
import { canonicalJson, runSelfTest } from '../_shared/ai/selftest.ts';

export async function selfTestReport() {
  const actual = canonicalJson(await runSelfTest());
  const match = actual === canonicalJson(expected);
  return {
    runtime: `deno ${Deno.version.deno}`,
    match,
    statuses: (JSON.parse(actual) as { name: string; status: string }[]).map(
      (r) => `${r.name}=${r.status}`,
    ),
    actual,
  };
}
