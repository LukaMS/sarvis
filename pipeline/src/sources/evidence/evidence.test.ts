// The parts every evidence source shares: text and passages, the rubric's signals, names and websites.
import { describe, expect, it } from 'vitest';

import { looseNameKey, websiteHost } from './companies.ts';
import { benchmarkSignal, editionCounts } from './signals.ts';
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
