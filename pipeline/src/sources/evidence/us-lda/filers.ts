// Who files lobbying reports in the US for a company on the scoring list (P7.40), read on LDA.gov on
// 2026-12-22. A company with its own lobbyists files as a registrant, whose ID is the join; for one that only
// hires firms, the exact client names the firms use are.
export interface LdaFiler {
  company: string;
  /** Its own registrant ID on LDA.gov, or the client name to search for. */
  query: { registrant_id: number } | { client_name: string };
  /** The client's name in the filings, compared whole; a search by name also gives other companies. */
  clients: readonly string[];
  /** The first filing year in which the company was the parent's. */
  since?: number;
}

/**
 * Not here: Kellanova (registrant 21335; it closed before Mars owned it). No filings for 2025: Empire,
 * Metro, Costco, Lindt, Saputo, Agropur, Nature's Path, Loblaw, Pattison, Federated Co-operatives, Whole
 * Foods, Maple Leaf, Dare, Leclerc, Bimbo, Fairfax, Old Dutch, Bob's Red Mill, Magnum, Nortera.
 */
export const LDA_FILERS: readonly LdaFiler[] = [
  {
    company: 'mondelez-international',
    query: { registrant_id: 401003839 },
    clients: ['MONDELEZ GLOBAL LLC'],
  },
  {
    company: 'the-coca-cola-company',
    query: { registrant_id: 9751 },
    clients: ['COCA-COLA COMPANY'],
  },
  {
    company: 'the-hershey-company',
    query: { registrant_id: 18103 },
    clients: ['HERSHEY COMPANY'],
  },
  { company: 'walmart', query: { registrant_id: 40305 }, clients: ['WALMART INC'] },
  { company: 'pepsico-2', query: { registrant_id: 31202 }, clients: ['PEPSICO INC'] },
  { company: 'nestle-ch', query: { registrant_id: 29037 }, clients: ['NESTLE USA'] },
  {
    company: 'kraft-heinz-2',
    query: { registrant_id: 314192 },
    clients: ['KRAFT HEINZ COMPANY'],
  },
  {
    company: 'mars-incorporated',
    query: { registrant_id: 400459268 },
    clients: ['MARS, INCORPORATED'],
  },
  {
    company: 'ferrero-spa',
    query: { client_name: 'FERRERO' },
    clients: ['FERRERO USA, INC.', 'FERRERO U.S.A., INC.'],
  },
  // Ferrero's since September 2025.
  {
    company: 'wk-kellogg-co',
    query: { registrant_id: 401108109 },
    clients: ['WK KELLOGG CO'],
    since: 2026,
  },
  {
    company: 'general-mills-us',
    query: { registrant_id: 16010 },
    clients: ['GENERAL MILLS SERVICES INC. (FKA GENERAL MILLS)'],
  },
  { company: 'amazon', query: { registrant_id: 54494 }, clients: ['AMAZON.COM SERVICES LLC'] },
  {
    company: 'campbells',
    query: { client_name: 'CAMPBELL' },
    clients: ["THE CAMPBELL'S COMPANY", 'THE CAMPBELLS COMPANY'],
  },
  { company: 'lactalis', query: { client_name: 'LACTALIS' }, clients: ['LACTALIS'] },
  {
    company: 'mccormick-and-company',
    query: { registrant_id: 401108951 },
    clients: ['MCCORMICK & COMPANY, INCORPORATED'],
  },
  {
    company: 'unilever-2',
    query: { registrant_id: 38938 },
    clients: ['UNILEVER UNITED STATES, INC.'],
  },
  {
    company: 'danone-es',
    query: { registrant_id: 401104841 },
    clients: ['DANONE USA PUBLIC BENEFIT CORPORATION (FKA DANONE NORTH AMERICA, PBC)'],
  },
  {
    company: 'conagra-brands-inc',
    query: { registrant_id: 10387 },
    clients: ['CONAGRA BRANDS INC'],
  },
  { company: 'starbucks', query: { registrant_id: 296214 }, clients: ['STARBUCKS CORPORATION'] },
  {
    company: 'restaurant-brands-international',
    query: { registrant_id: 401104809 },
    clients: ['RESTAURANT BRANDS INTERNATIONAL US SERVICES LLC'],
  },
  {
    company: 'keurig-dr-pepper',
    query: { registrant_id: 401105403 },
    clients: ['KEURIG DR PEPPER INC.'],
  },
];
