import { describe, expect, it } from 'vitest';
import { endEdgeProblem, isCitationUrl, parseDecisionResult, toAdminError } from './reviewLogic';

describe('parseDecisionResult', () => {
  it('maps the RPC JSON', () => {
    const r = parseDecisionResult({
      changed: true,
      audit_id: 325,
      edge_id: 'd335d2a4-99bd-407f-8439-25e6f6b7d04a',
      resolved_queue_ids: [880, 879],
      accepted_candidate_ids: [1411],
      superseded_candidate_ids: [1412],
    });
    expect(r.changed).toBe(true);
    expect(r.auditId).toBe(325);
    expect(r.edgeId).toBe('d335d2a4-99bd-407f-8439-25e6f6b7d04a');
    expect(r.resolvedQueueIds).toEqual([880, 879]);
    expect(r.acceptedCandidateIds).toEqual([1411]);
    expect(r.supersededCandidateIds).toEqual([1412]);
    expect(r.requeuedQueueId).toBeNull();
    expect(r.edgeSourceId).toBeNull();
  });

  it('treats a no-op and odd input as unchanged', () => {
    expect(parseDecisionResult({ changed: false, review_status: 'approved' }).changed).toBe(false);
    expect(parseDecisionResult(null)).toMatchObject({
      changed: false,
      auditId: null,
      resolvedQueueIds: [],
    });
  });
});

describe('isCitationUrl', () => {
  it('accepts http(s) URLs without spaces', () => {
    expect(isCitationUrl('https://example.com/report.pdf')).toBe(true);
    expect(isCitationUrl('http://example.com')).toBe(true);
  });
  it('refuses empty, other schemes, spaces and very long URLs', () => {
    expect(isCitationUrl('')).toBe(false);
    expect(isCitationUrl(null)).toBe(false);
    expect(isCitationUrl('ftp://example.com')).toBe(false);
    expect(isCitationUrl('https://example.com/a b')).toBe(false);
    expect(isCitationUrl(`https://example.com/${'a'.repeat(2000)}`)).toBe(false);
  });
});

describe('toAdminError', () => {
  it('maps each SQLSTATE the RPCs raise', () => {
    expect(toAdminError({ code: '42501', message: 'Admin only' }).kind).toBe('notAdmin');
    expect(toAdminError({ code: '22023', message: 'A note is required' })).toMatchObject({
      kind: 'invalid',
      message: 'A note is required',
    });
    expect(toAdminError({ code: 'P0002', message: 'No brands row x' }).kind).toBe('notFound');
    expect(
      toAdminError({ code: '55000', message: 'This edge was rejected; that decision stands' }).kind,
    ).toBe('frozen');
    expect(
      toAdminError({ code: '23505', message: 'This brand already has a current owner.' }).kind,
    ).toBe('conflict');
    expect(toAdminError({ code: '23514', message: 'would create a cycle' }).kind).toBe('check');
  });

  it('never shows PostgREST permission text, and spots offline errors', () => {
    const e = toAdminError({
      code: '42501',
      message: 'permission denied for function admin_review_entity',
    });
    expect(e.message).not.toContain('permission denied');
    expect(toAdminError(new TypeError('Failed to fetch')).kind).toBe('offline');
    expect(toAdminError(undefined)).toMatchObject({ kind: 'unknown', code: null });
  });
});

describe('endEdgeProblem', () => {
  const ok = {
    validTo: '2025-06-30',
    sourceUrl: 'https://example.com/sale',
    validFrom: null,
    today: '2026-12-13',
  };
  it('accepts a past date with a citation', () => {
    expect(endEdgeProblem(ok)).toBeNull();
    expect(endEdgeProblem({ ...ok, validTo: '2026-12-13' })).toBeNull();
    expect(endEdgeProblem({ ...ok, validFrom: '2025-06-30' })).toBeNull();
  });
  it('refuses a missing, malformed or impossible date', () => {
    expect(endEdgeProblem({ ...ok, validTo: '' })).toMatch(/YYYY-MM-DD/);
    expect(endEdgeProblem({ ...ok, validTo: '30/06/2025' })).toMatch(/YYYY-MM-DD/);
    expect(endEdgeProblem({ ...ok, validTo: '2025-02-30' })).toMatch(/YYYY-MM-DD/);
  });
  it('refuses a future date and one before the start', () => {
    expect(endEdgeProblem({ ...ok, validTo: '2026-12-14' })).toMatch(/future/);
    expect(endEdgeProblem({ ...ok, validFrom: '2025-07-01' })).toMatch(/2025-07-01/);
  });
  it('needs a citation URL', () => {
    expect(endEdgeProblem({ ...ok, sourceUrl: '' })).toMatch(/citation/);
    expect(endEdgeProblem({ ...ok, sourceUrl: 'example.com/sale' })).toMatch(/citation/);
  });
});
