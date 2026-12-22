// The parts every evidence source shares: text and passages, the rubric's signals, names and websites.
import { describe, expect, it } from 'vitest';

import { looseNameKey, websiteHost } from './companies.ts';
import {
  type PolicyCover,
  bbfawSignal,
  benchmarkSignal,
  editionCounts,
  scorecardSignal,
} from './signals.ts';
import { assertVerbatim, leadingSentences, textOfHtml } from './text.ts';

describe('evidence: text', () => {
  it('reads HTML as a reader does', () => {
    expect(
      textOfHtml(
        '<style>p{}</style><p>Scored 18<span>/100</span></p><p>Tom &amp; Jerry&#39;s&nbsp;x</p><!-- no -->',
      ),
    ).toBe("Scored 18/100 Tom & Jerry's x");
    // Decoded once: an escaped entity stays as the page shows it.
    expect(textOfHtml('&amp;lt;')).toBe('&lt;');
  });

  it('refuses a passage that is not word for word in the text', () => {
    expect(() => assertVerbatim('It paid a fine.', ['paid a fine'])).not.toThrow();
    expect(() => assertVerbatim('It paid a fine.', ['paid the fine'])).toThrow(/Not in the stored/);
  });

  it('cuts at a sentence, or at a word when the first sentence is too long', () => {
    expect(leadingSentences('One. Two.', 100)).toBe('One. Two.');
    expect(leadingSentences('One two. Three four.', 12)).toBe('One two.');
    expect(leadingSentences('One two three four', 9)).toBe('One two');
  });
});

describe('evidence: signals (RUBRIC v1)', () => {
  it('bands a benchmark score', () => {
    expect([100, 50, 49.9, 20, 19.9, 0].map(benchmarkSignal)).toEqual([
      'G',
      'G',
      'M',
      'M',
      'P',
      'P',
    ]);
  });

  it('counts an edition for four years', () => {
    expect(editionCounts('2026-01-27', '2030-01-27T00:00:00Z')).toBe(true);
    expect(editionCounts('2026-01-27', '2030-01-28T00:00:00Z')).toBe(false);
  });

  it('bands a BBFAW tier', () => {
    expect([1, 2, 3, 4, 5, 6].map(bbfawSignal)).toEqual(['G', 'G', 'M', 'M', 'P', 'P']);
  });

  it('reads the scorecard facts of the 2026 edition', () => {
    const signal = (
      cageFreePolicy: PolicyCover,
      cageFreeDeadline: number | null,
      cageFreePercent: number | null,
      betterChickenPolicy: PolicyCover,
    ) =>
      scorecardSignal(
        { cageFreePolicy, cageFreeDeadline, cageFreePercent, betterChickenPolicy },
        2026,
      );
    expect(signal('full', 2025, 81.7, 'full')).toBe('G'); // Nestlé
    expect(signal('full', null, 100, 'partial')).toBe('M'); // Campbell's: a partial policy isn't enough for G
    expect(signal('full', null, 100, 'none')).toBe('M'); // Starbucks
    expect(signal('full', 2025, 67, 'none')).toBe('M'); // Kraft Heinz
    expect(signal('full', 2025, 74, 'full')).toBe('M');
    expect(signal('partial', 2025, 17.5, 'none')).toBe('P'); // Sobeys: its own deadline has passed
    expect(signal('partial', 2025, 25, 'none')).toBe('M');
    expect(signal('partial', 2026, 14, 'none')).toBe('M'); // Metro: its deadline hasn't
    expect(signal('none', null, 22.6, 'none')).toBe('P'); // Costco
    expect(signal('none', null, null, 'none')).toBe('P'); // Federated Co-operatives
    expect(signal('full', 2025, null, 'full')).toBe('M');
  });
});

describe('evidence: companies', () => {
  it('compares names without punctuation, accents and "and"', () => {
    expect(looseNameKey("Sobey's")).toBe(looseNameKey('Sobeys'));
    expect(looseNameKey('Lindt & Sprüngli')).toBe(looseNameKey('lindt sprungli'));
    expect(looseNameKey('Metro')).not.toBe(looseNameKey('Metro AG Germany'));
  });

  it('reads the host of a website', () => {
    expect(websiteHost('https://www.Saputo.com/en')).toBe('saputo.com');
    expect(websiteHost('saputo')).toBeNull();
    expect(websiteHost('mailto:a')).toBeNull();
    expect(websiteHost(null)).toBeNull();
  });
});
