// Pure helpers for manual entry (P5.14, D-139): the forms' fields, how a form becomes the RPC's
// JSON values (checked first, so the admin sees the problem before the server does), and how a
// stored row reads in the list. No Supabase import, so it's unit-tested without a client.
import { isCitationUrl } from './reviewLogic';

export type EntryTable = 'certifications' | 'external_ratings' | 'company_events';
export type SubjectTable = 'companies' | 'brands' | 'products';

export const CERT_SCHEMES = [
  'b_corp',
  'fairtrade',
  'canada_organic',
  'rainforest_alliance',
  'rspo',
  'other',
] as const;
export const CERT_STATUSES = ['certified', 'lapsed', 'revoked'] as const;
export const EVENT_KINDS = ['boycott', 'controversy', 'recall', 'lawsuit', 'award'] as const;
export const EVENT_STATUSES = ['active', 'resolved', 'paused'] as const;
export const SEVERITIES = ['low', 'medium', 'high', 'critical'] as const;
export const PAGE_KINDS = ['news', 'report', 'company_site', 'other'] as const;

export const SCHEME_LABELS: Record<string, string> = {
  b_corp: 'B Corp',
  fairtrade: 'Fairtrade',
  canada_organic: 'Canada Organic',
  rainforest_alliance: 'Rainforest Alliance',
  rspo: 'RSPO',
  other: 'Other',
};

export type JsonObject = Record<string, string | number | null>;
export type Built = { ok: true; values: JsonObject } | { ok: false; error: string };

/** Everything a form holds is text; empty means "not given". */
export type Form = Record<string, string>;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(v: string): boolean {
  if (!ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The citation fields every entry needs: a page and the day it was seen. */
export function citationProblem(url: string, seenOn: string, today = todayIso()): string | null {
  if (!isCitationUrl(url.trim())) return 'A citation URL (http or https) is required.';
  if (!isIsoDate(seenOn.trim())) return 'The date you saw the page must be YYYY-MM-DD.';
  if (seenOn.trim() > today) return 'The date seen can’t be in the future.';
  if (seenOn.trim() < '2000-01-01') return 'The date seen must be 2000 or later.';
  return null;
}

function optionalNumber(v: string, label: string): number | null | string {
  const t = v.trim();
  if (t === '') return null;
  const n = Number(t);
  if (!Number.isFinite(n) || n < 0) return `${label} must be a number, 0 or more.`;
  return n;
}

function optionalDate(v: string): string | null | undefined {
  const t = v.trim();
  if (t === '') return null;
  return isIsoDate(t) ? t : undefined;
}

export function buildCertification(f: Form): Built {
  const scheme = f.scheme?.trim() ?? '';
  if (!(CERT_SCHEMES as readonly string[]).includes(scheme)) return fail('Pick a scheme.');
  const name = f.scheme_name?.trim() ?? '';
  if (scheme === 'other' && name === '') return fail('Name the scheme when it is “Other”.');
  if (name.length > 200) return fail('The scheme name is at most 200 characters.');
  if (!(CERT_STATUSES as readonly string[]).includes(f.status ?? '')) return fail('Pick a status.');
  const certified = optionalDate(f.certified_on ?? '');
  if (certified === undefined) return fail('Certified on must be YYYY-MM-DD.');
  const expires = optionalDate(f.expires_on ?? '');
  if (expires === undefined) return fail('Expires on must be YYYY-MM-DD.');
  if (certified && expires && expires < certified)
    return fail('Expires on can’t be before certified on.');
  const score = optionalNumber(f.score ?? '', 'The score');
  if (typeof score === 'string') return fail(score);
  return {
    ok: true,
    values: {
      scheme,
      scheme_name: name === '' ? null : name,
      status: f.status ?? '',
      certified_on: certified,
      expires_on: expires,
      score,
    },
  };
}

export function buildRating(f: Form): Built {
  const period = f.period?.trim() ?? '';
  if (!/^\d{4}(-\d{2})?$/.test(period)) return fail('The period is a year (2024) or YYYY-MM.');
  const score = optionalNumber(f.score ?? '', 'The score');
  if (score === null || typeof score === 'string') return fail(score ?? 'A score is required.');
  const max = optionalNumber(f.max_score ?? '', 'The maximum score');
  if (max === null || typeof max === 'string') return fail(max ?? 'A maximum score is required.');
  if (max <= 0) return fail('The maximum score must be above 0.');
  if (score > max) return fail('The score can’t be above the maximum.');
  return { ok: true, values: { scheme: 'knowthechain', period, score, max_score: max } };
}

export function buildEvent(f: Form): Built {
  const kind = f.kind?.trim() ?? '';
  if (!(EVENT_KINDS as readonly string[]).includes(kind)) return fail('Pick a kind.');
  const title = (f.title ?? '').trim();
  if (title === '' || title.length > 300) return fail('The title is 1 to 300 characters.');
  const description = (f.description ?? '').trim();
  if (description.length > 2000) return fail('The description is at most 2000 characters.');
  if (!(EVENT_STATUSES as readonly string[]).includes(f.status ?? ''))
    return fail('Pick a status.');
  const sev = (f.severity ?? '').trim();
  if (sev !== '' && !(SEVERITIES as readonly string[]).includes(sev)) return fail('Bad severity.');
  const date = optionalDate(f.event_date ?? '');
  if (date === undefined) return fail('The event date must be YYYY-MM-DD.');
  return {
    ok: true,
    values: {
      kind,
      title,
      description: description === '' ? null : description,
      event_date: date,
      status: f.status ?? '',
      severity: sev === '' ? null : sev,
    },
  };
}

function fail(error: string): Built {
  return { ok: false, error };
}

// ---- reading stored rows ---------------------------------------------------------------------

export type EntryRow = Record<string, unknown> & { id: string; review_status: string };

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v));

