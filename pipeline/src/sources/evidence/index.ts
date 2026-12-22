// The evidence sources (Phase 7): documents about companies, with the passages the scorer reads
// (`company_evidence`, D-186). Each source gets its own file or folder here and one line in the list;
// its key is its `sources.key`. SOURCES.md §8.8 has the build order, and the rows exist since P7.33.
//
// Shared by all of them: companies.ts (whose evidence), text.ts (passages), signals.ts (the rubric's
// tables), sec.ts (whose SEC filings), xlsx.ts (a register's workbook), pdf.ts (a report's pages) and
// stored.ts (what is stored already). catalog.ts is the job for what the catalog holds.
import { type SourceFactory, registerSource } from '../registry.ts';
import { CB_KEY, createCompetitionBureauSource } from './competition-bureau/index.ts';
import { S211_KEY, createS211Source } from './s211-reports/index.ts';
import { SBTI_KEY, createSbtiSource } from './sbti/index.ts';
import { SEC_10K_KEY, createSec10kSource } from './sec-10k/index.ts';
import { SEC_XBRL_KEY, createSecXbrlSource } from './sec-xbrl/index.ts';
import { LDA_KEY, createLdaSource } from './us-lda/index.ts';
import { WBA_KEY, createWbaSource } from './wba/index.ts';

export const EVIDENCE_SOURCES: Readonly<Record<string, SourceFactory>> = {
  [WBA_KEY]: () => createWbaSource(),
  [SEC_XBRL_KEY]: () => createSecXbrlSource(),
  [SEC_10K_KEY]: () => createSec10kSource(),
  [SBTI_KEY]: () => createSbtiSource(),
  [CB_KEY]: () => createCompetitionBureauSource(),
  [S211_KEY]: () => createS211Source(),
  [LDA_KEY]: () => createLdaSource(),
};

/** Called by registerAllSources(). */
export function registerEvidenceSources(): void {
  for (const [key, factory] of Object.entries(EVIDENCE_SOURCES)) registerSource(key, factory);
}
