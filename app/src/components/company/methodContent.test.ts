import { describe, expect, it } from 'vitest';

import { METHOD_CREDITS } from './methodContent';

const credit = (id: string) => METHOD_CREDITS.find((c) => c.id === id);

// The wording the sources' terms ask for (SOURCES.md): a rewrite of these lines breaks the terms.
describe('METHOD_CREDITS', () => {
  it('has the sentence LDA.gov requires, word for word', () => {
    expect(credit('us-lda')?.text).toContain(
      'Senate Office of Public Records cannot vouch for the data or analyses derived from these data after the data have been retrieved from LDA.gov.',
    );
  });

  it('has the Open Government Licence – Canada statement with a link to the licence', () => {
    expect(credit('ogl-canada')?.text).toContain(
      'Contains information licensed under the Open Government Licence – Canada.',
    );
    expect(credit('ogl-canada')?.url).toBe(
      'https://open.canada.ca/en/open-government-licence-canada',
    );
  });

  it('credits the Competition Bureau and the Mercy For Animals scorecard', () => {
    expect(credit('competition-bureau')?.text).toContain('a copy of the version at its link');
    expect(credit('competition-bureau')?.url).toBe(
      'https://www.canada.ca/en/transparency/terms.html',
    );
    expect(credit('mfa')?.url).toBe('https://mercyforanimals.org/canada-scorecard/');
  });

  it('names each credit once, with an https link', () => {
    expect(new Set(METHOD_CREDITS.map((c) => c.id)).size).toBe(METHOD_CREDITS.length);
    for (const c of METHOD_CREDITS) expect(c.url, c.id).toMatch(/^https:\/\//);
  });
});
