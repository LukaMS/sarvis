import { describe, expect, it } from 'vitest';

import rubricMd from '../../../../docs/catalog/RUBRIC.md?raw';
import {
  RUBRIC_BANDS,
  RUBRIC_CATEGORIES,
  RUBRIC_RATIONALE,
  RUBRIC_RULE,
  RUBRIC_TERMS,
} from './rubric.ts';
import { RATED_CATEGORIES } from './types.ts';

const md = rubricMd.replace(/\r\n/g, '\n');

describe('rubric text', () => {
  it('is RUBRIC.md word for word', () => {
    for (const text of [RUBRIC_TERMS, RUBRIC_RULE, RUBRIC_BANDS, RUBRIC_RATIONALE]) {
      expect(md).toContain(text);
    }
    for (const c of RATED_CATEGORIES) expect(md).toContain(RUBRIC_CATEGORIES[c].text);
  });

  it('has every category up to its worked examples, and no example', () => {
    for (const c of RATED_CATEGORIES) {
      const { text } = RUBRIC_CATEGORIES[c];
      expect(text).toContain('| Source | G | M | P |');
      expect(text).toContain('**Context only:**');
      expect(text).not.toMatch(/Worked (Good|Poor)/);
    }
    // The prompt must not carry real companies' ratings from the examples.
    const all = Object.values(RUBRIC_CATEGORIES)
      .map((c) => c.text)
      .join('\n');
    expect(all).not.toMatch(
      /→ \*\*(Good|Mixed|Poor)\*\*|Confidence 0\.|Nestl|Saputo|Mondelez|Coca-Cola|Weston/,
    );
  });
});
