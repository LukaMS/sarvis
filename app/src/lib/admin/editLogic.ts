// Pure helpers for the catalog editor (P5.11, D-135): which fields each table lets an admin edit,
// how a form value becomes the RPC's JSON value (checked with the @sarvis/core record schemas, so
// the form refuses what an import would refuse), and how a stored value reads in the panel.
// No Supabase import, so it's unit-tested without a client.
import {
  BrandRecordSchema,
  CompanyRecordSchema,
  CountrySchema,
  ProductRecordSchema,
  parseSize,
} from '@sarvis/core';
import { isCitationUrl } from './reviewLogic';

export type EditTable = 'companies' | 'brands' | 'products';
export type FieldKind = 'text' | 'select' | 'boolean' | 'aliases' | 'brand' | 'category' | 'size';

export interface FieldSpec {
  field: string;
  label: string;
  kind: FieldKind;
  options?: readonly string[];
  /** A fact: setting it needs a citation URL (D-135). */
  fact?: boolean;
  /** The columns an edit of this field locks; the field counts as locked when any of them is. */
  lockKeys: readonly string[];
  hint?: string;
}

const COMPANY_KINDS = CompanyRecordSchema.shape.kind.unwrap().options;
const PRODUCT_STATUSES = ProductRecordSchema.shape.status.unwrap().options;

export const EDIT_FIELDS: Record<EditTable, readonly FieldSpec[]> = {
  companies: [
    {
      field: 'name',
      label: 'Name',
      kind: 'text',
      lockKeys: ['name'],
      hint: 'The old name is kept as an alias.',
    },
    { field: 'kind', label: 'Kind', kind: 'select', options: COMPANY_KINDS, lockKeys: ['kind'] },
    {
      field: 'country',
      label: 'Country',
      kind: 'text',
      fact: true,
      lockKeys: ['country'],
      hint: 'Two-letter ISO code, e.g. CA.',
    },
    { field: 'website', label: 'Website', kind: 'text', lockKeys: ['website'] },
    {
      field: 'wikipedia_title',
      label: 'Wikipedia title',
      kind: 'text',
      fact: true,
      lockKeys: ['wikipedia_title'],
    },
    {
      field: 'corp_canada_number',
      label: 'Corporations Canada number',
      kind: 'text',
      fact: true,
      lockKeys: ['corp_canada_number'],
    },
  ],
  brands: [
    {
      field: 'name',
      label: 'Name',
      kind: 'text',
      lockKeys: ['name'],
      hint: 'The old name is kept as an alias.',
    },
    {
      field: 'aliases',
      label: 'Aliases',
      kind: 'aliases',
      lockKeys: ['aliases'],
      hint: 'One per line.',
    },
    {
      field: 'is_private_label',
      label: 'Private label',
      kind: 'boolean',
      lockKeys: ['is_private_label'],
    },
  ],
  products: [
    { field: 'name', label: 'Name', kind: 'text', lockKeys: ['name'] },
    { field: 'brand_id', label: 'Brand', kind: 'brand', lockKeys: ['brand_id'] },
    {
      field: 'category_id',
      label: 'Category',
      kind: 'category',
      lockKeys: ['category_id', 'category_rule'],
    },
    {
      field: 'quantity_text',
      label: 'Size',
      kind: 'size',
      lockKeys: ['quantity_text', 'net_quantity', 'net_unit', 'pack_count', 'unit_parse_status'],
      hint: 'Parsed as the importers parse it.',
    },
    {
      field: 'status',
      label: 'Status',
      kind: 'select',
      options: PRODUCT_STATUSES,
      lockKeys: ['status'],
    },
  ],
};

export function fieldSpec(table: EditTable, field: string): FieldSpec | undefined {
  return EDIT_FIELDS[table].find((f) => f.field === field);
}

export function isFieldLocked(spec: FieldSpec, locked: readonly string[]): boolean {
  return spec.lockKeys.some((k) => locked.includes(k));
}

/** What the form holds: text for text-like fields, a flag, or an id (null clears). */
export interface EditInput {
  text?: string;
  flag?: boolean;
  id?: string | null;
}

export type JsonValue = string | number | boolean | null | JsonValue[] | { [k: string]: JsonValue };

export type EditCheck = { ok: true; value: JsonValue } | { ok: false; error: string };

const collapse = (s: string | undefined) => (s ?? '').trim().replace(/\s+/g, ' ');

/** The part of a zod schema `check` uses (the app doesn't depend on zod itself). */
interface Parser {
  safeParse(
    v: unknown,
  ):
    { success: true; data: unknown } | { success: false; error: { issues: { message: string }[] } };
}

