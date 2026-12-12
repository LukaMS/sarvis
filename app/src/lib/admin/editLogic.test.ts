import { describe, expect, it } from 'vitest';

import {
  buildEditValue,
  citationError,
  displayValue,
  EDIT_FIELDS,
  fieldSpec,
  initialInput,
  isFieldLocked,
  isFrozen,
  sizeValue,
  splitAliases,
  type EditTable,
} from './editLogic';

const spec = (t: EditTable, f: string) => {
  const s = fieldSpec(t, f);
  if (!s) throw new Error(`no spec ${t}.${f}`);
  return s;
};

describe('EDIT_FIELDS', () => {
  it('lists exactly the fields the RPC allow-lists take', () => {
    expect(EDIT_FIELDS.companies.map((f) => f.field)).toEqual([
      'name',
      'kind',
      'country',
      'website',
      'wikipedia_title',
      'corp_canada_number',
    ]);
    expect(EDIT_FIELDS.brands.map((f) => f.field)).toEqual(['name', 'aliases', 'is_private_label']);
    expect(EDIT_FIELDS.products.map((f) => f.field)).toEqual([
      'name',
      'brand_id',
      'category_id',
      'quantity_text',
      'status',
    ]);
  });

  it('marks country, Wikipedia title and Corporations Canada number as facts', () => {
    expect(EDIT_FIELDS.companies.filter((f) => f.fact).map((f) => f.field)).toEqual([
      'country',
      'wikipedia_title',
      'corp_canada_number',
    ]);
  });

  it('takes the select options from the core schemas', () => {
    expect(spec('companies', 'kind').options).toContain('cooperative');
    expect(spec('products', 'status').options).toEqual(['active', 'discontinued']);
  });
});

describe('buildEditValue', () => {
  it('collapses spaces in a name and refuses a blank one', () => {
    expect(buildEditValue('products', spec('products', 'name'), { text: '  Oat  milk ' })).toEqual({
      ok: true,
      value: 'Oat milk',
    });
    expect(buildEditValue('brands', spec('brands', 'name'), { text: '   ' }).ok).toBe(false);
  });

  it('upper-cases a country and refuses a bad one; blank clears', () => {
    const c = spec('companies', 'country');
    expect(buildEditValue('companies', c, { text: 'ca' })).toEqual({ ok: true, value: 'CA' });
    expect(buildEditValue('companies', c, { text: 'Canada' }).ok).toBe(false);
    expect(buildEditValue('companies', c, { text: '' })).toEqual({ ok: true, value: null });
  });

  it('checks a website, a kind and a Corporations Canada number with the core schemas', () => {
    expect(buildEditValue('companies', spec('companies', 'website'), { text: 'ftp://x' }).ok).toBe(
      false,
    );
    expect(buildEditValue('companies', spec('companies', 'kind'), { text: 'giant' }).ok).toBe(
      false,
    );
    expect(
      buildEditValue('companies', spec('companies', 'corp_canada_number'), { text: '12-34' }).ok,
    ).toBe(false);
    expect(
      buildEditValue('companies', spec('companies', 'corp_canada_number'), { text: '1234567' }),
    ).toEqual({ ok: true, value: '1234567' });
  });

  it('splits aliases by line', () => {
    expect(splitAliases('PC\n  President’s  Choice \n\n')).toEqual(['PC', 'President’s Choice']);
    expect(buildEditValue('brands', spec('brands', 'aliases'), { text: 'PC\nPres' })).toEqual({
      ok: true,
      value: ['PC', 'Pres'],
    });
  });

  it('needs a flag for private label', () => {
    const p = spec('brands', 'is_private_label');
    expect(buildEditValue('brands', p, {})).toMatchObject({ ok: false });
    expect(buildEditValue('brands', p, { flag: true })).toEqual({ ok: true, value: true });
  });

  it('takes an id or null for brand and category', () => {
    const b = spec('products', 'brand_id');
    expect(buildEditValue('products', b, { id: null })).toEqual({ ok: true, value: null });
    expect(buildEditValue('products', b, { id: 'nope' }).ok).toBe(false);
    const id = '141b1233-a870-4806-8331-c273051f3700';
    expect(buildEditValue('products', spec('products', 'category_id'), { id })).toEqual({
      ok: true,
      value: id,
    });
  });

  it('parses a size with parseSize', () => {
    expect(sizeValue('6 x 355 mL')).toEqual({
      quantity_text: '6 x 355 mL',
      net_quantity: 2130,
      net_unit: 'ml',
      pack_count: 6,
      unit_parse_status: 'ok',
    });
    expect(sizeValue('')).toMatchObject({ quantity_text: null, unit_parse_status: 'unparsed' });
    const r = buildEditValue('products', spec('products', 'quantity_text'), {
      text: 'x'.repeat(201),
    });
    expect(r.ok).toBe(false);
  });

  it('only accepts a product status the importers can write', () => {
    const s = spec('products', 'status');
    expect(buildEditValue('products', s, { text: 'merged' }).ok).toBe(false);
    expect(buildEditValue('products', s, { text: 'discontinued' })).toEqual({
      ok: true,
      value: 'discontinued',
    });
  });
});

describe('citationError', () => {
  it('requires a citation to set a fact, not to clear it', () => {
    const c = spec('companies', 'country');
    expect(citationError(c, 'CA', '')).toMatch(/required/);
    expect(citationError(c, null, '')).toBeNull();
    expect(citationError(c, 'CA', 'https://example.org')).toBeNull();
  });

  it('accepts no citation for other fields, but a given one must be a URL', () => {
    const n = spec('products', 'name');
    expect(citationError(n, 'x', '')).toBeNull();
    expect(citationError(n, 'x', 'not a url')).toMatch(/http/);
  });
});

describe('display and state', () => {
  it('counts a field as locked when any of its columns is', () => {
    expect(isFieldLocked(spec('products', 'category_id'), ['category_rule'])).toBe(true);
    expect(isFieldLocked(spec('products', 'quantity_text'), ['name'])).toBe(false);
  });

  it('reads stored values', () => {
    const f = {
      aliases: ['PC', 'Pres'],
      is_private_label: true,
      quantity_text: '1 L',
      net_quantity: 1000,
      net_unit: 'ml',
      unit_parse_status: 'ok',
      brand_id: 'b',
    };
    expect(displayValue(spec('brands', 'aliases'), f)).toBe('PC, Pres');
    expect(displayValue(spec('brands', 'is_private_label'), f)).toBe('yes');
    expect(displayValue(spec('products', 'quantity_text'), f)).toBe('1 L (1000 ml)');
    expect(displayValue(spec('products', 'brand_id'), f, { brand: 'Compliments' })).toBe(
      'Compliments',
    );
    expect(displayValue(spec('products', 'name'), {})).toBe('–');
    expect(initialInput(spec('brands', 'aliases'), f)).toEqual({ text: 'PC\nPres' });
  });

  it('freezes merged and rejected rows', () => {
    expect(isFrozen({ status: 'merged' })).toBe(true);
    expect(isFrozen({ status: 'active', review_status: 'superseded' })).toBe(true);
    expect(isFrozen({ status: 'active', review_status: 'pending' })).toBe(false);
  });
});
