// Edge function `ai-selftest` (P7.1, D-171): a self-test of the shared OpenRouter module in the Supabase
// edge runtime. Local only, never deployed (`fn:deploy` names `off-lookup` alone):
//   supabase functions serve ai-selftest --no-verify-jwt   then   curl http://127.0.0.1:56321/functions/v1/ai-selftest
// Answers 200 with the self-test rows when they equal selftest.expected.json, 500 otherwise.
import { selfTestReport } from './report.ts';

Deno.serve(async () => {
  const report = await selfTestReport();
  return new Response(JSON.stringify(report), {
    status: report.match ? 200 : 500,
    headers: { 'Content-Type': 'application/json' },
  });
});
