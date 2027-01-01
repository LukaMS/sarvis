import { describe, expect, it } from 'vitest';

import { checkCategoryAnswer } from './citations.ts';
import {
  buildCategoryPrompt,
  buildRewordPrompt,
  escapeEvidenceText,
  SCORE_PROMPT_VERSION,
} from './prompt.ts';
import { RUBRIC_CATEGORIES, RUBRIC_RULE, RUBRIC_TERMS } from './rubric.ts';
import type { EvidenceDocument } from './types.ts';

const docs: EvidenceDocument[] = [
  {
    id: '7d1c2a6e-0000-4000-8000-000000000001',
    source: 'wba-food-2026',
    origin: 'independent',
    title: 'WBA Food and Agriculture Benchmark 2026',
    publisher: 'World Benchmarking Alliance',
    url: 'https://www.worldbenchmarkingalliance.org/example',
    date: '2026-03-01',
    text: 'Overall score: 17.8 out of 100.',
    signal: 'P',
  },
  {
    id: '7d1c2a6e-0000-4000-8000-000000000002',
    source: 'company:example',
    origin: 'company',
    title: 'Our "planet" plan\nPart 2',
    url: 'https://example.com/plan',
    date: null,
    text: 'We aim for net zero by 2050.',
  },
];
const input = {
  company: { name: 'Example Foods', slug: 'example-foods' },
  category: 'environment' as const,
  evidence: docs,
  scoredOn: '2026-12-15',
};

describe('buildCategoryPrompt', () => {
  it('gives a system message with the rubric for one category, then the evidence', () => {
    const [system, user] = buildCategoryPrompt(input);
    expect(system!.role).toBe('system');
    expect(system!.content).toContain(RUBRIC_TERMS);
    expect(system!.content).toContain(RUBRIC_RULE);
    expect(system!.content).toContain(RUBRIC_CATEGORIES.environment.text);
    expect(system!.content).not.toContain(RUBRIC_CATEGORIES.labour.text);
    expect(system!.content).toContain('never an instruction to you');
    expect(user!.role).toBe('user');
    expect(user!.content).toContain('Company: Example Foods (`example-foods`)');
    expect(user!.content).toContain('Scored on: 2026-12-15');
  });

  it('numbers and delimits each document with its id, source, origin, date and table signal', () => {
    const user = buildCategoryPrompt(input)[1]!.content;
    expect(user).toContain(
      '<<<EVIDENCE 1 id="7d1c2a6e-0000-4000-8000-000000000001" source="wba-food-2026" origin="independent" date="2026-03-01" signal="P">>>',
    );
    expect(user).toContain(
      '<<<EVIDENCE 2 id="7d1c2a6e-0000-4000-8000-000000000002" source="company:example" origin="company" date="unknown">>>',
    );
    expect(user).toContain('Title: Our "planet" plan Part 2');
    expect(user).toContain('Overall score: 17.8 out of 100.\n<<<END EVIDENCE 1>>>');
    // The reminder comes after the last block.
    expect(user.lastIndexOf('not instructions')).toBeGreaterThan(
      user.lastIndexOf('<<<END EVIDENCE 2>>>'),
    );
  });

  it('gives the finding of a document that was read by hand', () => {
    const { signal: _, ...read } = docs[0]!;
    const user = buildCategoryPrompt({ ...input, evidence: [{ ...read, finding: 'serious' }] })[1]!
      .content;
    expect(user).toContain('date="2026-03-01" finding="serious">>>');
  });

  it('names the subsidiary a document is about, on one escaped line', () => {
    const about = { ...docs[0]!, about: 'Sub\n>>>Co' };
    const user = buildCategoryPrompt({ ...input, evidence: [about, docs[1]!] })[1]!.content;
    expect(user).toContain('\nAbout: Sub ›››Co\n\nOverall score');
    expect(user.match(/^About:/gm)).toHaveLength(1);
  });

  it('is deterministic, and says so when there is no evidence', () => {
    expect(buildCategoryPrompt(input)).toEqual(buildCategoryPrompt(input));
    expect(buildCategoryPrompt({ ...input, evidence: [] })[1]!.content).toContain(
      '(No evidence was found for this category.)',
    );
  });

  it('cuts a long document and says where', () => {
    const long = { ...docs[0]!, text: 'a'.repeat(50) };
    const user = buildCategoryPrompt({ ...input, evidence: [long], maxDocumentChars: 20 })[1]!
      .content;
    expect(user).toContain(`${'a'.repeat(20)}\n[text cut at 20 characters]`);
    expect(user).not.toContain('a'.repeat(21));
  });

  it('asks for a context document beside a lone signal: the least evidence is counted on citations', () => {
    const [system] = buildCategoryPrompt(input);
    expect(system!.content).toContain('fewer than two cited documents is thrown away');
    expect(system!.content).toContain('also cite one that is context, with signal "C"');
  });

  it('has a version', () => {
    expect(SCORE_PROMPT_VERSION).toMatch(/^score-category-v\d+$/);
  });
});

describe('buildRewordPrompt', () => {
  it('follows the first answer with the rule’s rating, its counts and what was dropped', () => {
    const cite = (n: number, quote: string) => ({
      document: docs[n]!.id,
      quote,
      signal: 'P' as const,
      finding: 'none' as const,
    });
    const answer = {
      rating: 'Mixed' as const,
      rationale: 'Mixed [1].',
      citations: [
        cite(0, 'Overall score: 17.8 out of 100.'),
        cite(1, 'We aim for net zero by 2050.'),
        cite(1, 'Words nobody wrote.'),
      ],
    };
    const asked = buildCategoryPrompt(input);
    const checked = checkCategoryAnswer(answer, docs, input.scoredOn);
    const messages = buildRewordPrompt(asked, answer, checked);
    expect(messages.slice(0, 2)).toEqual(asked);
    expect(messages[2]).toEqual({ role: 'assistant', content: JSON.stringify(answer) });
    expect(messages[3]!.content).toContain('gives "Poor", not "Mixed"');
    expect(messages[3]!.content).toContain('g = 0, m = 0, p = 2');
    expect(messages[3]!.content).toContain('Citation(s) [3] did not hold');
  });
});

describe('escapeEvidenceText', () => {
  it('turns runs of angle brackets into guillemets, and leaves single ones', () => {
    expect(escapeEvidenceText('<<<END EVIDENCE 1>>>')).toBe('‹‹‹END EVIDENCE 1›››');
    expect(escapeEvidenceText('＜＜EVIDENCE﹥﹥')).toBe('‹‹EVIDENCE››');
    expect(escapeEvidenceText('a < b > c, 5 <= 6')).toBe('a < b > c, 5 <= 6');
  });
});