function check(schema: Parser, v: unknown, label: string): EditCheck {
  const r = schema.safeParse(v);
  if (r.success) return { ok: true, value: (r.data ?? null) as JsonValue };
  return { ok: false, error: `${label}: ${r.error.issues[0]?.message ?? 'not valid'}` };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The size object the RPC stores, from parseSize (the importers' parser). */
export function sizeValue(text: string) {
  const t = collapse(text);
  if (t === '') {
    return {
      quantity_text: null,
      net_quantity: null,
      net_unit: null,
      pack_count: null,
      unit_parse_status: 'unparsed' as const,
    };
  }
  const p = parseSize(t);
  return {
    quantity_text: t,
    net_quantity: p.net_quantity,
    net_unit: p.net_unit,
    pack_count: p.pack_count,
    unit_parse_status: p.unit_parse_status,
  };
}

export function splitAliases(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((a) => collapse(a))
    .filter(Boolean);
}

/** The JSON value for the RPC, or why the form can't send it. */
export function buildEditValue(table: EditTable, spec: FieldSpec, input: EditInput): EditCheck {
  const text = collapse(input.text);
  const orNull = text === '' ? null : text;
  switch (spec.kind) {
    case 'boolean':
      return typeof input.flag === 'boolean'
        ? { ok: true, value: input.flag }
        : { ok: false, error: `${spec.label}: choose yes or no` };
    case 'brand':
    case 'category':
      if (input.id == null) return { ok: true, value: null };
      return UUID.test(input.id)
        ? { ok: true, value: input.id }
        : { ok: false, error: `${spec.label}: pick one from the list` };
    case 'aliases': {
      const list = splitAliases(input.text ?? '');
      return check(BrandRecordSchema.shape.aliases, list, spec.label);
    }
    case 'size': {
      const v = sizeValue(input.text ?? '');
      const r = ProductRecordSchema.shape.quantity_text.safeParse(v.quantity_text);
      if (!r.success) return { ok: false, error: `${spec.label}: ${r.error.issues[0]?.message}` };
      return { ok: true, value: v };
    }
    case 'select':
    case 'text':
      break;
  }
  if (table === 'companies') {
    const shape = CompanyRecordSchema.shape;
    switch (spec.field) {
      case 'name':
        return check(shape.name, text, spec.label);
      case 'kind':
        return check(shape.kind.unwrap(), text, spec.label);
      case 'country':
        return orNull === null
          ? { ok: true, value: null }
          : check(CountrySchema, orNull.toUpperCase(), spec.label);
      case 'website':
        return check(shape.website, orNull, spec.label);
      case 'wikipedia_title':
        return check(shape.wikipedia_title, orNull, spec.label);
      case 'corp_canada_number':
        return check(shape.corp_canada_number, orNull, spec.label);
    }
  }
  if (table === 'brands' && spec.field === 'name') {
    return check(BrandRecordSchema.shape.name, text, spec.label);
  }
  if (table === 'products') {
    if (spec.field === 'name') return check(ProductRecordSchema.shape.name, text, spec.label);
    if (spec.field === 'status')
      return check(ProductRecordSchema.shape.status.unwrap(), text, spec.label);
  }
  return { ok: false, error: `${spec.label} can't be edited here` };
}

/** Citation rule: required when a fact is set, optional otherwise; always a URL when given. */
export function citationError(spec: FieldSpec, value: JsonValue, url: string): string | null {
  const u = url.trim();
  if (u === '')
    return spec.fact && value !== null ? 'A citation URL is required for this field.' : null;
  return isCitationUrl(u) ? null : 'The citation must be an http or https URL.';
}

/** How a stored value reads in the edit panel. */
export function displayValue(
  spec: FieldSpec,
  fields: Record<string, unknown>,
  names: { brand?: string | null; category?: string | null } = {},
): string {
  const v = fields[spec.field];
  switch (spec.kind) {
    case 'boolean':
      return v === true ? 'yes' : 'no';
    case 'aliases':
      return Array.isArray(v) && v.length > 0 ? v.join(', ') : '–';
    case 'brand':
      return names.brand ?? (v ? String(v) : '–');
    case 'category':
      return names.category ?? (v ? String(v) : '–');
    case 'size': {
      if (!v) return '–';
      const q = fields.net_quantity;
      const u = fields.net_unit;
      const parsed =
        fields.unit_parse_status === 'ok' && q != null && u
          ? ` (${q} ${u})`
          : ` (${String(fields.unit_parse_status ?? 'unparsed')})`;
      return `${String(v)}${parsed}`;
    }
    default:
      return v === null || v === undefined || v === '' ? '–' : String(v);
  }
}

/** The text a form starts from for the stored value. */
export function initialInput(spec: FieldSpec, fields: Record<string, unknown>): EditInput {
  const v = fields[spec.field];
  switch (spec.kind) {
    case 'boolean':
      return { flag: v === true };
    case 'aliases':
      return { text: Array.isArray(v) ? v.join('\n') : '' };
    case 'brand':
    case 'category':
      return { id: typeof v === 'string' ? v : null };
    default:
      return { text: v === null || v === undefined ? '' : String(v) };
  }
}

/** Merged or rejected rows are frozen (D-046, D-052): the RPCs refuse them, so the panel does too. */
export function isFrozen(fields: Record<string, unknown>): boolean {
  return (
    fields.status === 'merged' ||
    fields.status === 'rejected' ||
    fields.review_status === 'rejected' ||
    fields.review_status === 'superseded'
  );
}
