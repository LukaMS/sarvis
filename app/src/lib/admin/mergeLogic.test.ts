import { describe, expect, it } from 'vitest';

import { parseMergePlan, planLines } from './mergeLogic';

const preview = {
  from: { id: 'a', slug: 'mg-dup', name: 'MG Dup', review_status: 'approved' },
  into: { id: 'b', slug: 'mg-brand-co', name: 'MG Brand Co', review_status: 'approved' },
  products: 2,
  products_locked: 1,
  aliases_added: ['MG Dup', 'M.G. Dupe'],
  edges: [
    {
      id: 'e1',
      company_slug: 'c1',
      company_name: 'MG Company One',
      relation: 'owner',
      review_status: 'approved',
      valid_to: null,
      action: 'close',
      reason: 'The survivor already has this edge.',
    },
    {
      id: 'e2',
      company_slug: 'c2',
      company_name: 'MG Company Two',
      relation: 'private_label_of',
      review_status: 'pending',
      valid_to: null,
      action: 'move',
      reason: null,
    },
  ],
  certifications: 1,
  certifications_kept: 0,
  document_entities: 0,
  document_entities_kept: 1,
  candidates: 1,
  queue_rows: 3,
  redirected_brands: 1,
  warnings: ['The survivor is pending.'],
};

describe('parseMergePlan', () => {
  it('maps the preview', () => {
    const p = parseMergePlan(preview);
    expect(p.from.slug).toBe('mg-dup');
    expect(p.into.reviewStatus).toBe('approved');
    expect(p.products).toBe(2);
    expect(p.aliasesAdded).toEqual(['MG Dup', 'M.G. Dupe']);
    expect(p.edges.map((e) => e.action)).toEqual(['close', 'move']);
    expect(p.warnings).toHaveLength(1);
    expect(p.changed).toBe(false);
    expect(p.auditId).toBeNull();
  });

  it('reads the merge result and tolerates junk', () => {
    expect(parseMergePlan({ ...preview, changed: true, audit_id: 42 })).toMatchObject({
      changed: true,
      auditId: 42,
    });
    const empty = parseMergePlan(null);
    expect(empty.products).toBe(0);
    expect(empty.edges).toEqual([]);
    expect(empty.from.name).toBe('');
  });
});

describe('planLines', () => {
  it('lists every change', () => {
    const lines = planLines(parseMergePlan(preview));
    expect(lines[0]).toBe('2 products move to MG Brand Co (1 with a locked brand, kept locked).');
    expect(lines[1]).toContain('the aliases "MG Dup", "M.G. Dupe"');
    expect(lines).toContain(
      'Edge owner MG Company One (approved) is closed as superseded: The survivor already has this edge.',
    );
    expect(lines).toContain('Edge private label of MG Company Two (pending) moves to MG Brand Co.');
    expect(lines).toContain('1 certification move too.');
    expect(lines).toContain('1 row the survivor already has stay on MG Dup.');
    expect(lines).toContain('3 open queue rows dismissed.');
    expect(lines).toContain('1 pending candidate superseded.');
    expect(lines.at(-1)).toContain('link-brands sends its spellings to MG Brand Co');
  });

  it('says when there is nothing to move', () => {
    const lines = planLines(
      parseMergePlan({ ...preview, products: 0, aliases_added: [], edges: [], certifications: 0 }),
    );
    expect(lines[0]).toBe('No products to move.');
    expect(lines[1]).toBe('MG Brand Co already answers to every name of MG Dup.');
    expect(lines[2]).toBe('MG Dup has no open owner edges.');
  });
});
