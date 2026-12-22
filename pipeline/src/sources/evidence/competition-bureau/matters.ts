// What the Competition Bureau's releases say about the companies on the scoring list, read by hand.
//
// READ_ON is the day up to which the feed was gone through. The headlines and teasers of all releases, and the
// full text of those about an agreement, a penalty, a case or an investigation, were searched for the listed
// companies and their main units; the releases that name one were read.
// After reading newer ones (the run names them), add an entry here if one is about a listed company, and move
// READ_ON. An entry changes nothing until the next `run competition-bureau`.
//
// How a release is classed (RUBRIC §1):
//   serious  a conviction or guilty plea; a penalty, fine or settlement of 1 million dollars or more; the
//            company's admission of conduct a court has penalised in the same matter
//   lesser   a consent agreement or order, or a penalty under 1 million
//   none     context: an investigation, a warrant, a promise nobody can enforce, a proposal that was dropped,
//            a later step in a matter whose finding has its own release
// The conduct belongs to the company that owned the unit when it happened, so Canada Bread's plea is Maple Leaf
// Foods' and not Grupo Bimbo's.

export const READ_ON = '2026-12-22';

export interface About {
  /** The company's slug. */
  company: string;
  /** Who the release names, and why that is this company. */
  named: string;
  finding: 'none' | 'lesser' | 'serious';
  /** Our own words, one line (D-173). It may not copy the release. */
  summary: string;
}

export interface Release {
  /** After `/en/competition-bureau/news/`. */
  path: string;
  /**
   * The matter. Releases with one matter count as one source (D-176), and so does a company event with this
   * title (`matterOf`), which is how a company's own admission of it would be entered.
   */
  matter: string;
  about: readonly About[];
}