export function formFromRow(table: EntryTable, row: EntryRow | null, today = todayIso()): Form {
  const seen = row ? str(row.fetched_at).slice(0, 10) : today;
  const base: Form = { source_url: row ? str(row.source_url) : '', seen_on: seen, note: '' };
  if (table === 'certifications')
    return {
      ...base,
      scheme: str(row?.scheme),
      scheme_name: str(row?.scheme_name),
      status: str(row?.status) || 'certified',
      certified_on: str(row?.certified_on),
      expires_on: str(row?.expires_on),
      score: str(row?.score),
    };
  if (table === 'external_ratings')
    return {
      ...base,
      period: str(row?.period),
      score: str(row?.score),
      max_score: str(row?.max_score) || '100',
    };
  return {
    ...base,
    kind: str(row?.kind),
    title: str(row?.title),
    description: str(row?.description),
    event_date: str(row?.event_date),
    status: str(row?.status) || 'active',
    severity: str(row?.severity),
    page_kind: 'news',
  };
}

export function entryTitle(table: EntryTable, r: EntryRow): string {
  if (table === 'certifications') {
    const scheme = str(r.scheme);
    const label =
      scheme === 'other' ? str(r.scheme_name) || 'Other' : (SCHEME_LABELS[scheme] ?? scheme);
    return r.score != null && r.score !== ''
      ? `${label} · ${str(r.status)} · score ${r.score}`
      : `${label} · ${str(r.status)}`;
  }
  if (table === 'external_ratings')
    return `KnowTheChain ${str(r.period)} · ${str(r.score)} / ${str(r.max_score)}`;
  const sev = r.severity ? ` · ${str(r.severity)}` : '';
  return `${str(r.kind)}${sev} · ${str(r.title)}`;
}

export function entryDetail(table: EntryTable, r: EntryRow): string {
  const seen = str(r.fetched_at).slice(0, 10);
  const parts: string[] = [];
  if (table === 'certifications') {
    if (r.certified_on) parts.push(`certified ${str(r.certified_on)}`);
    if (r.expires_on) parts.push(`expires ${str(r.expires_on)}`);
  } else if (table === 'company_events') {
    if (r.event_date) parts.push(str(r.event_date));
    else if (r.date_text) parts.push(str(r.date_text));
    parts.push(str(r.status));
  }
  parts.push(`seen ${seen}`, `source ${str(r.source_key)}`);
  return parts.join(' · ');
}

export const ENTRY_LABEL: Record<EntryTable, string> = {
  certifications: 'certification',
  external_ratings: 'rating',
  company_events: 'event',
};

export interface Entries {
  certifications: EntryRow[];
  ratings: EntryRow[];
  events: EntryRow[];
}

export function parseEntries(data: unknown): Entries {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as EntryRow[]) : []);
  return {
    certifications: list(d.certifications),
    ratings: list(d.ratings),
    events: list(d.events),
  };
}

// --- The manual-entry page (P5.19) ---------------------------------------------------------------

/** Which entry tables each kind of subject has (ratings and events belong to companies only). */
export const SUBJECT_ENTRY_TABLES: Record<SubjectTable, EntryTable[]> = {
  companies: ['certifications', 'external_ratings', 'company_events'],
  brands: ['certifications'],
  products: ['certifications'],
};

export const SUBJECT_LABEL: Record<SubjectTable, string> = {
  companies: 'company',
  brands: 'brand',
  products: 'product',
};

/** The catalog browser's page for a subject. */
export function subjectDetailHref(table: SubjectTable, id: string): string {
  return `/admin/${table}/${encodeURIComponent(id)}`;
}

/** `manual`: entered by an admin; `legacy`: legacy-import rows; null: both. */
export type EntryOrigin = 'manual' | 'legacy' | null;

export interface RecentEntry {
  entryTable: EntryTable;
  subjectTable: SubjectTable;
  subjectId: string;
  subjectName: string | null;
  row: EntryRow;
}

export interface RecentEntries {
  rows: RecentEntry[];
  total: number;
}

const ENTRY_TABLES: readonly string[] = ['certifications', 'external_ratings', 'company_events'];
const SUBJECT_TABLES: readonly string[] = ['companies', 'brands', 'products'];

/** Reads `admin_recent_entries`; rows with an unknown table or no id are dropped. */
export function parseRecentEntries(data: unknown): RecentEntries {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const raw = Array.isArray(d.rows) ? (d.rows as Record<string, unknown>[]) : [];
  const rows: RecentEntry[] = [];
  for (const r of raw) {
    const entry = (r?.entry && typeof r.entry === 'object' ? r.entry : null) as EntryRow | null;
    const et = str(r?.entry_table);
    const st = str(r?.subject_table);
    const sid = str(r?.subject_id);
    if (!entry || !str(entry.id) || !ENTRY_TABLES.includes(et) || !SUBJECT_TABLES.includes(st))
      continue;
    if (!sid) continue;
    rows.push({
      entryTable: et as EntryTable,
      subjectTable: st as SubjectTable,
      subjectId: sid,
      subjectName: str(r.subject_name) || null,
      row: entry,
    });
  }
  const total = Number(d.total);
  return { rows, total: Number.isFinite(total) ? total : rows.length };
}
