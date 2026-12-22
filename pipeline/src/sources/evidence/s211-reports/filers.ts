// Which entity files the Supply Chains Act report of a company on the scoring list (P7.40). The register has
// no company number, only the names of a report's authors, so each name below was read in the 2024 to 2026
// collections and its link to our company in the report itself (2026-12-22). A name is compared whole.
export interface S211Filer {
  /** The nearest company of ours the report speaks for. */
  company: string;
  /** The author's name as the register writes it, in each spelling it has. */
  authors: readonly string[];
  /** What the author is to the company; it goes into the evidence's `matched_on`. */
  is: string;
}

const ITSELF = 'the company itself';
const CANADA = 'its Canadian company';

/**
 * Not here, on purpose:
 *   Coca-Cola Canada Bottling Limited   an independent bottler, not The Coca-Cola Company's
 *   Kellanova Canada Inc.               its reports (2024, 2025) are from before Mars owned it
 *   Canada Packers Inc.                 spun off from Maple Leaf Foods in October 2025
 *   Groupe J.L. Leclerc inc.            not the biscuit maker
 * None found: Summerhill Market, Bob's Red Mill, The Magnum Ice Cream Company.
 */
export const S211_FILERS: readonly S211Filer[] = [
  { company: 'empire-company', authors: ['Empire Company Limited'], is: ITSELF },
  { company: 'metro', authors: ['Metro inc.'], is: ITSELF },
  { company: 'costco', authors: ['Costco Wholesale Canada Ltd.'], is: CANADA },
  { company: 'mondelez-international', authors: ['Mondelez Canada Inc.'], is: CANADA },
  // With The Coca-Cola Company as a joint author.
  { company: 'the-coca-cola-company', authors: ['Coca-Cola Ltd.'], is: CANADA },
  { company: 'lindt-and-sprungli', authors: ['Lindt & Sprüngli (Canada) Inc.'], is: CANADA },
  { company: 'the-hershey-company', authors: ['The Hershey Company'], is: ITSELF },
  { company: 'saputo', authors: ['Saputo Inc.'], is: ITSELF },
  { company: 'agropur', authors: ['Agropur Cooperative', 'Agropur Coopérative'], is: ITSELF },
  // Filed by Manna Food Company Ltd. for the group, with Nature's Path as a joint author.
  {
    company: 'natures-path',
    authors: ["Nature's Path Foods Inc.", 'Natures Path Foods Inc.'],
    is: ITSELF,
  },
  { company: 'loblaw-companies', authors: ['Loblaw Companies Limited'], is: ITSELF },
  { company: 'walmart-canada', authors: ['Wal-Mart Canada Corp.'], is: ITSELF },
  { company: 'pattison-food-group', authors: ['Pattison Food Group Ltd.'], is: ITSELF },
  { company: 'pepsico-2', authors: ['PepsiCo Canada ULC'], is: CANADA },
  { company: 'nestle-ch', authors: ['Nestlé Canada Inc.'], is: CANADA },
  { company: 'kraft-heinz-2', authors: ['Kraft Heinz Canada ULC'], is: CANADA },
  { company: 'mars-incorporated', authors: ['Mars Canada Inc.'], is: CANADA },
  { company: 'ferrero-spa', authors: ['Ferrero Canada Limited'], is: CANADA },
  { company: 'ferrara-candy-company', authors: ['Ferrara Candy Company'], is: ITSELF },
  { company: 'jelly-belly', authors: ['Jelly Belly Candy Company'], is: ITSELF },
  // Ferrero's since September 2025; its 2026 report says so.
  { company: 'wk-kellogg-co', authors: ['WK Kellogg Canada Corp.'], is: CANADA },
  { company: 'general-mills-us', authors: ['General Mills Canada Corporation'], is: CANADA },
  { company: 'federated-co-operatives', authors: ['Federated Co-operatives Limited'], is: ITSELF },
  { company: 'amazon', authors: ['Amazon.com.ca ULC'], is: CANADA },
  { company: 'whole-foods-market', authors: ['Whole Foods Market Canada, Inc.'], is: CANADA },
  { company: 'maple-leaf-foods', authors: ['Maple Leaf Foods Inc.'], is: ITSELF },
  { company: 'campbells', authors: ['Campbell Company of Canada'], is: CANADA },
  { company: 'dare-foods', authors: ['Dare Foods Limited'], is: ITSELF },
  { company: 'biscuits-leclerc', authors: ['Biscuits Leclerc Ltée'], is: ITSELF },
  { company: 'lactalis', authors: ['Lactalis Canada Inc.'], is: CANADA },
  { company: 'mccormick-and-company', authors: ['La Cie McCormick Canada Co.'], is: CANADA },
  { company: 'unilever-2', authors: ['Unilever Canada Inc.'], is: CANADA },
  { company: 'bimbo-canada', authors: ['Canada Bread Company, Limited'], is: ITSELF },
  { company: 'danone-es', authors: ['Danone Inc.'], is: CANADA },
  { company: 'fairfax-financial', authors: ['Fairfax Financial Holdings Limited'], is: ITSELF },
  { company: 'recipe-unlimited', authors: ['Recipe Unlimited Corporation'], is: ITSELF },
  { company: 'conagra-brands-inc', authors: ['Conagra Brands Canada Inc.'], is: CANADA },
  { company: 'starbucks', authors: ['Starbucks Coffee Canada, Inc.'], is: CANADA },
  {
    company: 'old-dutch-foods',
    authors: ['Old Dutch Foods Ltd.', 'Old Dutch Foods Limited'],
    is: CANADA,
  },
  {
    company: 'restaurant-brands-international',
    authors: ['Restaurant Brands International Inc.'],
    is: ITSELF,
  },
  { company: 'nortera', authors: ['Nortera Foods Inc.'], is: ITSELF },
  { company: 'keurig-dr-pepper', authors: ['Keurig Dr Pepper Inc.'], is: ITSELF },
];
