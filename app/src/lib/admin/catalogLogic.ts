// Pure helpers for the admin catalog browser (P5.10): search terms, the provenance rows of one
// catalog row, edge evidence and audit history lines. No Supabase import, so they are unit tested.
import { normalizeMatchText } from '@sarvis/core';

export const CATALOG_PAGE_SIZE = 25;

export const REVIEW_STATUSES = ['approved', 'pending', 'rejected', 'superseded'] as const;
export const ENTITY_STATUSES = ['active', 'defunct', 'merged', 'rejected'] as const;
export const PRODUCT_STATUSES = ['active', 'discontinued', 'merged', 'rejected'] as const;

/** What the product search box sends: a barcode when it is all digits, else a name fragment. */
export type ProductTerm = { kind: 'gtin'; value: string } | { kind: 'name'; value: string } | null;

export function productTerm(input: string): ProductTerm {
  const t = input.trim();
  if (!t) return null;
  const digits = t.replace(/[\s-]/g, '');
  if (/^\d{6,14}$/.test(digits)) return { kind: 'gtin', value: digits };
  const name = normalizeMatchText(t);
  return name ? { kind: 'name', value: name } : null;
}

/** A value safe inside a PostgREST `ilike` pattern: `%`, `_`, `,`, `(`, `)` and `*` removed. */
export function likeTerm(input: string): string {
  return input
    .replace(/[%_,()*\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export interface ProvenanceRow {
  label: string;
  value: string | null;
  /** Show as a link when set. */
  href?: string | null;
  mono?: boolean;
}

export interface ProvenanceInput {
  sourceKey: string | null;
  sourceName: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  method: string | null;
  methodVersion: string | null;
  runId: string | null;
  rawObjectId: string | null;
  decisionMethod: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  lockedFields: string[];
}

/** The provenance block of one row: where it came from and who decided it. */
export function provenanceRows(p: ProvenanceInput): ProvenanceRow[] {
  const method = [p.method, p.methodVersion].filter(Boolean).join(' ');
  return [
    { label: 'Source', value: p.sourceName ? `${p.sourceName} (${p.sourceKey})` : p.sourceKey },
    { label: 'Source URL', value: p.sourceUrl, href: isHttp(p.sourceUrl) ? p.sourceUrl : null },
    { label: 'Fetched at', value: formatTime(p.fetchedAt) },
    { label: 'Method', value: method || null },
    { label: 'Run', value: p.runId, href: p.runId ? `/admin/runs/${p.runId}` : null, mono: true },
    { label: 'Raw object', value: p.rawObjectId, mono: true },
    { label: 'Decision', value: p.decisionMethod },
    {
      label: 'Reviewed',
      value: p.reviewedAt
        ? `${formatTime(p.reviewedAt)} by ${p.reviewedBy ?? 'the pipeline'}`
        : null,
    },
    { label: 'Locked fields', value: p.lockedFields.length ? p.lockedFields.join(', ') : 'none' },
  ];
}

export function isHttp(url: string | null | undefined): url is string {
  return !!url && /^https?:\/\/\S+$/.test(url);
}

export function formatTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}

export interface EdgeEvidence {
  id: number;
  sourceUrl: string | null;
  fetchedAt: string | null;
  method: string;
  confidence: number | null;
}

export function parseEvidence(r: Record<string, unknown>): EdgeEvidence {
  return {
    id: Number(r.id),
    sourceUrl: str(r.source_url),
    fetchedAt: str(r.fetched_at),
    method: [str(r.method), str(r.method_version)].filter(Boolean).join(' '),
    confidence: typeof r.confidence === 'number' ? r.confidence : null,
  };
}

export interface AuditEntry {
  id: number;
  at: string;
  action: string;
  actor: string | null;
  note: string | null;
  /** One line per changed field: `field: old → new`. */
  changes: string[];
}

const show = (v: unknown): string => {
  if (v === null || v === undefined) return '∅';
  if (typeof v === 'string') return v.length > 80 ? `${v.slice(0, 77)}…` : v;
  return JSON.stringify(v);
};

/** `changes` is `{ field: [old, new] }` for decisions and edits; anything else is shown as JSON. */
export function auditChangeLines(changes: unknown): string[] {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) return [];
  return Object.entries(changes as Record<string, unknown>).map(([field, v]) =>
    Array.isArray(v) && v.length === 2
      ? `${field}: ${show(v[0])} → ${show(v[1])}`
      : `${field}: ${show(v)}`,
  );
}

export function parseAudit(r: Record<string, unknown>): AuditEntry {
  return {
    id: Number(r.id),
    at: String(r.at ?? ''),
    action: String(r.action ?? ''),
    actor: str(r.actor_id),
    note: str(r.note),
    changes: auditChangeLines(r.changes),
  };
}

export type Sort = { key: string; dir: 'asc' | 'desc' };

/** Sort keys each list allows, so a column name from the UI never reaches the query unchecked. */
export const COMPANY_SORTS = ['name', 'country', 'review_status', 'status', 'updated_at'] as const;
export const BRAND_SORTS = ['name', 'review_status', 'status', 'updated_at'] as const;
export const PRODUCT_SORTS = ['name', 'gtin', 'review_status', 'status', 'updated_at'] as const;

export function safeSort(sort: Sort, allowed: readonly string[], fallback: string): Sort {
  return allowed.includes(sort.key) ? sort : { key: fallback, dir: 'asc' };
}
