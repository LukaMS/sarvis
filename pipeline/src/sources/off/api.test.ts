import { normalizeGtin, upcEToUpcA, validateBatch } from '@sarvis/core';
import { describe, expect, it } from 'vitest';

import {
  OFF_API_FIELDS,
  lookupRecord,
  offApiCode,
  offApiCodes,
  offApiUrl,
  parseApiAnswer,
  upcECode,
} from './api.ts';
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

describe('upcECode and offApiCodes (P5B.10)', () => {
  const gtin = (code: string) => {
    const n = normalizeGtin(code);
    if (n.kind !== 'gtin') throw new Error(`${code} is not a GTIN`);
    return n.value;
  };

  it('asks a scanned UPC-E as its 8 digits first, then as the EAN-13', () => {
    // The review's case: OFF holds 05505908, and has nothing under 0055000000598.
    expect(gtin('05505908')).toBe('00055000000598');
    expect(upcECode('00055000000598')).toBe('05505908');
    expect(offApiCodes('00055000000598')).toEqual(['05505908', '0055000000598']);
  });

  it('finds the UPC-E form of a 12-digit UPC-A too', () => {
    expect(offApiCodes(gtin('055000000598'))).toEqual(['05505908', '0055000000598']);
  });

  it('covers each zero-suppression rule, and expands back', () => {
    // Last digit 0-2, 3, 4 and 5-9 (the four UPC-E layouts), in their standard form.
    for (const upcE of ['01200304', '01234417', '01234133', '01234543', '01234558']) {
      const a = upcEToUpcA(upcE);
      expect(a).not.toBeNull();
      expect(upcECode((a as string).padStart(14, '0'))).toBe(upcE);
    }
    let checked = 0;
    for (let i = 0; i < 1000000; i += 997) {
      const body = `0${String(i).padStart(6, '0')}`;
      for (let c = 0; c <= 9; c++) {
        const upcE = `${body}${c}`;
        const a = upcEToUpcA(upcE);
        if (a === null) continue;
        // Some UPC-A have a second, non-standard UPC-E spelling (00309073 and 00309743 both
        // expand to 003090000073); upcECode gives the standard one, which expands back.
        const back = upcECode(a.padStart(14, '0'));
        expect(back === null ? null : upcEToUpcA(back)).toBe(a);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(900);
  });

  it('asks one form when the code has no UPC-E', () => {
    expect(upcECode('00036000291452')).toBeNull();
    expect(offApiCodes('00036000291452')).toEqual(['0036000291452']);
    expect(offApiCodes('03017620422003')).toEqual(['3017620422003']);
    expect(offApiCodes('00000040170725')).toEqual(['40170725']);
    // Number system 1 is not UPC-E here (D-078).
    expect(upcECode('00155000000595')).toBeNull();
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
