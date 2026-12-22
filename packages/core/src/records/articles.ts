// Article candidate records (P7.33, D-186): an article found for a company, before the tagging job
// decides whether it is about it. The article itself is a `document` record in an earlier batch.

import { z } from 'zod';

import { HttpUrlSchema, provenanceShape, SlugSchema } from './common.ts';

export const ArticleCandidateRecordSchema = z
  .strictObject({
    /** `documents.url_normalized` of the article. */
    document_url_normalized: HttpUrlSchema,
    company_slug: SlugSchema,
    ...provenanceShape,
  })
  .refine((r) => ['import', 'api', 'manual', 'derived'].includes(r.method), {
    message: 'A candidate is found, not made by a model',
    path: ['method'],
  });
export type ArticleCandidateRecord = z.infer<typeof ArticleCandidateRecordSchema>;
