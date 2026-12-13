import { describe, expect, it } from 'vitest';

import type { ReviewItem } from '../db/writers/review.ts';
import { createLogger } from '../log.ts';
import { createMemoryRunStore } from '../runs/store.ts';
import type { SourceRow } from '../sources/source.ts';
import {
  DEFUNCT_OWNER_PRIORITY,
  type DefunctEdge,
  createDefunctOwnersJob,
  queueItem,
} from './defunct-owners.ts';
import { listJobNames } from './index.ts';
import { JOB_SOURCE_KEY, runJob } from './runner.ts';

const JOB_SOURCE: SourceRow = {
  id: 'src-derived',
  key: JOB_SOURCE_KEY,
  verdict: 'use',
  enabled: true,
  rate_limit_per_sec: 1,
};
const silent = createLogger({}, () => {});

const edge = (id: string, over: Partial<DefunctEdge> = {}): DefunctEdge => ({
  edge_table: 'brand_ownership',
  edge_id: id,
  subject_slug: 'heinz',
  subject_name: 'Heinz',
  relation: 'owner',
  company_slug: 'h-j-heinz-company',
  company_name: 'H. J. Heinz Company',
  successor_slug: null,
  successor_name: null,
  ...over,
});

describe('defunct-owners', () => {
  it('names the successor when there is one', () => {
    const q = queueItem(
      edge('e1', { successor_slug: 'kraft-heinz', successor_name: 'Kraft Heinz' }),
    );
    expect(q).toMatchObject({
      item_type: 'brand_ownership',
      item_table: 'brand_ownership',
      item_id: 'e1',
      priority: DEFUNCT_OWNER_PRIORITY,
    });
    expect(q.reason).toContain('Owner no longer exists');
    expect(q.reason).toContain('kraft-heinz');
  });

  it('says so when no successor is known, and queues parent edges as company_ownership', () => {
    const q = queueItem(edge('e2', { edge_table: 'company_ownership' }));
    expect(q.item_type).toBe('company_ownership');
    expect(q.reason).toContain('no successor');
  });

  it('is registered', () => {
    expect(listJobNames()).toContain('defunct-owners');
  });

  it('queues each edge once: a second run reads nothing', async () => {
    const queuedIds = new Set<string>();
    const all = [edge('a'), edge('b', { edge_table: 'company_ownership' })];
    const deps = {
      loadEdges: async () => all.filter((e) => !queuedIds.has(e.edge_id)),
      queue: async (items: ReviewItem[]) => {
        items.forEach((i) => queuedIds.add(i.item_id));
        return items.length;
      },
    };
    const store = createMemoryRunStore({ sources: [JOB_SOURCE] });
    const run = () =>
      runJob(
        createDefunctOwnersJob(deps),
        { mode: 'full', trigger: 'cli' },
        { store, log: silent },
      );
    const r1 = await run();
    expect(r1.counts).toMatchObject({ inserted: 2 });
    expect(queuedIds.size).toBe(2);
    const r2 = await run();
    expect(r2.counts).toMatchObject({ fetched: 0, inserted: 0 });
  });
});
