// The approved brand corrections (P4.25, D-100): rows of docs/catalog/BRAND_AUDIT.md the owner
// approved on 2026-12-07. Source of truth for what `pipeline job brand-fix` writes; bump
// BRAND_FIX_JOB_VERSION when it changes. Rows 1 to 130 arrive in P4.25a-2, rows 131 to 255 in
// P4.25a-3. Every `citation` is an https URL read during the audit.
//
// New companies, new brands and parent edges reuse brand-seed's seed shapes (they are written
// by the embedded brand-seed logic and approved the same way).
import type { BrandSeed, CompanySeed, ParentEdgeSeed } from './brand-list.ts';

/** A wrong current owner edge: it is set to `rejected`, never deleted. */
export interface CloseOwnerFix {
  kind: 'closeOwner';
  brand: string;
  /** The slug of the company the wrong edge points at. */
  owner: string;
  citation: string;
  /** The audit row, e.g. "#44 Life Smart". */
  row: string;
}

/** A new current owner edge for an existing approved brand (approved as admin). */
export interface AddOwnerFix {
  kind: 'addOwner';
  brand: string;
  owner: string;
  relation: 'owner' | 'private_label_of';
  citation: string;
  row: string;
}

/** A misleading spelling is removed from the brand's aliases and `aliases` is locked. */
export interface DropAliasFix {
  kind: 'dropAlias';
  brand: string;
  alias: string;
  citation: string;
  row: string;
}

/** A wrong company country is replaced and locked. */
export interface SetCountryFix {
  kind: 'setCountry';
  company: string;
  country: string;
  citation: string;
  row: string;
}

/** A duplicate brand is marked `merged` into the right one. */
export interface MergeBrandFix {
  kind: 'mergeBrand';
  brand: string;
  into: string;
  citation: string;
  row: string;
}

export type BrandFix = CloseOwnerFix | AddOwnerFix | DropAliasFix | SetCountryFix | MergeBrandFix;

/** Companies the corrections add (written and approved before any edge that uses them). */
export const FIX_COMPANIES: readonly CompanySeed[] = [];

/** Brands the corrections add. */
export const FIX_BRANDS: readonly BrandSeed[] = [];

/** Parent edges the corrections add. */
export const FIX_PARENTS: readonly ParentEdgeSeed[] = [];

export const FIXES: readonly BrandFix[] = [];

/**
 * Brand keys (D-096) that P4.13 must not link to the listed brand slugs, for wrong matches made
 * through the brand *name* (not an alias), e.g. `clubhouse` to the British GB Clubhouse. P4.13
 * reads this like the seeded keys of D-099: an ignored key never links to those brands.
 */
export const IGNORED_KEYS: Readonly<Record<string, readonly string[]>> = {};
