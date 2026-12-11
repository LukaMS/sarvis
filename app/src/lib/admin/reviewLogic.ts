// Pure helpers for the admin review RPCs (P5.2, D-125): the argument checks the client can make
// before a round trip, the decision result shape, and the mapping from the RPCs' SQLSTATEs to
// copy an admin can act on. No Supabase import, so it's unit-tested without a client.

export type EntityTable = 'companies' | 'brands' | 'products';
export type EdgeTable = 'brand_ownership' | 'company_ownership';
export type Decision = 'approve' | 'reject';
export type BrandRelation = 'owner' | 'licensee' | 'private_label_of';
export type ParentRelation =
  'subsidiary' | 'majority_stake' | 'minority_stake' | 'joint_venture' | 'division';
export type QueueResolution = 'done' | 'dismissed';

/** What every decision RPC returns. `changed: false` means the call was a no-op (already decided). */
export interface DecisionResult {
  changed: boolean;
  auditId: number | null;
  resolvedQueueIds: number[];
  acceptedCandidateIds: number[];
  supersededCandidateIds: number[];
  requeuedQueueId: number | null;
  edgeId: string | null;
  edgeSourceId: number | null;
  /** The whole JSON the RPC returned, for anything not mapped above. */
  raw: Record<string, unknown>;
}

const numbers = (v: unknown): number[] =>
  Array.isArray(v) ? v.map(Number).filter((n) => Number.isFinite(n)) : [];
const numberOrNull = (v: unknown): number | null =>
  v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v);

export function parseDecisionResult(data: unknown): DecisionResult {
  const raw = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  return {
    changed: raw.changed === true,
    auditId: numberOrNull(raw.audit_id),
    resolvedQueueIds: numbers(raw.resolved_queue_ids),
    acceptedCandidateIds: numbers(raw.accepted_candidate_ids),
    supersededCandidateIds: numbers(raw.superseded_candidate_ids),
    requeuedQueueId: numberOrNull(raw.requeued_queue_id),
    edgeId: typeof raw.edge_id === 'string' ? raw.edge_id : null,
    edgeSourceId: numberOrNull(raw.edge_source_id),
    raw,
  };
}

/** Same rule as the SQL check: an http(s) URL with no spaces, at most 2,000 characters. */
export function isCitationUrl(url: string | null | undefined): url is string {
  return !!url && url.length <= 2000 && /^https?:\/\/\S+$/.test(url);
}

export type AdminErrorKind =
  'notAdmin' | 'invalid' | 'notFound' | 'frozen' | 'conflict' | 'check' | 'offline' | 'unknown';

export interface AdminError {
  kind: AdminErrorKind;
  /** Text for the admin. The RPCs' own messages are written for admins, so they're shown as is. */
  message: string;
  code: string | null;
}

const KIND_BY_CODE: Record<string, AdminErrorKind> = {
  '42501': 'notAdmin',
  '22023': 'invalid',
  P0002: 'notFound',
  '55000': 'frozen',
  '23505': 'conflict',
  '23514': 'check',
};

const FALLBACK: Record<AdminErrorKind, string> = {
  notAdmin: 'Only an admin can do this. Sign in again with an admin account.',
  invalid: 'Something in the request is missing or not valid.',
  notFound: 'That item no longer exists. Reload the page.',
  frozen: 'That item was already decided, so this decision was not applied.',
  conflict:
    'This would give the item a second current owner or parent. Close the current one first.',
  check: 'The database refused this change (for example, it would create an ownership loop).',
  offline: "Couldn't reach the server. Check your connection and try again.",
  unknown: 'Something went wrong. Nothing was changed.',
};

const OFFLINE = /network request failed|failed to fetch|networkerror|network error|timeout/i;

/** Maps a Supabase/PostgREST error from an admin RPC to an AdminError. */
export function toAdminError(error: unknown): AdminError {
  const e = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    message?: unknown;
  };
  const code = typeof e.code === 'string' && e.code ? e.code : null;
  const message = typeof e.message === 'string' ? e.message.trim() : '';
  const kind: AdminErrorKind =
    (code && KIND_BY_CODE[code]) || (OFFLINE.test(message) ? 'offline' : 'unknown');
  // A permission error from PostgREST ("permission denied for function ...") is diagnostics; the
  // RPCs' own 42501 says "Admin only". Either way the fallback reads better.
  const own = kind !== 'notAdmin' && kind !== 'offline' && kind !== 'unknown' && message;
  return { kind, message: own ? message : FALLBACK[kind], code };
}
