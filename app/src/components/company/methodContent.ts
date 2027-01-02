// The text of the method page (/method, P7.12): how a Sarvis rating is made and how to challenge one.
// Plain-words version of docs/catalog/RUBRIC.md v2. A change that changes what a rule says needs the
// rubric to change first; wording fixes don't. The owner approves this text (DECISIONS, P7.12).
import type { RatedCategory } from '../../lib/catalog/rating';

export type MethodBlock =
  | { kind: 'p'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'categories' }
  | { kind: 'ratings' }
  | { kind: 'contact' }
  | { kind: 'credits' };

export interface MethodSection {
  id: string;
  title: string;
  blocks: MethodBlock[];
}

export const METHOD_INTRO =
  'A Sarvis rating is our opinion of a company, based on the sources it lists. This page explains what we rate, where the evidence comes from, how a rating is made and checked, and how to tell us when we got something wrong.';

export const CATEGORY_DESCRIPTIONS: Record<RatedCategory, string> = {
  environment:
    'Climate, pollution and land use, in the company’s own operations and its supply chain.',
  animal_welfare:
    'How farm animals in the supply chain are treated: housing, breeding, transport and slaughter, and the policies behind them.',
  labour:
    'Workers in the company and its supply chain: pay, health and safety, the right to join a union, and forced and child labour.',
  human_rights:
    'The company’s effect on people beyond its own workers, such as communities, land, water and Indigenous peoples, and how it checks for harm.',
  politics_tax:
    'Political influence and fair dealing: lobbying and political spending, the tax the company pays, and competition-law findings such as price-fixing.',
};

export const RATING_MEANINGS: { rating: 'Good' | 'Mixed' | 'Poor'; text: string }[] = [
  {
    rating: 'Good',
    text: 'At least one independent source points to a good record, and none points to a poor one.',
  },
  {
    rating: 'Mixed',
    text: 'The sources point both ways, or only to a middling record.',
  },
  {
    rating: 'Poor',
    text: 'At least one independent source points to a poor record and none points to a good one. A serious finding in the last 10 years is always Poor: a criminal conviction or guilty plea, or a fine or settlement of 1 million dollars or more.',
  },
];

export const METHOD_SECTIONS: MethodSection[] = [
  {
    id: 'what',
    title: 'What we rate',
    blocks: [
      {
        kind: 'p',
        text: 'We rate companies, not single products. The company is usually the one at the top of the ownership chain. Its brands, products and the companies it owns show its rating, marked “Rated as part of” that company, unless one of them has a rating of its own.',
      },
      { kind: 'p', text: 'Each company is rated in five categories:' },
      { kind: 'categories' },
      {
        kind: 'p',
        text: 'We don’t rate a product’s healthiness, nutrition, food safety, price or quality, and we don’t rate stores or the people who work in them.',
      },
    ],
  },
  {
    id: 'ratings',
    title: 'What Good, Mixed and Poor mean',
    blocks: [
      { kind: 'ratings' },
      {
        kind: 'p',
        text: 'A category needs at least two documents, one of them independent, before we rate it. With less, it reads “not enough evidence”. That is not a Mixed rating, and it doesn’t mean the company’s record is clean.',
      },
      {
        kind: 'p',
        text: 'The overall score counts Good as 100, Mixed as 50 and Poor as 0, and averages the categories that are rated. It needs at least three rated categories, and it is shown as a letter grade from A+ to F.',
      },
    ],
  },
  {
    id: 'evidence',
    title: 'Where the evidence comes from',
    blocks: [
      {
        kind: 'list',
        items: [
          'Independent sources: benchmarks that assess companies (such as the World Benchmarking Alliance and the Business Benchmark on Farm Animal Welfare), courts and regulators (such as the Competition Bureau of Canada), government data, audited figures in financial filings, and the news.',
          'What a company says about itself, such as a sustainability report or its own policy, is shown as the company’s statement. It never raises a rating. What a company admits against itself, such as a fine it discloses, does count.',
          'Allegations, lawsuits that haven’t been decided and investigations are not counted. Neither is a company’s absence from a list.',
          'Every rating lists its sources with links, so you can read them yourself, and shows the date it was made.',
        ],
      },
    ],
  },
  {
    id: 'how',
    title: 'How a rating is made and checked',
    blocks: [
      {
        kind: 'list',
        items: [
          'We collect the documents and keep a copy of each one.',
          'An AI model reads them one category at a time, drafts a rating and quotes the documents it relies on.',
          'Our code checks every quote against the stored document and drops any quote it can’t find. Where a source gives a number or a tier, such as a benchmark score, fixed rules set the rating, not the model.',
          'A person at Sarvis reviews every rating before it is shown. Nothing the AI drafts is shown without that review.',
        ],
      },
    ],
  },
  {
    id: 'parent',
    title: 'Ratings carried from a parent company',
    blocks: [
      {
        kind: 'p',
        text: 'Most grocery brands belong to a few large companies, and the evidence is usually about the parent. So a brand or a company it owns shows its parent’s rating, with a link to it. If the company has its own rating, that one is shown instead. A company is judged on what it, and the businesses it owned at the time, did.',
      },
    ],
  },
  {
    id: 'when',
    title: 'When a rating is redone',
    blocks: [
      {
        kind: 'p',
        text: 'A company is rated again when new evidence about it arrives, when our rules change, or a year after its rating was reviewed. The current rating stays until a person approves the new one. A rating not reviewed for two years reads “Rated in <year>, being reviewed”.',
      },
    ],
  },
  {
    id: 'limits',
    title: 'The limits',
    blocks: [
      {
        kind: 'list',
        items: [
          'We rate only from evidence we can cite. Many companies, private ones especially, publish little, so some categories stay unrated.',
          'Most benchmarks measure what a company discloses and how it manages a risk, not conditions on the ground.',
          'Evidence ages. A rating reflects the sources and the date it lists.',
          'People and models make mistakes. If you find one, tell us (below).',
        ],
      },
    ],
  },
  {
    id: 'opinion',
    title: 'Fact and opinion',
    blocks: [
      {
        kind: 'p',
        text: 'The sources report facts: a score, a fine, a court decision. The rating is Sarvis’s opinion of what those facts show, reached with the rules on this page. Read the sources and make up your own mind.',
      },
    ],
  },
  {
    id: 'corrections',
    title: 'Corrections and disputes',
    blocks: [
      {
        kind: 'p',
        text: 'If you think a rating is wrong, or a source is wrong or out of date, email us. Companies are welcome to write too. Please name the company and the category, and include a link to a source that supports the correction.',
      },
      { kind: 'contact' },
      {
        kind: 'p',
        text: 'A person reads every message. If the evidence changes the rating under these rules, we redo the rating, and the new one is reviewed before it is shown. If it doesn’t, we reply and tell you why.',
      },
    ],
  },
  {
    id: 'credits',
    title: 'Sources and credits',
    blocks: [{ kind: 'credits' }],
  },
];

