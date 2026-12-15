// The model's answer for one category (P7.7). Sent as the JSON schema of the call (strict mode:
// every field required, no extra fields) and checked with zod on the way back.
//
// A citation carries the signal and the finding, not the stance: the stance is derived from them
// in code (`stanceOf`), so the model can't give a citation a stance its own signal contradicts, and
// the signal is kept so the rule can be re-run (RUBRIC §6.4, D-176).

import { z } from 'zod';

export const ANSWER_SCHEMA_NAME = 'category_score';

export const MAX_RATIONALE_CHARS = 1000;
export const MAX_QUOTE_CHARS = 300;
export const MAX_CITATIONS = 20;

export const CitationAnswerSchema = z.strictObject({
  /** The id from the evidence block's header, as given. */
  document: z.string().min(1).max(100),
  /** Copied word for word from that block's text. */
  quote: z.string().min(1).max(MAX_QUOTE_CHARS),
  signal: z.enum(['G', 'M', 'P', 'C']),
  finding: z.enum(['none', 'lesser', 'serious']),
});
export type CitationAnswer = z.infer<typeof CitationAnswerSchema>;

export const CategoryAnswerSchema = z.strictObject({
  rating: z.enum(['Good', 'Mixed', 'Poor', 'not_enough_evidence']),
  /** Cites by number: [1] is the first citation. "Not enough evidence" says what was looked for. */
  rationale: z.string().min(1).max(MAX_RATIONALE_CHARS),
  citations: z.array(CitationAnswerSchema).max(MAX_CITATIONS),
});
export type CategoryAnswer = z.infer<typeof CategoryAnswerSchema>;
