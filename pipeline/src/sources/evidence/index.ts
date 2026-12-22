// The evidence sources (Phase 7): documents about companies, with the passages the scorer reads
// (`company_evidence`, D-186). Each source gets its own file or folder here and one line in the list;
// its key is its `sources.key`. SOURCES.md §8.8 has the build order, and the rows exist since P7.33.
import { type SourceFactory, registerSource } from '../registry.ts';

export const EVIDENCE_SOURCES: Readonly<Record<string, SourceFactory>> = {};

/** Called by registerAllSources(). */
export function registerEvidenceSources(): void {
  for (const [key, factory] of Object.entries(EVIDENCE_SOURCES)) registerSource(key, factory);
}
