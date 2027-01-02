// The one place every source is registered (ported from legacy providers/register.ts). Call
// registerAllSources() once at start-up, before resolving a source. Adding a source = implement it,
// then add one line here. An evidence source (Phase 7) goes in evidence/index.ts instead.
import { CC_KEY, createCorpCanadaSource } from './corp-canada/index.ts';
import { registerEvidenceSources } from './evidence/index.ts';
import { FIXTURE_KEY, createFixtureSource } from './fixture/index.ts';
import { GDELT_KEY, createGdeltSource } from './gdelt/index.ts';
import { GAL_KEY, createGalSource } from './gdelt-gal/index.ts';
import { LEGACY_KEY, createLegacyImportSource } from './legacy-import/index.ts';
import { OFF_KEY, createOffSource } from './off/index.ts';
import { OP_KEY, createOpenPricesSource } from './open-prices/index.ts';
import { registerSource } from './registry.ts';
import { SEC_KEY, createSecEdgarSource } from './sec-edgar/index.ts';
import { SC_KEY, createStatcanSource } from './statcan/index.ts';
import { WD_KEY, createWikidataSource } from './wikidata/index.ts';
import { WP_KEY, createWikipediaSource } from './wikipedia/index.ts';

let registered = false;

export function registerAllSources(): void {
  if (registered) return;
  registered = true;
  registerSource(CC_KEY, () => createCorpCanadaSource());
  registerSource(FIXTURE_KEY, () => createFixtureSource());
  registerSource(GDELT_KEY, () => createGdeltSource());
  registerSource(GAL_KEY, () => createGalSource());
  registerSource(LEGACY_KEY, () => createLegacyImportSource());
  registerSource(OFF_KEY, () => createOffSource());
  registerSource(OP_KEY, () => createOpenPricesSource());
  registerSource(SC_KEY, () => createStatcanSource());
  registerSource(SEC_KEY, () => createSecEdgarSource());
  registerSource(WD_KEY, () => createWikidataSource());
  registerSource(WP_KEY, () => createWikipediaSource());
  registerEvidenceSources();
}

export * from './registry.ts';
export type * from './source.ts';
