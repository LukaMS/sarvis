// The evidence sources (Phase 7): documents about companies, with the passages the scorer reads
// (`company_evidence`, D-186). Each source gets its own file or folder here and one line in the list;
// its key is its `sources.key`. SOURCES.md §8.8 has the build order, and the rows exist since P7.33.
//
// Shared by all of them: companies.ts (whose evidence), text.ts (passages), signals.ts (the rubric's
// tables), sec.ts (whose SEC filings) and stored.ts (what is stored already). catalog.ts is the job for what the catalog holds.
import { type SourceFactory, registerSource } from '../registry.ts';
import { SEC_10K_KEY, createSec10kSource } from './sec-10k/index.ts';
import { SEC_XBRL_KEY, createSecXbrlSource } from './sec-xbrl/index.ts';
import { WBA_KEY, createWbaSource } from './wba/index.ts';

export const EVIDENCE_SOURCES: Readonly<Record<string, SourceFactory>> = {
  [WBA_KEY]: () => createWbaSource(),
  [SEC_XBRL_KEY]: () => createSecXbrlSource(),
  [SEC_10K_KEY]: () => createSec10kSource(),
};

/** Called by registerAllSources(). */
export function registerEvidenceSources(): void {
  for (const [key, factory] of Object.entries(EVIDENCE_SOURCES)) registerSource(key, factory);
}
