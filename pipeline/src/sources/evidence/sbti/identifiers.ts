// The LEI (and ISIN) of the companies looked up at SBTi. The catalog has no column for them, and a name
// is never enough to join on (D-198). Read on 2026-12-22:
//   - the LEI from GLEIF's register (https://api.gleif.org/api/v1/lei-records, CC0), where the legal name,
//     city and country are the company's;
//   - the ISIN from the company's own Wikidata item (P946), for the listed ones.
// One entry per rated company: the scoring list's top parents, and the arm for the four groups in D-188. A
// subsidiary isn't looked up: a target is set for the whole group, and a row of its own is mostly from
// before the parent owned it (Kellanova, Clif Bar).

export interface Identifiers {
  lei?: string;
  isin?: string;
  /** SBTi's name for the row, when it isn't one of our names for the company. */
  as?: string;
}

export const IDENTIFIERS: Readonly<Record<string, Identifiers>> = {
  // SBTi's row is for both; its LEI is Sobeys Inc.'s and its ISIN is Empire's.
  'empire-company': {
    lei: '549300VL84UPTQX2XR75',
    isin: 'CA2918434077',
    as: 'Empire Company Limited and Sobeys Inc.',
  },
  'wittington-investments-ca': { lei: '549300R25W68J4VI0N29' },
  'loblaw-companies': { lei: '5493008LN3O1DIDTSH67', isin: 'CA5394811015' },
  metro: { lei: '549300KQ7DCG4IXSNW78', isin: 'CA59162N1096' },
  walmart: { lei: 'Y87794H0US1R65VBXU25', isin: 'US9311421039' },
  'pattison-food-group': { lei: '254900831YDNTUX6AS25' },
  costco: { lei: '29DX7H14B9S6O3FD6V18', isin: 'US22160K1051' },
  'pepsico-2': { lei: 'FJSUNZKFNQ5YPJ5OT455', isin: 'US7134481081' },
  'nestle-ch': { lei: 'KY37LUS27QQX7BB93L28', isin: 'CH0038863350' },
  'kraft-heinz-2': { lei: '9845007488EC87F5AF14', isin: 'US5007541064' },
  'mondelez-international': { lei: '549300DV9GIB88LZ5P30', isin: 'US6092071058' },
  'mars-incorporated': { lei: '54930073HKEO6GZBSS03' },
  // The group's holding, which sets its targets (SCORING_LIST, row 12).
  'ferrero-spa': { lei: '529900BGTKMS0M5TCA40', as: 'Ferrero International S.A.' },
  'general-mills-us': { lei: '2TGYMUGI08PO8X8L6150', isin: 'US3703341046' },
  'federated-co-operatives': { lei: '54930079BR6HSPNCST09' },
  'the-coca-cola-company': { lei: 'UWJKFUJFZ02DKWI3RY53', isin: 'US1912161007' },
  amazon: { lei: 'ZXTILKJKG63JELOEG630', isin: 'US0231351067' },
  'maple-leaf-foods': { lei: '549300LX07S5J8F76F37', isin: 'CA5649051078' },
  'lindt-and-sprungli': {
    lei: '529900JYJNNOKKAGK736',
    isin: 'CH0010570759',
    as: 'Chocoladefabriken Lindt & Sprüngli AG',
  },
  campbells: { lei: '5493007JDSMX8Z5Z1902', isin: 'US1344291091' },
  'dare-foods': { lei: '5493002E6H5KBZ77M970' },
  'biscuits-leclerc': { lei: '549300N8E34N2P8DSS40' },
  saputo: { lei: '549300HH4U1DPY0TBT90', isin: 'CA8029121057' },
  // SBTi's row has the ISIN only.
  'the-hershey-company': { lei: '21X2CX66SU2BR6QTAD08', isin: 'US4278661081' },
  // SBTi has a row "Lactalis" (France) with neither key, so it isn't joined.
  lactalis: { lei: '9695001K2B8Q8CDK6H67' },
  'mccormick-and-company': { lei: '549300JQQA6MQ4OJP259', isin: 'US5797802064' },
  'unilever-2': { lei: '549300MKFYEKVRWML317', isin: 'GB00B10RZP78' },
  'grupo-bimbo': { lei: '5493000RIXURZEBFEV60', isin: 'MXP495211262' },
  // SBTi's row for McCain Foods carries Danone's ISIN; its name keeps it out.
  'danone-es': { lei: '969500KMUQ2B6CBAF162', isin: 'FR0000120644' },
  'fairfax-financial': { lei: 'GLS7OQD0WOEDI8YAP031', isin: 'CA3039011026' },
  'recipe-unlimited': { lei: '254900ESQJQ6K1SK3H11' },
  agropur: { lei: '549300WQ6VZ30NE1T488' },
  'conagra-brands-inc': { lei: '54930035UDEIH090K650', isin: 'US2058871029' },
  starbucks: { lei: 'OQSJ1DU9TAOC51A47K68', isin: 'US8552441094' },
  'old-dutch-foods': { lei: '549300XRRKZITH3W0S95' },
  'bobs-red-mill': { lei: '5493003IGNDVBHLGPZ06' },
  'restaurant-brands-international': { lei: '5299009RXTX9DN9AKJ98', isin: 'CA76131D1033' },
  'the-magnum-ice-cream-company': { lei: '25490052LLF3XH6G9847', isin: 'NL0015002MS2' },
  'natures-path': { lei: '549300XP9V77YOKPJG89' },
  nortera: { lei: '98450092F7B0C51E5E22' },
  'keurig-dr-pepper': { lei: 'DYTQ8KRTKO7Y2BVU5K74', isin: 'US49271V1008' },
};
// Not looked up: Jim Pattison Group, Whole Foods Market and Summerhill Market have no LEI at GLEIF under
// their name.
