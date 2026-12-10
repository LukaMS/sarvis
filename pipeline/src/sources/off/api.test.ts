import { validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import { OFF_API_FIELDS, lookupRecord, offApiCode, offApiUrl, parseApiAnswer } from './api.ts';
import { OFF_VERSION } from './map.ts';

/** An OFF API answer as measured on 2026-12-10 (3017620422003, fields trimmed). */
const NUTELLA = {
  code: '3017620422003',
  product: {
    brands: 'Ferrero, Nutella',
    categories_tags: ['en:breakfasts', 'en:spreads', 'en:hazelnut-spreads'],
    code: '3017620422003',
    countries_tags: ['en:belgium', 'en:france'],
    image_url:
      'https://images.openfoodfacts.org/images/products/301/762/042/2003/front_en.879.400.jpg',
    labels_tags: ['en:vegetarian', 'en:no-gluten', 'fr:triman'],
    last_modified_t: 1796748216,
    lc: 'en',
    product_name: 'Nutella',
    product_name_en: 'Nutella',
    product_quantity: 400,
    quantity: '400 g e',
  },
  status: 1,
  status_verbose: 'product found',
};

describe('offApiCode', () => {
  it('asks for an EAN-13, or an EAN-8 for a short code', () => {
    expect(offApiCode('03017620422003')).toBe('3017620422003');
    expect(offApiCode('00036000291452')).toBe('0036000291452');
    expect(offApiCode('00000040170725')).toBe('40170725');
    expect(offApiUrl('03017620422003')).toBe(
      `https://world.openfoodfacts.org/api/v2/product/3017620422003.json?fields=${OFF_API_FIELDS.join(',')}`,
    );
  });
});

describe('parseApiAnswer', () => {
  it('maps a product as the CSV row, outside Canada too', () => {
    const a = parseApiAnswer(200, NUTELLA);
    expect(a.kind).toBe('product');
    if (a.kind !== 'product') return;
    expect(a.row).toMatchObject({
      code: '3017620422003',
      product_name: 'Nutella',
      brands: 'Ferrero, Nutella',
      countries_tags: 'en:belgium,en:france',
      quantity: '400 g e',
      product_quantity: '400',
      last_modified_t: '1796748216',
      image_url: NUTELLA.product.image_url,
    });
  });

  it('reads a 404 or status 0 as not in OFF', () => {
    expect(parseApiAnswer(404, { status: 0 })).toEqual({ kind: 'missing', reason: 'not_in_off' });
    expect(parseApiAnswer(200, { status: 0, code: '1' })).toEqual({
      kind: 'missing',
      reason: 'not_in_off',
    });
    expect(parseApiAnswer(404, null)).toEqual({ kind: 'missing', reason: 'not_in_off' });
  });

  it('keeps the import filter: a name, and a brand or a category', () => {
    const noName = {
      ...NUTELLA,
      product: { ...NUTELLA.product, product_name: '', product_name_en: ' ' },
    };
    expect(parseApiAnswer(200, noName)).toEqual({ kind: 'missing', reason: 'no_name' });
    const bare = { ...NUTELLA, product: { ...NUTELLA.product, brands: '', categories_tags: [] } };
    expect(parseApiAnswer(200, bare)).toEqual({ kind: 'missing', reason: 'no_brand_or_category' });
    expect(parseApiAnswer(200, { status: 1 })).toEqual({ kind: 'missing', reason: 'no_product' });
    expect(parseApiAnswer(200, { status: 1, product: {} })).toEqual({
      kind: 'missing',
      reason: 'no_code',
    });
  });
});

describe('lookupRecord', () => {
  it('is the bulk mapping under the API source, and validates', () => {
    const a = parseApiAnswer(200, NUTELLA);
    if (a.kind !== 'product') throw new Error('expected a product');
    const r = lookupRecord(a.row, '2026-12-10T12:00:00.000Z');
    expect(r).toMatchObject({
      gtin: '03017620422003',
      external_id: '3017620422003',
      name: 'Nutella',
      brand_text: 'Ferrero, Nutella',
      net_quantity: 400,
      net_unit: 'g',
      unit_parse_status: 'ok',
      image_key: '301/762/042/2003/front_en.879.400.jpg',
      source_key: 'off-api',
      method: 'api',
      method_version: `off@${OFF_VERSION}`,
      source_url: null,
    });
    const batch = validateBatch('product', [r]);
    expect(batch.failures).toEqual([]);
    expect(batch.valid).toHaveLength(1);
  });
});
