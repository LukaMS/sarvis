// The mock transport (D-009, P7.1): returns canned responses and sends nothing. The only mode allowed in
// unit tests, e2e and CI. It records each request's URL and body (never its headers, which hold the key).
import type { AiHttpRequest, AiHttpResponse, AiTransport } from './types.ts';

/** A canned reply: the model's message content, or a whole HTTP response. */
export type MockReply = string | { status: number; bodyText: string };

export type MockTransport = AiTransport & {
  readonly requests: { url: string; body: unknown }[];
};

/** A chat completion body in OpenRouter's shape, holding `content` as the model's message. */
export function mockCompletion(
  content: string,
  usage: { prompt_tokens: number; completion_tokens: number } = {
    prompt_tokens: 42,
    completion_tokens: 17,
  },
): string {
  return JSON.stringify({
    id: 'gen-mock',
    model: 'mock/model',
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
    usage: { ...usage, total_tokens: usage.prompt_tokens + usage.completion_tokens, cost: 0 },
  });
}

/** Replies in order; the last reply repeats once the list is used up. */
export function mockTransport(replies: MockReply | MockReply[]): MockTransport {
  const queue = Array.isArray(replies) ? replies : [replies];
  if (queue.length === 0) throw new Error('mockTransport needs at least one reply');
  const requests: { url: string; body: unknown }[] = [];
  return {
    mock: true,
    requests,
    async send(request: AiHttpRequest): Promise<AiHttpResponse> {
      requests.push({ url: request.url, body: JSON.parse(request.body) });
      const reply = queue[Math.min(requests.length - 1, queue.length - 1)]!;
      return typeof reply === 'string' ? { status: 200, bodyText: mockCompletion(reply) } : reply;
    },
  };
}
