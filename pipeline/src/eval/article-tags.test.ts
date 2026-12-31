// P7.26: the measures behind the show rule, on made-up pairs; then the committed labels and saved answers, which
// must still give the threshold the rule uses.
import { existsSync, readFileSync } from 'node:fs';

import type { ArticleAbout, ArticleStance } from '@sarvis/core';
import { describe, expect, it, vi } from 'vitest';

import { SHOW_RULE } from '../jobs/tag-articles.ts';
import {
  type ArticleGoldRow,
  type SavedTag,
  type TagRun,
  askGold,
  compareRuns,
  evaluateTags,
  formatTagReport,
  parseArticleGold,
  pickThreshold,
} from './article-tags.ts';

const HEAD = 'pair_id,company,headline,url,domain,stratum,weight,about,stance,note';
const line = (over: Partial<Record<string, string>> = {}) =>
  Object.values({
    pair_id: 'a-1',
    company: 'metro',
    headline: 'Metro opens a store',
    url: 'https://example.com/1',
    domain: 'example.com',
    stratum: 'subject',
    weight: '2',
    about: 'subject',
    stance: 'neutral',
    note: '',
    ...over,
  }).join(',');

const pair = (
  pairId: string,
  about: ArticleAbout | null,
  stance: ArticleStance = 'neutral',
  weight = 1,
): ArticleGoldRow => ({
  pairId,
  company: 'metro',
  headline: `Headline ${pairId}`,
  url: `https://example.com/${pairId}`,
  domain: 'example.com',
  stratum: 'subject',
  weight,
  about,
  stance,
  note: '',
  split: 'tune',
});
const said = (about: ArticleAbout, stance: ArticleStance = 'neutral'): SavedTag => ({
  about,
  stance,
  categories: [],
});

describe('parseArticleGold', () => {
  it('reads a row, and "unknown" as no label', () => {
    const text = [HEAD, line(), line({ pair_id: 'a-2', url: 'https://x.ca/2', about: 'unknown' })];
    const rows = parseArticleGold(text.join('\n'));
    expect(rows[0]).toMatchObject({
      pairId: 'a-1',
      about: 'subject',
      stance: 'neutral',
      weight: 2,
    });
    expect(rows[1]!.about).toBeNull();
  });

  it.each([
    [{ about: 'maybe' }, /about "maybe"/],
    [{ stance: 'awful' }, /stance "awful"/],
    [{ weight: '0' }, /weight "0"/],
    [{ url: 'example.com' }, /a link/],
  ])('%j is refused', (over, message) => {
    expect(() => parseArticleGold([HEAD, line(over)].join('\n'))).toThrow(message);
  });

  it('refuses a pair given twice, by id or by company and link', () => {
    const other = line({ pair_id: 'a-2' });
    expect(() => parseArticleGold([HEAD, line(), line()].join('\n'))).toThrow(/given twice/);
    expect(() => parseArticleGold([HEAD, line(), other].join('\n'))).toThrow(/given twice/);
  });
});

describe('evaluateTags', () => {
  const gold = [
    pair('1', 'subject'),
    pair('2', 'shared'),
    pair('3', 'market', 'neutral', 3), // the model takes it for news
    pair('4', 'subject', 'bad'), // the model misses the stance
    pair('5', 'subject', 'neutral', 5), // the model takes it for a mention
    pair('6', 'other'),
    pair('7', null),
    pair('8', 'subject'), // no answer
  ];
  const tags: TagRun['tags'] = {
    '1': said('subject'),
    '2': said('shared'),
    '3': said('shared'),
    '4': said('subject'),
    '5': said('mention'),
    '6': said('market'),
    '7': said('subject'),
  };
  const report = evaluateTags(gold, tags);
  const at = (threshold: number) => report.thresholds.find((t) => t.threshold === threshold)!;

  it('leaves out pairs without a label or an answer, and counts them', () => {
    expect(report).toMatchObject({ pairs: 6, unlabelled: 1, unanswered: 1 });
  });

  it('counts news, and shares and products apart, at every threshold that gets a link', () => {
    expect(report.thresholds.map((t) => t.threshold)).toEqual([0.6, 0.8, 1]);
    expect(at(0.6)).toMatchObject({ over: 5, news: 3, about: 4, allNews: 4 });
    expect(at(0.8)).toMatchObject({ over: 4, news: 3, about: 4 });
    expect(at(1)).toMatchObject({ over: 2, news: 2, about: 2 });
  });

  it('weighs each pair by how many candidates it stands for', () => {
    // Over 0.8: pairs 1, 2, 3 and 4 weigh 6, the news among them 3. All news weighs 8.
    expect(at(0.8).weighted.precision).toBeCloseTo(3 / 6);
    expect(at(0.8).weighted.recall).toBeCloseTo(3 / 8);
  });

  it('a critical article called neutral counts against what the rule shows', () => {
    expect(at(1)).toMatchObject({ neutral: 2, neutralRight: 1 });
    expect(report.stance).toEqual({ neutral: { neutral: 3, bad: 1 } });
  });

  it('lists what is wrong among the linked ones', () => {
    expect(report.wrong.map((w) => w.row.pairId)).toEqual(['3', '4']);
    const text = formatTagReport('tune', report);
    expect(text).toContain('6 pairs (1 without a label, 1 without an answer)');
    expect(text).toContain('WRONG 4 metro "Headline 4": said subject/neutral, truth subject/bad');
  });
});

