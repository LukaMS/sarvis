// The generic-item seed (P4.28, D-107): items with no barcode and no brand (bananas, chicken
// breast), one list of reference data like the taxonomy. Each sits in a sold-loose leaf of the
// taxonomy (`categories.sold_loose`, D-090), has an English and a French name, and receipt
// spellings the matcher (P4.18) reads as aliases. Names come from the leaf names and the StatCan
// table 18-10-0245-01 product list; the aliases are plain-English and French receipt spellings
// (plural, singular, common variety). No PLU codes (the IFPS terms are unchecked, see
// GENERIC_ITEMS.md). Bump GENERIC_ITEMS_VERSION when the list changes.

export const GENERIC_ITEMS_VERSION = '1.0.0';
export const GENERIC_ITEMS_METHOD_VERSION = `generic-items@${GENERIC_ITEMS_VERSION}`;
/** Where the list is documented; stored as each row's `source_url`. */
export const GENERIC_ITEMS_SOURCE_URL =
  'https://github.com/LukaMS/sarvis/blob/main/docs/catalog/GENERIC_ITEMS.md';

export interface GenericItemSeed {
  /** Stable key; the stored `external_id` is `generic:<key>`. Lower-case, hyphens. */
  key: string;
  /** Slug of a taxonomy leaf with `sold_loose`. */
  category: string;
  name: string;
  nameFr: string;
  /** Receipt spellings, English and French, lower-case, without the name itself. */
  aliases: readonly string[];
}

type Row = readonly [key: string, name: string, nameFr: string, aliases: string];

/** `aliases` is a `;`-separated string, to keep the list short to read. */
const items = (category: string, rows: readonly Row[]): GenericItemSeed[] =>
  rows.map(([key, name, nameFr, aliases]) => ({
    key,
    category,
    name,
    nameFr,
    aliases: aliases
      .split(';')
      .map((a) => a.trim())
      .filter(Boolean),
  }));

