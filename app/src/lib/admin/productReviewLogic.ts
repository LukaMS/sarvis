// Pure helpers for the product review screen (P5.7): the product's facts, its legacy features and
// transparency steps with what each allows, and the line sent to the matcher. No Supabase import.
import type { ProductReview } from './review';

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export type ProductFactTable = 'product_features' | 'transparency_steps';

export interface ProductFactView {
  id: string;
  table: ProductFactTable;
  title: string;
  detail: string | null;
  note: string | null;
  reviewStatus: string;
  sourceKey: string;
  sourceUrl: string | null;
  method: string;
  queueId: number | null;
  canDecide: boolean;
}

function view(r: Row, table: ProductFactTable, title: string, note: string | null) {
  const reviewStatus = str(r.review_status) ?? 'pending';
  return {
    id: String(r.id),
    table,
    title,
    detail: str(r.description),
    note,
    reviewStatus,
    sourceKey: str(r.source_key) ?? '',
    sourceUrl: str(r.source_url),
    method: str(r.method) ?? '',
    queueId: r.queue_id == null ? null : Number(r.queue_id),
    canDecide: reviewStatus === 'pending',
  } satisfies ProductFactView;
}

export function featureViews(review: Pick<ProductReview, 'features'>): ProductFactView[] {
  return review.features.map((r) =>
    view(
      r,
      'product_features',
      str(r.title) ?? '(no title)',
      str(r.icon) ? `icon ${r.icon}` : null,
    ),
  );
}

export function stepViews(review: Pick<ProductReview, 'steps'>): ProductFactView[] {
  return review.steps.map((r) =>
    view(
      r,
      'transparency_steps',
      `${Number(r.step_number) || '?'}. ${str(r.title) ?? '(no title)'}`,
      str(r.step) ? `step ${r.step}` : null,
    ),
  );
}

/** Pending features and steps: what is left to decide before the product's page is complete. */
export function pendingFactCount(review: Pick<ProductReview, 'features' | 'steps'>): number {
  return [...review.features, ...review.steps].filter((r) => r.review_status === 'pending').length;
}

/** The line the matcher sees for this product: brand, name and size. */
export function matcherLine(p: Row): string {
  const name = str(p.name) ?? '';
  const brand = str((p.brand as Row | null)?.name) ?? str(p.brand_text);
  const lead = brand && !name.toLowerCase().includes(brand.toLowerCase()) ? `${brand} ` : '';
  const size = str(p.quantity_text);
  const sized = size && !name.toLowerCase().includes(size.toLowerCase()) ? ` ${size}` : '';
  return `${lead}${name}${sized}`.trim();
}

/** Why a product is hidden from users, or null when it is visible. */
export function hiddenReason(p: Row): string | null {
  if (p.review_status !== 'approved') return `Not approved yet (${String(p.review_status)}).`;
  if (p.status !== 'active') return `Status is ${String(p.status)}.`;
  if (p.is_generic === true) return 'A generic item: shown only as a receipt fallback.';
  return null;
}
