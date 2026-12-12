import { describe, expect, it } from 'vitest';

import {
  auditChangeLines,
  formatTime,
  likeTerm,
  productTerm,
  provenanceRows,
  safeSort,
  type ProvenanceInput,
} from './catalogLogic';

describe('productTerm', () => {
  it('reads digits as a barcode, spaces and dashes ignored', () => {
    expect(productTerm('0 62020-00001 8')).toEqual({ kind: 'gtin', value: '062020000018' });
  });
  it('reads anything else as a normalised name fragment', () => {
    expect(productTerm('  Crème  Brûlée ')).toEqual({ kind: 'name', value: 'creme brulee' });
  });
  it('treats short digit strings as names and blanks as no search', () => {
    expect(productTerm('2')).toEqual({ kind: 'name', value: '2' });
    expect(productTerm('   ')).toBeNull();
  });
});

describe('likeTerm', () => {
  it('drops characters that would change the pattern or the filter syntax', () => {
    expect(likeTerm('a%b_c,d(e)*f')).toBe('a b c d e f');
  });
});

describe('provenanceRows', () => {
  const base: ProvenanceInput = {
    sourceKey: 'off',
    sourceName: 'Open Food Facts',
    sourceUrl: 'https://world.openfoodfacts.org/product/1',
    fetchedAt: '2026-12-01T10:30:00Z',
    method: 'import',
    methodVersion: 'off@3',
    runId: 'run-1',
    rawObjectId: null,
    decisionMethod: 'auto',
    reviewedAt: '2026-12-02T00:00:00Z',
    reviewedBy: null,
    lockedFields: [],
  };
  it('links the URL and the run and joins method with version', () => {
    const rows = provenanceRows(base);
    expect(rows.find((r) => r.label === 'Source URL')?.href).toBe(base.sourceUrl);
    expect(rows.find((r) => r.label === 'Run')?.href).toBe('/admin/runs/run-1');
    expect(rows.find((r) => r.label === 'Method')?.value).toBe('import off@3');
    expect(rows.find((r) => r.label === 'Fetched at')?.value).toBe('2026-12-01 10:30 UTC');
    expect(rows.find((r) => r.label === 'Reviewed')?.value).toContain('by the pipeline');
    expect(rows.find((r) => r.label === 'Locked fields')?.value).toBe('none');
  });
  it('does not link a source URL that is not http(s)', () => {
    const rows = provenanceRows({
      ...base,
      sourceUrl: 'legacy:products/1',
      lockedFields: ['name'],
    });
    expect(rows.find((r) => r.label === 'Source URL')?.href).toBeNull();
    expect(rows.find((r) => r.label === 'Locked fields')?.value).toBe('name');
  });
});

describe('auditChangeLines', () => {
  it('shows [old, new] pairs and truncates long values', () => {
    const lines = auditChangeLines({
      website: [null, 'https://a.example'],
      description: ['x'.repeat(200), 'y'],
      status: 'approved',
    });
    expect(lines[0]).toBe('website: ∅ → https://a.example');
    expect(lines[1]).toMatch(/^description: x{77}… → y$/);
    expect(lines[2]).toBe('status: approved');
  });
  it('returns nothing for empty or non-object changes', () => {
    expect(auditChangeLines(null)).toEqual([]);
    expect(auditChangeLines([1, 2])).toEqual([]);
  });
});

describe('safeSort and formatTime', () => {
  it('falls back to the default for a column not on the allow-list', () => {
    expect(safeSort({ key: 'password', dir: 'desc' }, ['name'], 'name')).toEqual({
      key: 'name',
      dir: 'asc',
    });
    expect(safeSort({ key: 'name', dir: 'desc' }, ['name'], 'name').dir).toBe('desc');
  });
  it('formats null as null', () => {
    expect(formatTime(null)).toBeNull();
  });
});