export const RELEASES: readonly Release[] = [
  {
    path: '2023/06/canada-bread-sentenced-to-50-million-fine-after-pleading-guilty-to-fixing-wholesale-bread-prices.html',
    matter: 'Bread price-fixing',
    about: [
      {
        company: 'maple-leaf-foods',
        named: 'Maple Leaf Foods, owner of Canada Bread when the prices were fixed',
        finding: 'serious',
        summary:
          'Canada Bread, which Maple Leaf Foods owned at the time, pleaded guilty to four counts of fixing bread prices with a competitor in 2007 and 2011, and a court fined it $50 million. Maple Leaf Foods itself was still under investigation and had not been charged.',
      },
      {
        company: 'loblaw-companies',
        named: 'Loblaw Companies Limited',
        finding: 'serious',
        summary:
          'Loblaw had announced in 2017 that it took part in the bread price-fixing for which Canada Bread was fined $50 million; it was given immunity from prosecution in return for cooperating.',
      },
      {
        company: 'george-weston-limited',
        named: 'George Weston Limited, parent of Weston Foods and Loblaw',
        finding: 'serious',
        summary:
          'Two George Weston companies, Weston Foods and Loblaw, had announced in 2017 that they took part in the bread price-fixing for which Canada Bread was fined $50 million; the group was given immunity from prosecution in return for cooperating.',
      },
      {
        company: 'sobeys',
        named: 'Sobeys Inc.',
        finding: 'none',
        summary:
          'Sobeys was searched and was still under investigation over bread prices when Canada Bread was fined; the release reports no charge or finding against it.',
      },
      {
        company: 'metro',
        named: 'Metro Inc.',
        finding: 'none',
        summary:
          'Metro was searched and was still under investigation over bread prices when Canada Bread was fined; the release reports no charge or finding against it.',
      },
      {
        company: 'walmart-canada',
        named: 'Wal-Mart Canada Corporation',
        finding: 'none',
        summary:
          'Walmart Canada was searched and was still under investigation over bread prices when Canada Bread was fined; the release reports no charge or finding against it.',
      },
    ],
  },
  {
    path: '2026/09/competition-bureau-reaches-agreement-with-sobeys-parent-company-empire-to-address-grocery-property-controls.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'empire-company',
        named: 'Empire, parent company of Sobeys',
        finding: 'lesser',
        summary:
          'Empire signed a binding consent agreement to stop enforcing or creating land restrictions that keep rival grocers out, and to limit exclusivity clauses in its leases.',
      },
    ],
  },
  {
    path: '2026/09/backgrounder-competition-bureau-reaches-agreement-with-sobeys-parent-company-empire-to-address-grocery-property-controls.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'empire-company',
        named: 'Empire, parent company of Sobeys',
        finding: 'lesser',
        summary:
          "Terms of Empire's consent agreement: no land restrictions against rivals, no lease clauses against specialty food shops, and none enforced against other grocers in 19 local markets.",
      },
    ],
  },
  {
    path: '2026/06/competition-bureau-advances-investigation-into-sobeys-use-of-property-controls-across-canada.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'empire-company',
        named: 'Empire Company Limited, parent company of Sobeys',
        finding: 'none',
        summary:
          'A court ordered Empire to hand over records on its property controls across Canada; the investigation had reached no conclusion at that point.',
      },
    ],
  },
  {
    path: '2025/06/competition-bureau-monitors-loblaws-commitment-to-end-property-controls.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'loblaw-companies',
        named: 'Loblaw',
        finding: 'none',
        summary:
          'Loblaw promised of its own accord to end its property controls in Canada, and the Bureau said it would watch whether that happens.',
      },
    ],
  },
  {
    path: '2025/06/backgrounder-competition-bureau-monitors-loblaws-commitment-to-end-property-controls.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'loblaw-companies',
        named: 'Loblaw',
        finding: 'none',
        summary:
          'What Loblaw promised: no more land restrictions against rivals, and fewer exclusivity clauses in its leases, some of them dropped only in Halifax and where it runs the only grocery store.',
      },
    ],
  },
  {
    path: '2025/01/competition-bureau-takes-action-to-protect-competition-in-the-grocery-industry-in-an-alberta-community.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'empire-company',
        named: 'Empire Company Limited, parent company of Sobeys',
        finding: 'none',
        summary:
          'After the Bureau stepped in, Empire agreed to lift a restriction that kept other grocers off a site in Crowsnest Pass, Alberta.',
      },
    ],
  },
  {
    path: '2024/06/competition-bureau-advances-investigations-into-sobeys-and-loblaws-use-of-property-controls.html',
    matter: 'Grocery property controls',
    about: [
      {
        company: 'empire-company',
        named: "Sobeys' parent company",
        finding: 'none',
        summary:
          'A court ordered Empire to hand over records on its property controls in Halifax; the investigation had reached no conclusion at that point.',
      },
      {
        company: 'george-weston-limited',
        named: "Loblaw's parent company",
        finding: 'none',
        summary:
          "A court ordered George Weston, Loblaw's parent, to hand over records on property controls in Halifax; the investigation had reached no conclusion at that point.",
      },
    ],
  },
  {
    path: '2022/01/keurig-canada-to-pay-3-million-penalty-to-settle-competition-bureaus-concerns-over-coffee-pod-recycling-claims.html',
    matter: 'Keurig recycling claims',
    about: [
      {
        company: 'keurig-dr-pepper',
        named: 'Keurig Canada Inc., its Canadian subsidiary',
        finding: 'serious',
        summary:
          'Keurig Canada agreed to pay a $3 million penalty, and to change its packaging, after the Bureau concluded that its claims about recycling coffee pods were false or misleading in many places.',
      },
    ],
  },
  {
    path: '2022/08/competition-bureau-takes-action-to-resolve-competition-issues-with-the-sale-of-husky-brand-gas-stations-in-southern-ontario-and-western-canada.html',
    matter: 'Husky gas stations',
    about: [
      {
        company: 'federated-co-operatives',
        named: 'Federated Co-operatives Limited (FCL)',
        finding: 'lesser',
        summary:
          'FCL signed a consent agreement to sell one Husky gas station and leave several others to another buyer, because its purchase would have reduced local competition for fuel.',
      },
    ],
  },
  {
    path: '2021/07/competition-bureau-reaches-agreement-with-federated-co-operatives-limited-and-blairs-on-their-proposed-joint-venture.html',
    matter: "Federated Co-operatives and Blair's joint venture",
    about: [
      {
        company: 'federated-co-operatives',
        named: 'Federated Co-operatives Limited (FCL)',
        finding: 'lesser',
        summary:
          "FCL signed a consent agreement before its farm supply joint venture with Blair's could go ahead, to settle the Bureau's competition concerns.",
      },
    ],
  },
  {
    path: '2022/01/competition-bureau-preserves-competition-in-sale-of-crop-inputs-in-lipton-saskatchewan.html',
    matter: "Federated Co-operatives and Blair's joint venture",
    about: [
      {
        company: 'federated-co-operatives',
        named: 'Federated Co-operatives Limited (FCL)',
        finding: 'none',
        summary:
          "The Bureau approved the buyer of the Lipton, Saskatchewan business that FCL's 2021 agreement on the Blair's joint venture required to be sold.",
      },
    ],
  },
  {
    path: '2020/02/competition-bureau-obtains-court-orders-to-advance-agricultural-investigation.html',
    matter: 'Farm supplies investigation',
    about: [
      {
        company: 'federated-co-operatives',
        named: 'Federated Co-operatives Limited',
        finding: 'none',
        summary:
          'A court ordered Federated Co-operatives and six other suppliers to hand over records, over claims that they refused to supply a new farm products seller; the investigation had reached no conclusion at that point.',
      },
    ],
  },
  {
    path: '2019/02/competition-bureau-approves-transfer-of-interests-in-10-quebec-pharmacies-from-metro-to-familiprix-mckesson.html',
    matter: 'Metro and Jean Coutu merger',
    about: [
      {
        company: 'metro',
        named: 'METRO Inc.',
        finding: 'none',
        summary:
          'The Bureau approved the buyer of the interests in 10 Quebec pharmacies that Metro had agreed to give up when it bought Jean Coutu in 2018.',
      },
    ],
  },
  {
    path: '2020/08/competition-bureau-seeks-input-from-market-participants-to-inform-an-ongoing-investigation-of-amazon.html',
    matter: 'Amazon marketplace rules',
    about: [
      {
        company: 'amazon',
        named: 'Amazon',
        finding: 'none',
        summary:
          'The Bureau asked sellers for information on whether rules on Amazon.ca keep prices up elsewhere or favour its own offers; the investigation had reached no conclusion at that point.',
      },
    ],
  },
  {
    path: '2025/07/competition-bureau-advances-investigation-of-amazons-marketplace-fair-pricing-policy.html',
    matter: 'Amazon marketplace rules',
    about: [
      {
        company: 'amazon',
        named: 'Amazon',
        finding: 'none',
        summary:
          'A court ordered Amazon to hand over records on its power to penalise sellers over their prices; the investigation had reached no conclusion at that point.',
      },
    ],
  },
  {
    path: '2024/06/competition-bureau-continues-its-investigation-into-amazons-marketing-practices.html',
    matter: 'Amazon reviews and ratings',
    about: [
      {
        company: 'amazon',
        named: 'Amazon',
        finding: 'none',
        summary:
          'A second court order required Amazon to hand over records on claims that may rest on unreliable reviews and ratings; the investigation had reached no conclusion at that point.',
      },
    ],
  },
  {
    path: '2026/08/competition-bureau-seeks-to-block-norteras-proposed-acquisition-of-bgs-green-giant-and-le-sieur-canadian-vegetable-business.html',
    matter: 'Nortera and Green Giant merger',
    about: [
      {
        company: 'nortera',
        named: 'Nortera Foods Inc.',
        finding: 'none',
        summary:
          'The Bureau asked the Competition Tribunal to stop Nortera from buying the Green Giant and Le Sieur vegetable brands in Canada, expecting the deal to raise prices; the Tribunal had not ruled.',
      },
    ],
  },
  {
    path: '2026/08/backgrounder-competition-bureau-seeks-to-block-norteras-proposed-acquisition-of-bgs-green-giant-and-le-sieur-canadian-vegetable-business.html',
    matter: 'Nortera and Green Giant merger',
    about: [
      {
        company: 'nortera',
        named: 'Nortera Foods Inc.',
        finding: 'none',
        summary:
          "Background on the Bureau's case against Nortera's purchase of Green Giant and Le Sieur: one company would have held a large share of the canned and frozen vegetable supply.",
      },
    ],
  },
  {
    path: '2026/10/statement-by-the-interim-commissioner-of-competition-on-the-abandoned-nortera-bg-foods-canada-merger.html',
    matter: 'Nortera and Green Giant merger',
    about: [
      {
        company: 'nortera',
        named: 'Nortera',
        finding: 'none',
        summary:
          'Nortera and B&G Foods dropped the Green Giant and Le Sieur deal after the Bureau had challenged it, so the Tribunal never ruled.',
      },
    ],
  },
];