describe('pickThreshold', () => {
  const rows = (n: number, about: ArticleAbout, truth: ArticleAbout, from = 0) =>
    Array.from({ length: n }, (_, i) => ({
      gold: pair(`${about}-${truth}-${from + i}`, truth),
      tag: said(about),
    }));
  const pick = (all: { gold: ArticleGoldRow; tag: SavedTag }[]) =>
    pickThreshold(
      evaluateTags(
        all.map((r) => r.gold),
        Object.fromEntries(all.map((r) => [r.gold.pairId, r.tag])),
      ),
    );

  it('takes the lowest that reaches 95%', () => {
    const good = [...rows(19, 'shared', 'shared'), ...rows(1, 'subject', 'other')];
    expect(pick(good)).toBe(0.6);
    expect(pick([...good, ...rows(5, 'market', 'market')])).toBe(0.8);
  });

  it('is null when none does, or nothing was linked', () => {
    expect(pick(rows(3, 'subject', 'other'))).toBeNull();
    expect(pick(rows(3, 'mention', 'subject'))).toBeNull();
  });
});

describe('askGold', () => {
  it('asks one company per call, ten articles at most, and keeps the answers by pair', async () => {
    const gold = [
      ...Array.from({ length: 12 }, (_, i) => pair(`m-${i}`, 'subject')),
      { ...pair('c-1', 'subject'), company: 'costco' },
    ];
    const sizes: number[] = [];
    const ai = {
      call: vi.fn(async (request: { messages: { content: string }[] }) => {
        const asked = request.messages[1]!.content.split('\n').filter((l) => l.startsWith('{"n":'));
        sizes.push(asked.length);
        const answers = asked.map((_, i) => ({
          n: i + 1,
          about: 'shared',
          stance: 'bad',
          categories: ['labour'],
        }));
        return { ok: true, data: { answers }, callId: 1 };
      }),
    };
    const company = (name: string) => ({ name, legalName: null, aliases: [], brands: [] });
    const companies = new Map([
      ['metro', company('Metro')],
      ['costco', company('Costco')],
    ]);
    const { tags, calls } = await askGold(ai as never, gold, companies, 'a/model');
    expect(sizes).toEqual([10, 2, 1]);
    expect(calls).toBe(3);
    expect(Object.keys(tags)).toHaveLength(13);
    expect(tags['c-1']).toEqual({ about: 'shared', stance: 'bad', categories: ['labour'] });
    await expect(askGold(ai as never, gold, new Map(), 'a/model')).rejects.toThrow(
      /no company metro/,
    );
  });
});

describe('compareRuns', () => {
  it('counts the pairs both runs answered', () => {
    const a = { '1': said('subject'), '2': said('market'), '3': said('subject', 'bad') };
    const b = { '1': said('shared'), '2': said('mention'), '3': said('subject') };
    expect(compareRuns(a, b, ['1', '2', '3', '4'])).toEqual({
      both: 3,
      about: 1,
      linked: 2,
      stance: 2,
    });
  });
});

describe('the committed gold set', () => {
  const file = (name: string) => new URL(`../../../docs/catalog/gold/${name}`, import.meta.url);
  const goldFile = file('article_tags.csv');
  const runsFile = file('article_tags_runs.json');

  // Off until it is measured; on, it has to be what the labels say.
  it('gives the threshold the show rule uses', () => {
    if (!existsSync(goldFile) || !existsSync(runsFile)) {
      expect(SHOW_RULE).toBeNull();
      return;
    }
    const gold = parseArticleGold(readFileSync(goldFile, 'utf8'));
    const [run] = JSON.parse(readFileSync(runsFile, 'utf8')) as TagRun[];
    const half = (split: string) =>
      evaluateTags(
        gold.filter((g) => g.split === split),
        run!.tags,
      );
    const threshold = pickThreshold(half('tune'));
    const test = half('test').thresholds.find((t) => t.threshold === threshold);
    const holds = test !== undefined && test.over > 0 && test.news / test.over >= 0.95;
    if (!holds) expect(SHOW_RULE).toBeNull();
    else if (SHOW_RULE) {
      expect(SHOW_RULE).toEqual({
        minRelevance: threshold,
        model: run!.model,
        promptVersion: run!.prompt,
      });
    }
  });
});