export const GENERIC_ITEMS: readonly GenericItemSeed[] = [
  // ---- Produce: fruit ------------------------------------------------------------------------
  ...items('produce/fruits/apples', [
    ['apples', 'Apples', 'Pommes', 'apple;pomme;apples bag;pommes sac'],
    ['gala-apples', 'Gala apples', 'Pommes Gala', 'gala apple;gala;pomme gala'],
    ['honeycrisp-apples', 'Honeycrisp apples', 'Pommes Honeycrisp', 'honeycrisp;honeycrisp apple'],
    [
      'granny-smith-apples',
      'Granny Smith apples',
      'Pommes Granny Smith',
      'granny smith;granny smith apple',
    ],
    ['mcintosh-apples', 'McIntosh apples', 'Pommes McIntosh', 'mcintosh;mac apples;mcintosh apple'],
  ]),
  ...items('produce/fruits/bananas', [
    ['bananas', 'Bananas', 'Bananes', 'banana;banane;bananas organic;banane bio'],
  ]),
  ...items('produce/fruits/berries', [
    ['strawberries', 'Strawberries', 'Fraises', 'strawberry;fraise;strawberries pint'],
    ['blueberries', 'Blueberries', 'Bleuets', 'blueberry;bleuet;myrtilles'],
    ['raspberries', 'Raspberries', 'Framboises', 'raspberry;framboise'],
    ['blackberries', 'Blackberries', 'Mûres', 'blackberry;mure;mures'],
    ['cranberries', 'Cranberries', 'Canneberges', 'cranberry;canneberge'],
  ]),
  ...items('produce/fruits/citrus', [
    ['oranges', 'Oranges', 'Oranges', 'orange;navel orange;navel oranges'],
    ['lemons', 'Lemons', 'Citrons', 'lemon;citron'],
    ['limes', 'Limes', 'Limes', 'lime;citron vert'],
    ['grapefruit', 'Grapefruit', 'Pamplemousses', 'pink grapefruit;pamplemousse'],
    [
      'mandarins',
      'Mandarins',
      'Mandarines',
      'mandarin;clementines;clementine;clémentines;mandarine',
    ],
  ]),
  ...items('produce/fruits/grapes', [
    [
      'grapes',
      'Grapes',
      'Raisins',
      'grape;raisin;red grapes;green grapes;raisins rouges;raisins verts',
    ],
  ]),
  ...items('produce/fruits/pears', [
    ['pears', 'Pears', 'Poires', 'pear;poire;bartlett pears;anjou pears;bosc pears'],
  ]),
  ...items('produce/fruits/melons', [
    ['watermelon', 'Watermelon', 'Melon d’eau', 'watermelon whole;melon eau;pastèque;pasteque'],
    ['cantaloupe', 'Cantaloupe', 'Cantaloup', 'cantaloupe melon;cantaloup'],
    ['honeydew', 'Honeydew melon', 'Melon miel', 'honeydew;melon miel'],
  ]),
  ...items('produce/fruits/stone-fruit', [
    ['peaches', 'Peaches', 'Pêches', 'peach;peche;peches'],
    ['nectarines', 'Nectarines', 'Nectarines', 'nectarine'],
    ['plums', 'Plums', 'Prunes', 'plum;prune'],
    ['cherries', 'Cherries', 'Cerises', 'cherry;cerise;bing cherries'],
    ['apricots', 'Apricots', 'Abricots', 'apricot;abricot'],
  ]),
  ...items('produce/fruits/avocados', [
    ['avocados', 'Avocados', 'Avocats', 'avocado;avocat;hass avocado;avocado ripe'],
  ]),
  ...items('produce/fruits/tropical-fruit', [
    ['pineapple', 'Pineapple', 'Ananas', 'pineapple fresh;ananas frais'],
    ['mangoes', 'Mangoes', 'Mangues', 'mango;mangue;mangos'],
    ['kiwi', 'Kiwi', 'Kiwis', 'kiwis;kiwifruit;kiwi fruit'],
    ['papaya', 'Papaya', 'Papaye', 'papayas;papaye'],
    ['pomegranate', 'Pomegranate', 'Grenade', 'pomegranates;grenade fruit'],
  ]),

  // ---- Produce: vegetables -------------------------------------------------------------------
  ...items('produce/vegetables/potatoes', [
    [
      'potatoes',
      'Potatoes',
      'Pommes de terre',
      'potato;pomme de terre;russet potatoes;white potatoes;patates',
    ],
    [
      'yellow-potatoes',
      'Yellow potatoes',
      'Pommes de terre jaunes',
      'yukon gold;yukon gold potatoes;yellow flesh potatoes',
    ],
    [
      'baby-potatoes',
      'Baby potatoes',
      'Petites pommes de terre',
      'mini potatoes;new potatoes;potatoes baby',
    ],
  ]),
  ...items('produce/vegetables/sweet-potatoes', [
    ['sweet-potatoes', 'Sweet potatoes', 'Patates douces', 'sweet potato;patate douce;yams;yam'],
  ]),
  ...items('produce/vegetables/onions-garlic', [
    ['onions', 'Onions', 'Oignons', 'onion;oignon;yellow onions;cooking onions'],
    ['red-onions', 'Red onions', 'Oignons rouges', 'red onion;oignon rouge'],
    [
      'green-onions',
      'Green onions',
      'Oignons verts',
      'green onion;scallions;scallion;shallots green;echalotes vertes',
    ],
    ['garlic', 'Garlic', 'Ail', 'garlic bulb;garlic head;tete ail'],
    ['shallots', 'Shallots', 'Échalotes', 'shallot;echalote'],
  ]),
  ...items('produce/vegetables/carrots-root-vegetables', [
    ['carrots', 'Carrots', 'Carottes', 'carrot;carotte;carrots bag;baby carrots'],
    ['beets', 'Beets', 'Betteraves', 'beet;beetroot;betterave'],
    ['parsnips', 'Parsnips', 'Panais', 'parsnip;panais'],
    ['turnips', 'Turnips', 'Navets', 'turnip;rutabaga;navet'],
    ['radishes', 'Radishes', 'Radis', 'radish;radis'],
    ['ginger', 'Ginger root', 'Gingembre', 'ginger;fresh ginger;gingembre frais'],
  ]),
  ...items('produce/vegetables/tomatoes', [
    [
      'tomatoes',
      'Tomatoes',
      'Tomates',
      'tomato;tomate;field tomatoes;tomatoes on the vine;tomatoes vine',
    ],
    ['roma-tomatoes', 'Roma tomatoes', 'Tomates Roma', 'roma tomato;plum tomatoes;tomate roma'],
    [
      'cherry-tomatoes',
      'Cherry tomatoes',
      'Tomates cerises',
      'cherry tomato;grape tomatoes;tomate cerise',
    ],
  ]),
  ...items('produce/vegetables/peppers', [
    [
      'bell-peppers',
      'Bell peppers',
      'Poivrons',
      'bell pepper;poivron;red pepper;green pepper;yellow pepper;peppers sweet',
    ],
    [
      'jalapeno-peppers',
      'Jalapeño peppers',
      'Piments jalapeño',
      'jalapeno;jalapeno pepper;jalapenos',
    ],
    [
      'hot-peppers',
      'Hot peppers',
      'Piments forts',
      'chili peppers;chilli peppers;piment fort;hot pepper',
    ],
  ]),
  ...items('produce/vegetables/cucumbers', [
    ['cucumbers', 'Cucumbers', 'Concombres', 'cucumber;concombre;english cucumber;mini cucumbers'],
  ]),
  ...items('produce/vegetables/lettuce', [
    [
      'romaine-lettuce',
      'Romaine lettuce',
      'Laitue romaine',
      'romaine;romaine hearts;laitue romaine coeurs',
    ],
    ['iceberg-lettuce', 'Iceberg lettuce', 'Laitue iceberg', 'iceberg;iceberg lettuce head'],
    [
      'leaf-lettuce',
      'Leaf lettuce',
      'Laitue frisée',
      'green leaf lettuce;red leaf lettuce;laitue feuille;boston lettuce',
    ],
  ]),
  ...items('produce/vegetables/leafy-greens', [
    ['spinach', 'Spinach', 'Épinards', 'spinach fresh;epinards;baby spinach bulk'],
    ['kale', 'Kale', 'Chou frisé', 'kale bunch;chou kale'],
    ['swiss-chard', 'Swiss chard', 'Bette à carde', 'chard;bette a carde'],
    ['arugula', 'Arugula', 'Roquette', 'rocket;arugula bunch'],
    ['bok-choy', 'Bok choy', 'Bok choy', 'pak choi;pak choy;baby bok choy'],
  ]),
  ...items('produce/vegetables/broccoli-cauliflower', [
    ['broccoli', 'Broccoli', 'Brocoli', 'broccoli crown;broccoli crowns;broccoli bunch'],
    ['cauliflower', 'Cauliflower', 'Chou-fleur', 'cauliflower head;chou fleur'],
    [
      'brussels-sprouts',
      'Brussels sprouts',
      'Choux de Bruxelles',
      'brussel sprouts;choux bruxelles',
    ],
  ]),
  ...items('produce/vegetables/cabbage', [
    ['green-cabbage', 'Green cabbage', 'Chou vert', 'cabbage;cabbage green;chou'],
    ['red-cabbage', 'Red cabbage', 'Chou rouge', 'cabbage red'],
    ['napa-cabbage', 'Napa cabbage', 'Chou napa', 'chinese cabbage;chou chinois'],
  ]),
  ...items('produce/vegetables/celery', [
    ['celery', 'Celery', 'Céleri', 'celery stalks;celery bunch;celery hearts;celeri'],
  ]),
  ...items('produce/vegetables/squash', [
    ['zucchini', 'Zucchini', 'Courgettes', 'zucchinis;courgette;green zucchini'],
    ['butternut-squash', 'Butternut squash', 'Courge musquée', 'butternut;courge butternut'],
    ['acorn-squash', 'Acorn squash', 'Courge poivrée', 'acorn;courge acorn'],
    ['spaghetti-squash', 'Spaghetti squash', 'Courge spaghetti', 'spaghetti squash whole'],
    ['pumpkin', 'Pumpkin', 'Citrouille', 'pumpkins;pie pumpkin;courge citrouille'],
  ]),
  ...items('produce/vegetables/mushrooms', [
    [
      'white-mushrooms',
      'White mushrooms',
      'Champignons blancs',
      'mushrooms;button mushrooms;champignons;mushrooms white',
    ],
    [
      'cremini-mushrooms',
      'Cremini mushrooms',
      'Champignons cremini',
      'crimini;brown mushrooms;baby bella;champignons bruns',
    ],
    [
      'portobello-mushrooms',
      'Portobello mushrooms',
      'Champignons portobello',
      'portabello;portobello;portobella',
    ],
    ['shiitake-mushrooms', 'Shiitake mushrooms', 'Champignons shiitake', 'shiitake;shitake'],
  ]),
  ...items('produce/vegetables/beans-peas-corn', [
    [
      'green-beans',
      'Green beans',
      'Haricots verts',
      'string beans;beans green;french beans;beans french;haricots',
    ],
    ['sweet-corn', 'Sweet corn', 'Maïs sucré', 'corn;corn on the cob;ear of corn;epi de mais;mais'],
    ['snap-peas', 'Snap peas', 'Pois mange-tout', 'sugar snap peas;snow peas;pois mangetout'],
    ['asparagus', 'Asparagus', 'Asperges', 'asparagus bunch;asperge'],
  ]),
  ...items('produce/vegetables/fresh-herbs', [
    ['parsley', 'Parsley', 'Persil', 'fresh parsley;flat leaf parsley;curly parsley;parsley bunch'],
    ['cilantro', 'Cilantro', 'Coriandre', 'fresh cilantro;coriander fresh;cilantro bunch'],
    ['basil', 'Basil', 'Basilic', 'fresh basil;basilic frais'],
    ['dill', 'Dill', 'Aneth', 'fresh dill;aneth frais'],
    ['mint', 'Mint', 'Menthe', 'fresh mint;menthe fraiche'],
    ['thyme', 'Thyme', 'Thym', 'fresh thyme;thym frais'],
  ]),

  // ---- Meat and seafood ----------------------------------------------------------------------
  ...items('meat-seafood/beef/ground-beef', [
    [
      'ground-beef',
      'Ground beef',
      'Boeuf haché',
      'lean ground beef;medium ground beef;regular ground beef;boeuf hache;hamburger meat;gr beef',
    ],
  ]),
  ...items('meat-seafood/beef/steaks', [
    [
      'beef-steak',
      'Beef steak',
      'Steak de boeuf',
      'steak;sirloin steak;striploin;strip loin steak;ribeye;rib eye steak;t bone steak;steak boeuf',
    ],
    [
      'beef-tenderloin',
      'Beef tenderloin',
      'Filet de boeuf',
      'filet mignon;tenderloin steak;filet boeuf',
    ],
    ['flank-steak', 'Flank steak', 'Bavette', 'flank;bavette de boeuf'],
  ]),
  ...items('meat-seafood/beef/roasts', [
    [
      'beef-roast',
      'Beef roast',
      'Rôti de boeuf',
      'pot roast;oven roast;prime rib roast;rôti boeuf;roti boeuf;rib roast',
    ],
  ]),
  ...items('meat-seafood/beef/stewing', [
    [
      'stewing-beef',
      'Stewing beef',
      'Boeuf à ragoût',
      'beef stew meat;stew beef;boeuf a ragout;beef cubes',
    ],
  ]),
  ...items('meat-seafood/pork/chops-loin', [
    [
      'pork-chops',
      'Pork chops',
      'Côtelettes de porc',
      'pork chop;pork loin chops;cotelettes de porc;boneless pork chops',
    ],
    ['pork-tenderloin', 'Pork tenderloin', 'Filet de porc', 'pork loin;tenderloin pork;filet porc'],
  ]),
  ...items('meat-seafood/pork/ribs', [
    [
      'pork-ribs',
      'Pork ribs',
      'Côtes levées de porc',
      'baby back ribs;spare ribs;side ribs;cotes levees;back ribs',
    ],
  ]),
  ...items('meat-seafood/pork/shoulder-roasts', [
    [
      'pork-shoulder',
      'Pork shoulder roast',
      'Rôti d’épaule de porc',
      'pork butt;pork butt roast;pork shoulder;roti epaule porc',
    ],
  ]),
  ...items('meat-seafood/pork/ground-pork', [
    ['ground-pork', 'Ground pork', 'Porc haché', 'minced pork;porc hache'],
  ]),
  ...items('meat-seafood/poultry/whole-chicken', [
    [
      'whole-chicken',
      'Whole chicken',
      'Poulet entier',
      'chicken whole;whole fryer;roasting chicken;poulet entier frais',
    ],
  ]),
  ...items('meat-seafood/poultry/chicken-breasts', [
    [
      'chicken-breast',
      'Chicken breast',
      'Poitrine de poulet',
      'chicken breasts;boneless skinless chicken breast;bnls skls chicken breast;chix breast;poitrines de poulet;chicken breast fillet',
    ],
  ]),
  ...items('meat-seafood/poultry/chicken-thighs', [
    [
      'chicken-thighs',
      'Chicken thighs',
      'Hauts de cuisse de poulet',
      'chicken thigh;boneless chicken thighs;bone in chicken thighs;cuisses de poulet;haut de cuisse',
    ],
  ]),
  ...items('meat-seafood/poultry/chicken-drumsticks', [
    [
      'chicken-drumsticks',
      'Chicken drumsticks',
      'Pilons de poulet',
      'drumsticks;chicken legs;pilons;chicken drumstick',
    ],
  ]),
  ...items('meat-seafood/poultry/chicken-wings', [
    [
      'chicken-wings',
      'Chicken wings',
      'Ailes de poulet',
      'wings;chicken wing;ailes poulet;fresh wings',
    ],
  ]),
  ...items('meat-seafood/poultry/ground-poultry', [
    ['ground-chicken', 'Ground chicken', 'Poulet haché', 'minced chicken;poulet hache'],
    ['ground-turkey', 'Ground turkey', 'Dinde hachée', 'minced turkey;dinde hachee;turkey ground'],
  ]),
  ...items('meat-seafood/poultry/turkey', [
    ['whole-turkey', 'Whole turkey', 'Dinde entière', 'turkey whole;fresh turkey;dinde entiere'],
    [
      'turkey-breast',
      'Turkey breast',
      'Poitrine de dinde',
      'turkey breast roast;turkey cutlets;poitrine dinde',
    ],
  ]),
  ...items('meat-seafood/poultry/duck-other', [
    ['duck', 'Duck', 'Canard', 'whole duck;duck breast;canard entier;magret'],
  ]),
  ...items('meat-seafood/sausages/fresh-sausages', [
    [
      'pork-sausages',
      'Pork sausages',
      'Saucisses de porc',
      'sausages;italian sausage;mild italian sausage;hot italian sausage;breakfast sausage;saucisses;saucisses italiennes',
    ],
    [
      'chicken-sausages',
      'Chicken sausages',
      'Saucisses de poulet',
      'chicken sausage;turkey sausage;saucisses poulet',
    ],
  ]),
  ...items('meat-seafood/lamb-other/lamb', [
    [
      'lamb',
      'Lamb',
      'Agneau',
      'lamb chops;leg of lamb;rack of lamb;ground lamb;agneau haché;cotelettes agneau',
    ],
  ]),
  ...items('meat-seafood/lamb-other/veal', [
    ['veal', 'Veal', 'Veau', 'veal cutlets;ground veal;veal chops;escalope de veau;veau hache'],
  ]),
  ...items('meat-seafood/lamb-other/game', [
    ['rabbit', 'Rabbit', 'Lapin', 'whole rabbit;lapin entier'],
    ['bison', 'Bison', 'Bison', 'ground bison;bison steak'],
  ]),
  ...items('meat-seafood/seafood/salmon', [
    [
      'salmon-fillet',
      'Salmon fillet',
      'Filet de saumon',
      'salmon;atlantic salmon;salmon fillets;saumon;pave de saumon;salmon portions',
    ],
  ]),
  ...items('meat-seafood/seafood/white-fish', [
    ['cod-fillet', 'Cod fillet', 'Filet de morue', 'cod;cod fillets;morue;filet de morue'],
    ['tilapia-fillet', 'Tilapia fillet', 'Filet de tilapia', 'tilapia;tilapia fillets'],
    ['haddock-fillet', 'Haddock fillet', 'Filet d’aiglefin', 'haddock;aiglefin'],
    ['basa-fillet', 'Basa fillet', 'Filet de basa', 'basa;swai;pangasius'],
    ['halibut-fillet', 'Halibut fillet', 'Filet de flétan', 'halibut;fletan'],
  ]),
  ...items('meat-seafood/seafood/shellfish', [
    [
      'fresh-shrimp',
      'Shrimp',
      'Crevettes',
      'raw shrimp;shrimp fresh;crevette;large shrimp;crevettes fraîches',
    ],
    ['scallops', 'Scallops', 'Pétoncles', 'scallop;sea scallops;petoncles'],
    ['mussels', 'Mussels', 'Moules', 'mussel;pei mussels;moules fraiches'],
    ['crab', 'Crab', 'Crabe', 'crab legs;snow crab;crabe'],
    ['lobster', 'Lobster', 'Homard', 'lobster tail;whole lobster;homard entier'],
  ]),
  ...items('meat-seafood/seafood/other-fish', [
    ['trout-fillet', 'Trout fillet', 'Filet de truite', 'trout;rainbow trout;truite'],
    ['tuna-steak', 'Tuna steak', 'Steak de thon', 'fresh tuna;ahi tuna;thon frais'],
    ['arctic-char', 'Arctic char', 'Omble chevalier', 'char;omble'],
  ]),

  // ---- Deli ----------------------------------------------------------------------------------
  ...items('deli/cold-cuts/ham', [
    [
      'deli-ham',
      'Deli ham',
      'Jambon de charcuterie',
      'sliced ham;black forest ham;smoked ham deli;ham deli;jambon tranché;jambon',
    ],
  ]),
  ...items('deli/cold-cuts/cured-ham', [
    ['prosciutto', 'Prosciutto', 'Prosciutto', 'prosciutto sliced;prosciutto di parma;parma ham'],
    ['serrano-ham', 'Serrano ham', 'Jambon serrano', 'jamon serrano;jamon'],
  ]),
  ...items('deli/cold-cuts/poultry-slices', [
    [
      'deli-turkey',
      'Deli turkey',
      'Dinde de charcuterie',
      'sliced turkey;turkey breast deli;oven roasted turkey;dinde tranchée;turkey deli',
    ],
    [
      'deli-chicken',
      'Deli chicken',
      'Poulet de charcuterie',
      'sliced chicken;chicken breast deli;poulet tranché',
    ],
  ]),
  ...items('deli/cold-cuts/salami-pepperoni', [
    ['salami', 'Salami', 'Salami', 'genoa salami;salami sliced;hard salami'],
    ['pepperoni', 'Pepperoni', 'Pepperoni', 'pepperoni sliced;pepperoni stick'],
    ['capicollo', 'Capicollo', 'Capicollo', 'capocollo;coppa;gabagool'],
  ]),
  ...items('deli/cold-cuts/roast-beef-other', [
    [
      'deli-roast-beef',
      'Deli roast beef',
      'Rosbif de charcuterie',
      'roast beef sliced;roast beef;rosbif;pastrami;smoked meat;viande fumee',
    ],
    ['mortadella', 'Mortadella', 'Mortadelle', 'mortadella sliced;bologna;bologne'],
  ]),
  ...items('deli/prepared/salads', [
    ['coleslaw', 'Coleslaw', 'Salade de chou', 'cole slaw;deli coleslaw;salade de chou deli'],
    [
      'potato-salad',
      'Potato salad',
      'Salade de pommes de terre',
      'deli potato salad;salade patates',
    ],
    [
      'pasta-salad',
      'Pasta salad',
      'Salade de pâtes',
      'deli pasta salad;macaroni salad;salade pates',
    ],
    [
      'deli-salad',
      'Deli salad',
      'Salade du comptoir',
      'salad bar;salad bar by weight;olives bar;salade comptoir',
    ],
  ]),
  ...items('deli/prepared/rotisserie', [
    [
      'rotisserie-chicken',
      'Rotisserie chicken',
      'Poulet rôti',
      'roast chicken hot;hot chicken;rotisserie;poulet roti;poulet rotisserie;bbq chicken',
    ],
  ]),

  // ---- Bakery --------------------------------------------------------------------------------
  ...items('bakery/bread/white-bread', [
    [
      'white-bread',
      'White bread',
      'Pain blanc',
      'bread white;sliced white bread;pain blanc tranché;fresh white bread',
    ],
  ]),
  ...items('bakery/bread/whole-grain-bread', [
    [
      'whole-wheat-bread',
      'Whole wheat bread',
      'Pain de blé entier',
      'whole grain bread;brown bread;multigrain bread;pain ble entier;pain multigrain',
    ],
  ]),
  ...items('bakery/bread/rye-sourdough', [
    ['rye-bread', 'Rye bread', 'Pain de seigle', 'rye;pain seigle'],
    [
      'sourdough-bread',
      'Sourdough bread',
      'Pain au levain',
      'sourdough;sourdough loaf;pain levain',
    ],
  ]),
  ...items('bakery/bread/artisan-bread', [
    ['baguette', 'Baguette', 'Baguette', 'french baguette;baguette french;baguette tradition'],
    ['ciabatta', 'Ciabatta', 'Ciabatta', 'ciabatta loaf;ciabatta bread'],
    ['focaccia', 'Focaccia', 'Focaccia', 'focaccia bread'],
    ['naan-bread-fresh', 'Fresh naan', 'Naan frais', 'naan;fresh naan bread;naan bakery'],
  ]),
  ...items('bakery/buns-bagels/hamburger-hot-dog-buns', [
    [
      'hamburger-buns',
      'Hamburger buns',
      'Pains à hamburger',
      'burger buns;buns hamburger;pains hamburger;hamburger bun',
    ],
    ['hot-dog-buns', 'Hot dog buns', 'Pains à hot-dog', 'hotdog buns;hot dog bun;pains hot dog'],
  ]),
  ...items('bakery/buns-bagels/dinner-rolls', [
    [
      'dinner-rolls',
      'Dinner rolls',
      'Petits pains',
      'buns;kaiser rolls;kaiser buns;crusty rolls;rolls bakery;petit pain;kaisers',
    ],
  ]),
  ...items('bakery/buns-bagels/bagels', [
    [
      'bagels',
      'Bagels',
      'Bagels',
      'bagel;plain bagels;sesame bagels;everything bagels;fresh bagels',
    ],
  ]),
  ...items('bakery/pastries/croissants', [
    [
      'croissants',
      'Croissants',
      'Croissants',
      'croissant;butter croissant;chocolate croissant;pain au chocolat',
    ],
  ]),
  ...items('bakery/pastries/muffins', [
    [
      'muffins',
      'Muffins',
      'Muffins',
      'muffin;blueberry muffins;bran muffins;chocolate chip muffins;bakery muffins',
    ],
  ]),
  ...items('bakery/pastries/donuts', [
    ['donuts', 'Donuts', 'Beignes', 'doughnuts;donut;doughnut;beigne;beignets'],
  ]),
  ...items('bakery/pastries/sweet-buns-brioche', [
    [
      'cinnamon-buns',
      'Cinnamon buns',
      'Brioches à la cannelle',
      'cinnamon rolls;cinnamon bun;cinnamon roll;brioche cannelle',
    ],
    ['brioche', 'Brioche', 'Brioche', 'brioche buns;brioche loaf'],
  ]),
  ...items('bakery/cakes-pies/cakes', [
    [
      'cake',
      'Cake',
      'Gâteau',
      'birthday cake;sheet cake;layer cake;cupcakes;cupcake;gateau;petits gateaux',
    ],
  ]),
  ...items('bakery/cakes-pies/pies-tarts', [
    [
      'fruit-pie',
      'Fruit pie',
      'Tarte aux fruits',
      'apple pie;pie bakery;pie;tarte;tarte aux pommes;butter tarts;butter tart;tartes au beurre;tartlets',
    ],
    ['pumpkin-pie', 'Pumpkin pie', 'Tarte à la citrouille', 'pumpkin pie bakery;tarte citrouille'],
  ]),
  ...items('bakery/cakes-pies/cheesecakes', [
    [
      'cheesecake',
      'Cheesecake',
      'Gâteau au fromage',
      'cheesecake slice;cheesecake whole;gateau fromage',
    ],
  ]),
  ...items('bakery/cakes-pies/brownies-squares', [
    [
      'brownies',
      'Brownies',
      'Brownies',
      'brownie;nanaimo bars;dessert squares;carres;carres desserts',
    ],
    [
      'cookies-bakery',
      'Bakery cookies',
      'Biscuits de boulangerie',
      'fresh cookies;chocolate chip cookies bakery;cookies bakery;biscuits boulangerie',
    ],
  ]),

  // ---- Bulk and dry goods --------------------------------------------------------------------
  ...items('pantry/rice-grains/white-rice', [
    [
      'bulk-white-rice',
      'White rice, bulk',
      'Riz blanc en vrac',
      'rice bulk;long grain rice bulk;basmati bulk;jasmine rice bulk;riz vrac',
    ],
  ]),
  ...items('pantry/rice-grains/brown-wild-rice', [
    [
      'bulk-brown-rice',
      'Brown rice, bulk',
      'Riz brun en vrac',
      'brown rice bulk;wild rice bulk;riz brun vrac;riz sauvage vrac',
    ],
  ]),
  ...items('pantry/rice-grains/quinoa', [
    ['bulk-quinoa', 'Quinoa, bulk', 'Quinoa en vrac', 'quinoa bulk;quinoa vrac'],
  ]),
  ...items('pantry/rice-grains/other-grains', [
    [
      'bulk-oats',
      'Rolled oats, bulk',
      'Flocons d’avoine en vrac',
      'oats bulk;oatmeal bulk;rolled oats;flocons avoine vrac',
    ],
    ['bulk-barley', 'Barley, bulk', 'Orge en vrac', 'barley bulk;pearl barley;orge vrac'],
    ['bulk-couscous', 'Couscous, bulk', 'Couscous en vrac', 'couscous bulk;couscous vrac'],
  ]),
  ...items('pantry/beans-legumes/dried-lentils', [
    [
      'bulk-lentils',
      'Lentils, bulk',
      'Lentilles en vrac',
      'red lentils bulk;green lentils bulk;lentils dried;lentilles vrac',
    ],
  ]),
  ...items('pantry/beans-legumes/dried-beans', [
    [
      'bulk-dried-beans',
      'Dried beans, bulk',
      'Haricots secs en vrac',
      'black beans bulk;kidney beans bulk;chickpeas bulk;pinto beans bulk;haricots secs vrac;pois chiches vrac',
    ],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/almonds', [
    [
      'bulk-almonds',
      'Almonds, bulk',
      'Amandes en vrac',
      'almonds raw;raw almonds bulk;roasted almonds bulk;amandes vrac',
    ],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/peanuts', [
    [
      'bulk-peanuts',
      'Peanuts, bulk',
      'Arachides en vrac',
      'peanuts bulk;roasted peanuts bulk;arachides vrac;cacahuetes vrac',
    ],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/other-nuts', [
    [
      'bulk-cashews',
      'Cashews, bulk',
      'Noix de cajou en vrac',
      'cashews bulk;cashews raw;noix cajou vrac',
    ],
    [
      'bulk-walnuts',
      'Walnuts, bulk',
      'Noix de Grenoble en vrac',
      'walnuts bulk;noix grenoble vrac',
    ],
    ['bulk-pecans', 'Pecans, bulk', 'Pacanes en vrac', 'pecans bulk;pacanes vrac'],
    ['bulk-pistachios', 'Pistachios, bulk', 'Pistaches en vrac', 'pistachios bulk;pistaches vrac'],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/seeds', [
    [
      'bulk-sunflower-seeds',
      'Sunflower seeds, bulk',
      'Graines de tournesol en vrac',
      'sunflower seeds bulk;graines tournesol vrac',
    ],
    [
      'bulk-pumpkin-seeds',
      'Pumpkin seeds, bulk',
      'Graines de citrouille en vrac',
      'pepitas bulk;pumpkin seeds bulk;graines citrouille vrac',
    ],
    [
      'bulk-chia-flax-seeds',
      'Chia and flax seeds, bulk',
      'Graines de chia et de lin en vrac',
      'chia seeds bulk;flax seeds bulk;ground flax bulk;graines chia vrac;graines lin vrac',
    ],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/dried-fruit', [
    [
      'bulk-raisins',
      'Raisins, bulk',
      'Raisins secs en vrac',
      'raisins bulk;sultanas bulk;raisins secs vrac',
    ],
    [
      'bulk-dried-cranberries',
      'Dried cranberries, bulk',
      'Canneberges séchées en vrac',
      'craisins bulk;cranberries dried bulk;canneberges sechees vrac',
    ],
    ['bulk-dates', 'Dates, bulk', 'Dattes en vrac', 'dates bulk;medjool dates;dattes vrac'],
    [
      'bulk-dried-apricots',
      'Dried apricots, bulk',
      'Abricots secs en vrac',
      'apricots dried bulk;abricots secs vrac',
    ],
  ]),
  ...items('snacks/nuts-seeds-dried-fruit/trail-mix', [
    [
      'bulk-trail-mix',
      'Trail mix, bulk',
      'Mélange montagnard en vrac',
      'trail mix bulk;mixed nuts bulk;melange noix vrac;melange montagnard',
    ],
  ]),
];
