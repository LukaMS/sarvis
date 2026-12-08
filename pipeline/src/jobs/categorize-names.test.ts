import { describe, expect, it } from 'vitest';

import { NAME_RULES, applyCalibration } from '@sarvis/core';

import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  type CategorizeNamesDeps,
  type NameChange,
  type NameRow,
  createCategorizeNamesJob,
  decideName,
} from './categorize-names.ts';
import { listJobNames } from './index.ts';
import { JOB_SOURCE_KEY, type JobOptions, runJob } from './runner.ts';

const JOB_SOURCE: SourceRow = {
  id: 'src-derived',
  key: JOB_SOURCE_KEY,
  verdict: 'use',
  enabled: true,
  rate_limit_per_sec: 1,
};
const silent = createLogger({}, () => {});
const full: JobOptions = { mode: 'full', trigger: 'cli' };

const CATS = new Map([
  ['meat-seafood/sausages/fresh-sausages', 'c-sausage'],
  ['meat-seafood/beef/ground-beef', 'c-beef'],
  ['snacks/chips', 'c-chips'],
  ['dairy-eggs', 'c-dairy'],
  ['pantry', 'c-pantry'],
]);

const row = (over: Partial<NameRow> = {}): NameRow => ({
  id: 'p1',
  name: 'Pork Sausage',
  brand_id: null,
  category_id: null,
  category_rule: null,
  locked_fields: [],
  ...over,
});

describe('decideName', () => {
  const sausage = { slug: 'meat-seafood/sausages/fresh-sausages', code: 11 };

  it('sets the category of an uncategorised row', () => {
    expect(decideName(row(), sausage, CATS)).toEqual({ categoryId: 'c-sausage', rule: 11 });
  });

  it('leaves tag, AI and manual categories alone', () => {
    for (const rule of [1, 50, 90]) {
      expect(
        decideName(row({ category_id: 'c-dairy', category_rule: rule }), sausage, CATS),
      ).toBeUndefined();
    }
  });

  it('does nothing when the row already holds the category and rule', () => {
    expect(
      decideName(row({ category_id: 'c-sausage', category_rule: 11 }), sausage, CATS),
    ).toBeUndefined();
  });

  it('moves a name-rule category when the verdict changes, and clears it when none matches', () => {
    const had = row({ category_id: 'c-dairy', category_rule: 12 });
    expect(decideName(had, sausage, CATS)).toEqual({ categoryId: 'c-sausage', rule: 11 });
    expect(decideName(had, null, CATS)).toEqual({ categoryId: null, rule: null });
    expect(decideName(row(), null, CATS)).toBeUndefined();
  });

  it('throws on a category the taxonomy lacks', () => {
    expect(() => decideName(row(), { slug: 'nope', code: 11 }, CATS)).toThrow(/unknown category/);
  });
});

function memoryDeps(rows: NameRow[], written: NameChange[][] = []): CategorizeNamesDeps {
  return {
    loadCategoryIds: async () => CATS,
    loadBrandCounts: async () => new Map(),
    scan: async (after, limit) =>
      rows
        .filter((r) => after === null || r.id > after)
        .sort((a, b) => a.id.localeCompare(b.id))
        .slice(0, limit),
    async write(changes) {
      written.push(changes);
      for (const c of changes) {
        const r = rows.find((x) => x.id === c.id)!;
        r.category_id = c.category_id;
        r.category_rule = c.category_rule;
      }
      return changes.length;
    },
  };
}

describe('categorize-names job', () => {
  it('is registered', () => {
    expect(listJobNames()).toContain('categorize-names');
  });

  it('sets categories, skips locked rows, and a second run updates nothing', async () => {
    const rows = [
      row({ id: 'p1', name: 'Pork Sausage' }),
      row({ id: 'p2', name: 'Turtles' }),
      row({ id: 'p3', name: 'Lean Ground Beef', locked_fields: ['category_id'] }),
      row({ id: 'p4', name: 'Hot Italian Sausage', category_id: 'c-dairy', category_rule: 1 }),
    ];
    const written: NameChange[][] = [];
    const run = () =>
      runJob(
        createCategorizeNamesJob(memoryDeps(rows, written), {
          rules: applyCalibration(NAME_RULES, {}),
        }),
        full,
        {
          store: createMemoryRunStore({ sources: [JOB_SOURCE] }),
          log: silent,
        },
      );
    const first = await run();
    expect(first.counts.updated).toBe(1);
    expect(first.counts.skipped_locked).toBe(1);
    expect(rows[0]).toMatchObject({ category_id: 'c-sausage', category_rule: 11 });
    expect(rows[1]!.category_id).toBeNull();
    expect(rows[3]).toMatchObject({ category_id: 'c-dairy', category_rule: 1 });
    const second = await run();
    // Only the locked row is read again, and it is still skipped.
    expect(second.counts).toMatchObject({ fetched: 1, updated: 0, skipped_locked: 1 });
  });
});
