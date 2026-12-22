// The scorer without a model (P7.18): `job score-companies --mock`, its unit tests and its local-stack
// check. It reads the evidence blocks out of the prompt and answers as a careful model would: one
// citation per document, quoted from its text, with the header's signal (M where it has none) or its finding. Its
// ratings mean nothing; it exists so everything after the call runs on answers of the real shape.
import { ANSWER_SCHEMA_NAME, type CategoryAnswer, MAX_CITATIONS } from '@sarvis/core';

import { mockCompletion } from '../../../supabase/functions/_shared/ai/mock.ts';
import type { AiTransport } from '../../../supabase/functions/_shared/ai/types.ts';

const BLOCK = /<<<EVIDENCE \d+ id="([^"]+)"([^>]*)>>>\n([\s\S]*?)\n<<<END EVIDENCE/g;
const MOCK_QUOTE_CHARS = 120;

/** What the mock answers to a scoring prompt. */
export function mockAnswer(prompt: string): CategoryAnswer {
  const citations = [...prompt.matchAll(BLOCK)]
    .slice(0, MAX_CITATIONS)
    .map(([, document, header, body]) => {
      const finding = /finding="(lesser|serious)"/.exec(header!)?.[1] ?? 'none';
      const signal = finding !== 'none' ? 'P' : (/signal="([GMPC])"/.exec(header!)?.[1] ?? 'M');
      // The text starts after the blank line under the title and address; its first line is one passage.
      const text = body!.slice(body!.indexOf('\n\n') + 2).split('\n')[0]!;
      return {
        document: document!,
        quote: text.slice(0, MOCK_QUOTE_CHARS),
        signal: signal as CategoryAnswer['citations'][number]['signal'],
        finding: finding as CategoryAnswer['citations'][number]['finding'],
      };
    });
  const count = (s: string) => citations.filter((c) => c.signal === s).length;
  const [g, m, p] = [count('G'), count('M'), count('P')];
  return {
    // The rule, on one source per citation. Where that is wrong, the job asks for the wording again.
    rating: g > 0 && p === 0 && g >= m ? 'Good' : p > 0 && g === 0 && p >= m ? 'Poor' : 'Mixed',
    rationale: `Mock answer, no model was asked ${citations.map((_, i) => `[${i + 1}]`).join(' ')}`,
    citations,
  };
}

export function mockScorer(): AiTransport {
  return {
    mock: true,
    async send(request) {
      const body = JSON.parse(request.body) as {
        messages: { content: string }[];
        response_format: { json_schema: { name: string } };
      };
      if (body.response_format.json_schema.name !== ANSWER_SCHEMA_NAME) {
        throw new Error('mockScorer answers scoring calls only.');
      }
      return {
        status: 200,
        bodyText: mockCompletion(JSON.stringify(mockAnswer(body.messages[1]!.content))),
      };
    },
  };
}