/** Attribution lines the sources' terms ask for (SOURCES.md, D-173, D-174). */
export const METHOD_CREDITS: { id: string; text: string; url: string }[] = [
  {
    id: 'wba',
    text: 'World Benchmarking Alliance benchmarks, licensed CC BY 4.0.',
    url: 'https://www.worldbenchmarkingalliance.org/disclaimer',
  },
  {
    id: 'bbfaw',
    text: 'Business Benchmark on Farm Animal Welfare (BBFAW).',
    url: 'https://www.bbfaw.com/',
  },
  {
    id: 'mfa',
    text: 'Mercy For Animals: Canada Animal Welfare Scorecard.',
    url: 'https://mercyforanimals.org/canada-scorecard/',
  },
  {
    id: 'sbti',
    text: 'Target data: Science Based Targets initiative.',
    url: 'https://sciencebasedtargets.org/',
  },
  {
    id: 'competition-bureau',
    text: 'Competition Bureau Canada news releases. Each title is a copy of the version at its link; any summary is Sarvis’s own.',
    url: 'https://www.canada.ca/en/transparency/terms.html',
  },
  {
    id: 'ogl-canada',
    text: 'Contains information licensed under the Open Government Licence – Canada. This includes Public Safety Canada’s collection of Supply Chains Act reports.',
    url: 'https://open.canada.ca/en/open-government-licence-canada',
  },
  {
    id: 'ogl-ontario',
    text: 'Contains information licensed under the Open Government Licence – Ontario.',
    url: 'https://www.ontario.ca/page/open-government-licence-ontario',
  },
  {
    id: 'lobbying',
    text: 'Contains information licensed under the Open Data Licence Agreement — Office of the Commissioner of Lobbying.',
    url: 'https://open.canada.ca/data/en/dataset/70ef2117-1095-4d77-80eb-b87f2bada2a4',
  },
  {
    id: 'us-lda',
    // The second sentence is LDA.gov's, word for word. No Senate seal (SOURCES S57).
    text: 'US lobbying reports from LDA.gov, read on the date shown with each source. Senate Office of Public Records cannot vouch for the data or analyses derived from these data after the data have been retrieved from LDA.gov.',
    url: 'https://lda.gov/',
  },
  {
    id: 'ogl-uk',
    text: 'Contains public sector information licensed under the Open Government Licence v3.0 (UK).',
    url: 'https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/',
  },
  {
    id: 'gdelt',
    text: 'News links: GDELT Project.',
    url: 'https://www.gdeltproject.org/',
  },
  {
    id: 'wikipedia',
    text: 'Company summaries from Wikipedia, licensed CC BY-SA 4.0.',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/',
  },
];
