import { describe, expect, it } from 'vitest';

import { pdfOf } from './pdf.fixture.ts';
import { flatPage, hasText, paragraphsOf, pdfPages, sentencesOf } from './pdf.ts';

describe('pdf', () => {
  it('reads the text page by page and leaves the bytes usable', async () => {
    const bytes = pdfOf([['Our report', 'We checked (all) sites.'], ['Page two']]);
    const pages = await pdfPages(bytes);
    expect(pages.map(flatPage)).toEqual(['Our report We checked (all) sites.', 'Page two']);
    expect(await pdfPages(bytes)).toEqual(pages);
  });

  it('refuses what is not a PDF', async () => {
    await expect(pdfPages(Buffer.from('<html>Not found</html>'))).rejects.toThrow();
  });

  it('knows a scan by its lack of text, unreadable letters included', () => {
    const page = 'A page with words. '.repeat(20);
    expect(hasText([page])).toBe(true);
    expect(hasText([page, '', '', '', '', ''])).toBe(false);
    expect(hasText(['\ue001'.repeat(500)])).toBe(false);
  });

  it('ends a paragraph at a heading, a bullet, a numbered line and an unreadable line', () => {
    const page = [
      'Risks in our supply chain',
      'We buy cocoa and sugar from many countries, and some of them have a higher risk of',
      'child labour than others.',
      '• The first point is a line as long as the other lines of this page, more or less, so',
      '2 Footnotes start with their number, which is not a part of the sentence before them',
      'This line is long and is followed by one the font of the file has made unreadable, so',
      '\ue001\ue002\ue003',
      'the rest of it is not joined to the line before, whatever it says there in the report.',
    ].join('\n');
    expect(paragraphsOf(page).map((p) => p.slice(0, 20))).toEqual([
      'Risks in our supply ',
      'We buy cocoa and sug',
      'The first point is a',
      '2 Footnotes start wi',
      'the rest of it is no',
    ]);
  });

  it('splits sentences, but not at an abbreviation', () => {
    expect(sentencesOf('Acme Inc. Canada has 3 sites. All were audited.2 None failed.')).toEqual([
      'Acme Inc. Canada has 3 sites.',
      'All were audited.2',
      'None failed.',
    ]);
  });
});
