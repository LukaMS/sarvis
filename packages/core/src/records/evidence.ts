// Company evidence records (P7.16, D-186): a stored document as evidence for one company in one rubric
// category, with the few passages the scorer reads and a citation's quote is checked against. The
// document itself is a `document` record in an earlier batch. Limits mirror `company_evidence`.

import { z } from 'zod';

import { RATED_CATEGORIES } from '../scoring/types.ts';
import { HttpUrlSchema, provenanceShape, SlugSchema, textField } from './common.ts';

export const EVIDENCE_ORIGINS = ['independent', 'company'] as const;
export const EVIDENCE_SIGNALS = ['G', 'M', 'P', 'C'] as const;
export const EVIDENCE_FINDINGS = ['lesser', 'serious'] as const;
export const EVIDENCE_MAX_PASSAGES = 5;
/** All passages of a row together. */
export const EVIDENCE_MAX_CHARS = 4000;

export const CompanyEvidenceRecordSchema = z
  .strictObject({
    /** `documents.url_normalized` of the document. */
    document_url_normalized: HttpUrlSchema,
    /** The company the document is about: a subsidiary's evidence names the subsidiary. */
    company_slug: SlugSchema,
    category: z.enum(RATED_CATEGORIES),
    /** RUBRIC §1. `company`: anything the company wrote, filed about itself or paid for. */
    origin: z.enum(EVIDENCE_ORIGINS),
    /** The source it counts as, once per category: one benchmark, one dataset, one regulator matter. */
    counted_as: textField(100),
    /** From the rubric's tables, for structured evidence. Null when the model classifies the text. */
    signal: z.enum(EVIDENCE_SIGNALS).nullish(),
    /** What a person who read the document found it to be (RUBRIC §1). Never beside a signal. */
    finding: z.enum(EVIDENCE_FINDINGS).nullish(),
    /** Copied word for word from the stored response. */
    passages: z.array(z.string().min(1)).min(1).max(EVIDENCE_MAX_PASSAGES),
    /** The key that joined the source's record to the company, with its value. */
    matched_on: textField(300),
    ...provenanceShape,
  })
  .refine((r) => r.passages.join('').length <= EVIDENCE_MAX_CHARS, {
    message: `Passages are at most ${EVIDENCE_MAX_CHARS} characters together`,
    path: ['passages'],
  })
  .refine((r) => r.finding == null || r.signal == null, {
    message: 'A finding has no signal beside it',
    path: ['finding'],
  })
  .refine((r) => ['import', 'api', 'manual', 'derived'].includes(r.method), {
    message: 'Evidence is linked by code or a person, not by a model',
    path: ['method'],
  });
export type CompanyEvidenceRecord = z.infer<typeof CompanyEvidenceRecordSchema>;
