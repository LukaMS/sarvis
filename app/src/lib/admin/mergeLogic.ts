// Pure helpers for the brand merge (P5.12, D-136): the shape of admin_brand_merge_preview's answer
// (admin_merge_brand returns the same plus `changed` and `audit_id`) and the lines the dialog shows.
// No Supabase import, so it's unit-tested without a client.

export interface MergeBrandRef {
  id: string;
  slug: string;
  name: string;
  reviewStatus: string;
}

export interface MergeEdge {
  id: string;
  companySlug: string;
  companyName: string;
  relation: string;
  reviewStatus: string;
  action: 'move' | 'close';
  reason: string | null;
}

export interface MergePlan {
  from: MergeBrandRef;
  into: MergeBrandRef;
  products: number;
  productsLocked: number;
  aliasesAdded: string[];
  edges: MergeEdge[];
  certifications: number;
  certificationsKept: number;
  documentEntities: number;
  documentEntitiesKept: number;
  candidates: number;
  queueRows: number;
  redirectedBrands: number;
  warnings: string[];
  changed: boolean;
  auditId: number | null;
}

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function ref(v: unknown): MergeBrandRef {
  const o = obj(v);
  return {
    id: str(o.id),
    slug: str(o.slug),
    name: str(o.name),
    reviewStatus: str(o.review_status),
  };
}

export function parseMergePlan(data: unknown): MergePlan {
  const o = obj(data);
  return {
    from: ref(o.from),
    into: ref(o.into),
    products: num(o.products),
    productsLocked: num(o.products_locked),
    aliasesAdded: strings(o.aliases_added),
    edges: (Array.isArray(o.edges) ? o.edges : []).map((e) => {
      const x = obj(e);
      return {
        id: str(x.id),
        companySlug: str(x.company_slug),
        companyName: str(x.company_name),
        relation: str(x.relation),
        reviewStatus: str(x.review_status),
        action: x.action === 'close' ? 'close' : 'move',
        reason: typeof x.reason === 'string' ? x.reason : null,
      };
    }),
    certifications: num(o.certifications),
    certificationsKept: num(o.certifications_kept),
    documentEntities: num(o.document_entities),
    documentEntitiesKept: num(o.document_entities_kept),
    candidates: num(o.candidates),
    queueRows: num(o.queue_rows),
    redirectedBrands: num(o.redirected_brands),
    warnings: strings(o.warnings),
    changed: o.changed === true,
    auditId: o.audit_id === undefined || o.audit_id === null ? null : num(o.audit_id),
  };
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-CA')} ${n === 1 ? one : many}`;

/** One line per thing the merge changes, in the order the dialog lists them. */
export function planLines(p: MergePlan): string[] {
  const lines: string[] = [];
  lines.push(
    p.products === 0
      ? 'No products to move.'
      : `${plural(p.products, 'product')} move to ${p.into.name}` +
          (p.productsLocked > 0 ? ` (${p.productsLocked} with a locked brand, kept locked).` : '.'),
  );
  lines.push(
    p.aliasesAdded.length === 0
      ? `${p.into.name} already answers to every name of ${p.from.name}.`
      : `${p.into.name} gets ${p.aliasesAdded.length === 1 ? 'the alias' : 'the aliases'} ` +
          `${p.aliasesAdded.map((a) => `"${a}"`).join(', ')} (aliases locked).`,
  );
  if (p.edges.length === 0) lines.push(`${p.from.name} has no open owner edges.`);
  for (const e of p.edges) {
    const what = `${e.relation.replace(/_/g, ' ')} ${e.companyName} (${e.reviewStatus})`;
    lines.push(
      e.action === 'move'
        ? `Edge ${what} moves to ${p.into.name}.`
        : `Edge ${what} is closed as superseded: ${e.reason ?? 'replaced by the survivor'}`,
    );
  }
  const extra: string[] = [];
  if (p.certifications > 0) extra.push(plural(p.certifications, 'certification'));
  if (p.documentEntities > 0) extra.push(plural(p.documentEntities, 'article link'));
  if (extra.length) lines.push(`${extra.join(' and ')} move too.`);
  const kept = p.certificationsKept + p.documentEntitiesKept;
  if (kept > 0)
    lines.push(`${plural(kept, 'row')} the survivor already has stay on ${p.from.name}.`);
  if (p.queueRows > 0) lines.push(`${plural(p.queueRows, 'open queue row')} dismissed.`);
  if (p.candidates > 0) lines.push(`${plural(p.candidates, 'pending candidate')} superseded.`);
  if (p.redirectedBrands > 0)
    lines.push(
      `${plural(p.redirectedBrands, 'brand')} merged into ${p.from.name} now point at ${p.into.name}.`,
    );
  lines.push(
    `${p.from.name} becomes merged into ${p.into.name}; link-brands sends its spellings to ${p.into.name}.`,
  );
  return lines;
}
