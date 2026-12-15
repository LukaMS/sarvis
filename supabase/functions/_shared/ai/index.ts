// The one OpenRouter module (D-009). Imported unchanged by Deno edge functions and the Node pipeline
// (proven in P7.1, D-171). See README.md for the API facts it relies on.
export { buildRequestBody, callAi, fetchTransport, OPENROUTER_CHAT_URL } from './call.ts';
export { mockCompletion, mockTransport } from './mock.ts';
export type { MockReply, MockTransport } from './mock.ts';
export type * from './types.ts';
