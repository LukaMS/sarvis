// Category rules on product names (P4.17, D-108). Free rules only: keywords in English and French.
//
// A name is lower-cased, stripped of accents and punctuation, and every entry below is searched in
// it. Entries come in two tiers. Tier 1 names a product form or a specific product (sausage, soup,
// cookie, "ground beef"); tier 2 names an ingredient or a weak cue (chicken, apple, salmon). A tier 1
// match beats any tier 2 match, so "chicken apple sausage" is a sausage and "peanut butter syrup"
// a syrup. Within a tier the match that ends last wins (English puts the head noun last:
// "iced cappuccino whey protein"), then the longer match, then the entry listed first.
//
// `code` is `products.category_rule` (TAXONOMY.md §4): one code per family of entries. An entry that
// doesn't reach 95% precision on the gold set and on the tag-categorised products is removed, not
// tuned to pass, so a name that matches none of them stays without a category.

/** `products.category_rule` codes of the name rules (10–49) and of the brand rule. */
import { CATEGORY_RULE_CALIBRATION } from './category-rules.calibration.ts';

export const RULE_NAME_MEAT = 10;
export const RULE_NAME_DELI = 11;
export const RULE_NAME_DAIRY = 12;
export const RULE_NAME_BAKERY = 13;
export const RULE_NAME_PANTRY = 14;
export const RULE_NAME_CANNED = 15;
export const RULE_NAME_BAKING = 16;
export const RULE_NAME_CONDIMENTS = 17;
export const RULE_NAME_BREAKFAST = 18;
export const RULE_NAME_SNACKS = 19;
export const RULE_NAME_CANDY = 20;
export const RULE_NAME_FROZEN = 21;
export const RULE_NAME_PREPARED = 22;
export const RULE_NAME_BEVERAGES = 23;
export const RULE_NAME_HEALTH = 24;
export const RULE_NAME_PRODUCE = 25;
export const RULE_NAME_HOUSEHOLD = 26;
/** A brand whose categorised products are ≥ 80% in one category (P4.17). */
export const RULE_BRAND_MAJORITY = 30;

export interface NameRule {
  /** `products.category_rule`. */
  code: number;
  /** The category slug it assigns. */
  slug: string;
  tier: 1 | 2;
  /** Searched in the normalised name; words are separated by single spaces. */
  re: RegExp;
  /** `ruleKey`, set once calibration has run. */
  key?: string;
}

const r = (code: number, tier: 1 | 2, slug: string, pattern: string): NameRule => ({
  code,
  tier,
  slug,
  re: new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, 'g'),
});

/** Lower case, no accents, "œ" as "oe", punctuation as spaces. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const M = RULE_NAME_MEAT;
const D = RULE_NAME_DELI;
const DA = RULE_NAME_DAIRY;
const B = RULE_NAME_BAKERY;
const P = RULE_NAME_PANTRY;
const CN = RULE_NAME_CANNED;
const BK = RULE_NAME_BAKING;
const CO = RULE_NAME_CONDIMENTS;
const BR = RULE_NAME_BREAKFAST;
const S = RULE_NAME_SNACKS;
const CA = RULE_NAME_CANDY;
const F = RULE_NAME_FROZEN;
const PR = RULE_NAME_PREPARED;
const BV = RULE_NAME_BEVERAGES;
const H = RULE_NAME_HEALTH;
const PD = RULE_NAME_PRODUCE;
const HH = RULE_NAME_HOUSEHOLD;

export const NAME_RULES: readonly NameRule[] = [
  // Meat and seafood
  r(M, 1, 'meat-seafood/beef/ground-beef', 'ground beef|lean ground beef|boeuf hache|boeuf haché'),
  r(M, 1, 'meat-seafood/beef/stewing', 'stewing beef|beef stew meat|stew meat|boeuf a ragout'),
  r(M, 1, 'meat-seafood/beef/steaks', 'ribeye|rib eye|striploin|strip loin|t bone|sirloin steaks?'),
  r(M, 1, 'meat-seafood/beef/burgers', 'beef burgers?|hamburger patties|burger patties'),
  r(M, 1, 'meat-seafood/pork/ribs', 'pork ribs?|back ribs|spare ribs|baby back ribs'),
  r(M, 1, 'meat-seafood/pork/chops-loin', 'pork chops?|pork loin|cotes de porc'),
  r(M, 1, 'meat-seafood/pork/ground-pork', 'ground pork|porc hache'),
  r(M, 2, 'meat-seafood/pork/bacon', 'bacon|bacon bits'),
  r(M, 1, 'meat-seafood/poultry/chicken-breasts', 'chicken breasts?|poitrines? de poulet'),
  r(M, 1, 'meat-seafood/poultry/chicken-thighs', 'chicken thighs?|hauts? de cuisse'),
  r(M, 1, 'meat-seafood/poultry/chicken-wings', 'chicken wings?|ailes de poulet'),
  r(M, 1, 'meat-seafood/poultry/chicken-drumsticks', 'chicken drumsticks?|pilons de poulet'),
  r(M, 1, 'meat-seafood/poultry/whole-chicken', 'whole chicken|poulet entier'),
  r(M, 1, 'meat-seafood/poultry/ground-poultry', 'ground (?:turkey|chicken|poultry)|dinde hachee'),
  r(
    M,
    1,
    'meat-seafood/poultry/breaded-chicken',
    'chicken (?:nuggets|tenders|fingers|strips)|breaded chicken|cordon bleu|pepites de poulet',
  ),
  r(
    M,
    1,
    'meat-seafood/seafood/breaded-fish',
    'fish sticks|breaded (?:fish|cod|haddock)|fish and chips',
  ),
  r(M, 1, 'meat-seafood/seafood/smoked-fish', 'smoked salmon|saumon fume|lox'),
  r(M, 2, 'meat-seafood/seafood/shrimp', 'shrimps?|crevettes?|prawns?'),
  r(M, 2, 'meat-seafood/seafood/salmon', 'salmon|saumon'),
  r(M, 2, 'meat-seafood/seafood/white-fish', 'cod|tilapia|haddock|basa|pollock|halibut|morue'),
  r(M, 2, 'meat-seafood/lamb-other/lamb', 'lamb|agneau'),
  r(M, 2, 'meat-seafood/plant-protein/tofu-tempeh', 'tofu|tempeh'),
  r(
    M,
    1,
    'meat-seafood/plant-protein/meatless-burgers',
    'veggie burgers?|plant based burgers?|meatless burgers?',
  ),

  // Sausages and deli
  r(D, 1, 'meat-seafood/sausages/hot-dogs', 'hot dogs?|wieners?|frankfurters?'),
  r(D, 1, 'meat-seafood/sausages/smoked-sausages', 'smoked sausages?|kielbasa|saucisses? fumees?'),
  r(
    D,
    1,
    'meat-seafood/sausages/fresh-sausages',
    'sausages?|saucisses?|bratwurst|chorizo|merguez|longanisa',
  ),
  r(
    D,
    1,
    'deli/cold-cuts/salami-pepperoni',
    'salami|pepperoni|saucisson|mortadella|capicola|soppressata',
  ),
  r(D, 2, 'deli/cold-cuts/ham', 'ham|jambon'),
  r(D, 1, 'deli/dips/hummus', 'hummus|houmous'),
  r(D, 1, 'deli/dips/guacamole', 'guacamole'),
  r(D, 1, 'deli/dips/tzatziki-other', 'tzatziki'),
  r(D, 1, 'deli/prepared/sushi', 'sushi|maki'),

  // Dairy and eggs
  r(DA, 1, 'dairy-eggs/cheese/cream-cheese', 'cream cheese|fromage a la creme|philadelphia'),
  r(DA, 2, 'dairy-eggs/cheese/cheddar', 'cheddar cheese|cheddar|cheddar cheese slices'),
  r(DA, 2, 'dairy-eggs/cheese/mozzarella', 'mozzarella|mozza|bocconcini'),
  r(
    DA,
    2,
    'dairy-eggs/cheese/parmesan-hard',
    'parmesan|parmigiano|parmesano|romano|asiago|grana padano',
  ),
  r(DA, 1, 'dairy-eggs/cheese/swiss-alpine', 'swiss cheese|gruyere|emmental|raclette'),
  r(DA, 1, 'dairy-eggs/cheese/feta-greek', 'feta|halloumi'),
  r(DA, 1, 'dairy-eggs/cheese/cottage-ricotta', 'cottage cheese|ricotta|fromage cottage'),
  r(DA, 1, 'dairy-eggs/cheese/blue', 'blue cheese|gorgonzola|roquefort|stilton'),
  r(DA, 1, 'dairy-eggs/cheese/soft-ripened', 'brie|camembert'),
  r(
    DA,
    2,
    'dairy-eggs/cheese/semi-soft',
    'havarti|gouda|colby|monterey jack|edam|provolone|fontina|munster',
  ),
  r(DA, 2, 'dairy-eggs/cheese', 'cheese|fromage'),
  r(DA, 1, 'dairy-eggs/butter-margarine/margarine', 'margarine'),
  r(DA, 1, 'dairy-eggs/yogurt', 'yogurts?|yoghurts?|yogourts?'),
  r(DA, 1, 'dairy-eggs/eggs/chicken-eggs', 'eggs|large eggs|oeufs|xl egg|large egg'),
  r(DA, 2, 'dairy-eggs/cream/sour-cream', 'sour cream|creme sure'),
  r(DA, 1, 'dairy-eggs/cream/creamers', 'creamer|coffee cream|cremette|cremettes'),
  r(DA, 1, 'dairy-eggs/milk/flavoured-milk', 'chocolate milk|lait au chocolat|strawberry milk'),
  r(
    DA,
    1,
    'dairy-eggs/plant-based/soy-milk',
    'soy milk|soya milk|soy beverage|boisson de soya|boisson soya',
  ),
  r(
    DA,
    1,
    'dairy-eggs/plant-based/almond-milk',
    'almond milk|almond beverage|boisson d amande|almond breeze',
  ),
  r(DA, 1, 'dairy-eggs/plant-based/oat-milk', 'oat milk|oat beverage|boisson d avoine|oat drink'),

  // Bakery
  r(
    B,
    1,
    'bakery/buns-bagels/hamburger-hot-dog-buns',
    '(?:hot dog|hamburger|burger|hotdog|slider) (?:buns?|rolls?)|pains? a hot dog|pains? a hamburger',
  ),
  r(B, 1, 'bakery/buns-bagels/bagels', 'bagels?'),
  r(B, 1, 'bakery/buns-bagels/english-muffins', 'english muffins?|muffins? anglais'),
  r(
    B,
    1,
    'bakery/buns-bagels/dinner-rolls',
    'dinner (?:buns?|rolls?)|sub buns?|hoagie rolls?|kaiser rolls?|ciabatta buns?',
  ),
  r(B, 1, 'bakery/bread/white-bread', 'white bread|pain blanc'),
  r(
    B,
    1,
    'bakery/bread/whole-grain-bread',
    'whole wheat bread|whole grain bread|multigrain bread|pain de ble entier|pain multigrain',
  ),
  r(
    B,
    1,
    'bakery/bread/rye-sourdough',
    'rye bread|sourdough bread|pain de seigle|pain au levain|sourdough loaf',
  ),
  r(B, 1, 'bakery/bread/artisan-bread', 'baguettes?|ciabatta|focaccia'),
  r(B, 2, 'bakery/bread', 'bread|pain tranche'),
  r(B, 1, 'bakery/flatbreads/tortillas-wraps', 'tortillas?|flour wraps?'),
  r(B, 1, 'bakery/flatbreads/pitas', 'pitas?|pita bread'),
  r(B, 1, 'bakery/flatbreads/naan', 'naan'),
  r(B, 1, 'bakery/pastries/croissants', 'croissants?'),
  r(B, 1, 'bakery/pastries/muffins', 'muffins?'),
  r(B, 1, 'bakery/pastries/donuts', 'donuts?|doughnuts?|beignes?'),
  r(B, 1, 'bakery/cakes-pies/cheesecakes', 'cheesecakes?|gateau au fromage'),
  r(B, 1, 'bakery/cakes-pies/brownies-squares', 'brownies?|brownie|nanaimo bars?'),
  r(B, 1, 'bakery/cakes-pies/cakes', 'cakes?|gateaux?|cupcakes?'),
  r(
    B,
    1,
    'bakery/cakes-pies/pies-tarts',
    'fruit pies?|apple pie|pumpkin pie|pecan pie|lemon pie|butter tarts?|tartes?',
  ),

  // Pasta, rice, grains
  r(
    P,
    1,
    'pantry/pasta/instant-noodles',
    'instant noodles?|ramen|cup noodles?|nouilles instantanees',
  ),
  r(P, 1, 'pantry/pasta/gnocchi', 'gnocchi'),
  r(
    P,
    1,
    'pantry/pasta/stuffed-pasta',
    'ravioli|tortellini|girasoli|agnolotti|cannelloni|perogies|pierogies|maultaschen',
  ),
  r(
    P,
    1,
    'pantry/pasta/long-pasta',
    'spaghetti|linguine|fettuccine|fettuccini|vermicelli|tagliatelle|capellini',
  ),
  r(
    P,
    1,
    'pantry/pasta/short-pasta',
    'penne|rotini|fusilli|macaroni|rigatoni|farfalle|rotelle|orzo|elbows',
  ),
  r(P, 1, 'pantry/pasta/egg-noodles-lasagna', 'egg noodles?|lasagna noodles?|lasagne sheets?'),
  r(
    P,
    2,
    'pantry/rice-grains/white-rice',
    'long grain rice|white rice|riz blanc|jasmine rice|basmati rice|converted rice',
  ),
  r(P, 1, 'pantry/rice-grains/quinoa', 'quinoa'),
  r(P, 1, 'pantry/rice-grains/brown-wild-rice', 'brown rice|wild rice|riz brun|riz sauvage'),

  // Canned goods, soup, beans
  r(CN, 1, 'pantry/canned-fish-meat/canned-tuna', 'tuna|thon'),
  r(
    CN,
    1,
    'pantry/canned-fish-meat/sardines-other',
    'sardines?|anchovies|anchois|mackerel|maquereau|herring|kippers?',
  ),
  r(
    CN,
    1,
    'pantry/canned/canned-tomatoes',
    'diced tomatoes|crushed tomatoes|whole tomatoes|stewed tomatoes|tomato paste|tomatoes concassees|tomates en des|pate de tomates',
  ),
  r(CN, 1, 'pantry/beans-legumes/baked-beans', 'baked beans|feves au lard'),
  r(
    CN,
    1,
    'pantry/beans-legumes/canned-beans',
    'kidney beans|black beans|chickpeas|pinto beans|navy beans|refried beans|cannellini|lima beans|pois chiches|garbanzo',
  ),
  r(CN, 1, 'pantry/beans-legumes/dried-lentils', 'lentils?|lentilles'),
  r(CN, 1, 'pantry/soups-broths/broth-stock', 'broth|stock|bouillon|bouillon de'),
  r(CN, 1, 'pantry/soups-broths/canned-soup', 'soup|soupe|chowder|consomme'),

  // Baking, oils, spices
  r(BK, 1, 'pantry/baking/breadcrumbs-coatings', 'bread crumbs|breadcrumbs|panko|chapelure'),
  r(
    BK,
    1,
    'pantry/baking/baking-mixes',
    'cake mix|brownie mix|muffin mix|melange a gateau|baking mix',
  ),
  r(BK, 1, 'pantry/baking/flour', 'flour|farine'),
  r(
    BK,
    1,
    'pantry/baking/sugar-substitutes',
    'stevia|sweetener|monk fruit|erythritol|sucralose|edulcorant',
  ),
  r(
    BK,
    2,
    'pantry/baking/chocolate-chips-cocoa',
    'chocolate chips|baking chocolate|cocoa powder|pepites de chocolat|brisures de chocolat a patisserie',
  ),
  r(
    BK,
    1,
    'pantry/baking/dough-crusts',
    'pie crusts?|pie shells?|puff pastry|phyllo|filo|tart shells?|croutes a tarte|vol au vent',
  ),
  r(BK, 1, 'pantry/oils-vinegars/olive-oil', 'olive oil|huile d olive'),
  r(BK, 1, 'pantry/oils-vinegars/canola-oil', 'canola oil|huile de canola'),
  r(
    BK,
    1,
    'pantry/oils-vinegars/vegetable-oil',
    'vegetable oil|huile vegetale|sunflower oil|corn oil',
  ),
  r(
    BK,
    1,
    'pantry/oils-vinegars/specialty-oils',
    'sesame oil|avocado oil|coconut oil|walnut oil|peanut oil|huile de coco|huile de sesame',
  ),
  r(BK, 1, 'pantry/oils-vinegars/vinegar', 'vinegar|vinaigre'),
  r(BK, 2, 'pantry/spices-seasonings/salt', 'sea salt|table salt|kosher salt|sel de mer'),
  r(
    BK,
    1,
    'pantry/spices-seasonings/seasoning-mixes',
    'seasoning mix|taco seasoning|spice blend|melange d epices|assaisonnement',
  ),

  // Condiments and sauces
  r(CO, 1, 'condiments/table-condiments/ketchup', 'ketchup'),
  r(CO, 2, 'condiments/table-condiments/mustard', 'mustard|moutarde'),
  r(CO, 1, 'condiments/table-condiments/mayonnaise', 'mayonnaise|mayo|miracle whip'),
  r(
    CO,
    2,
    'condiments/cooking-sauces/bbq-sauce',
    'bbq sauce|barbecue sauce|sauce barbecue|sauce bbq',
  ),
  r(CO, 1, 'condiments/cooking-sauces/hot-sauce', 'hot sauce|sriracha|sauce piquante|tabasco'),
  r(
    CO,
    1,
    'condiments/cooking-sauces/soy-asian-sauces',
    'soy sauce|teriyaki sauce|hoisin|oyster sauce|fish sauce|sauce soya|sauce soja',
  ),
  r(CO, 2, 'condiments/cooking-sauces/salsa', 'salsa'),
  r(CO, 2, 'condiments/pasta-sauces/pesto', 'pesto'),
  r(
    CO,
    1,
    'condiments/pasta-sauces/tomato-pasta-sauce',
    'pasta sauce|marinara|tomato sauce|sauce tomate|sauce spaghetti|sauce pour pates|arrabbiata',
  ),
  r(
    CO,
    2,
    'condiments/dressings/creamy-dressing',
    'ranch|caesar dressing|creamy dressing|vinaigrette cremeuse|sauce cesar',
  ),
  r(
    CO,
    1,
    'condiments/dressings/vinaigrettes',
    'vinaigrette|italian dressing|balsamic dressing|salad dressing|dressing',
  ),
  r(
    CO,
    1,
    'condiments/pickles-olives/pickles',
    'pickles?|gherkins?|cornichons?|dill spears?|pickle spears?',
  ),
  r(CO, 1, 'condiments/pickles-olives/olives', 'olives?|olives noires|olives vertes'),
  r(CO, 1, 'condiments/pickles-olives/sauerkraut-kimchi', 'sauerkraut|kimchi|choucroute'),
  r(CO, 1, 'condiments/cooking-sauces', 'sauce'),

  // Breakfast and spreads
  r(
    BR,
    1,
    'breakfast/cereal/oatmeal',
    'oatmeal|porridge|gruau|instant oats|rolled oats|steel cut oats',
  ),
  r(BR, 1, 'breakfast/cereal/granola-muesli', 'granola|muesli'),
  r(BR, 1, 'breakfast/cereal/cold-cereal', 'cereal|cereales?|corn flakes|bran flakes'),
  r(
    BR,
    1,
    'breakfast/pancakes-waffles/pancake-mixes',
    'pancake mix|pancake and waffle mix|pancake waffle mix|melange a crepes|melange a pancakes|crepe mix',
  ),
  r(BR, 1, 'breakfast/pancakes-waffles/frozen-waffles', 'waffles?|gaufres?'),
  r(BR, 1, 'breakfast/spreads/peanut-butter', 'peanut butter|beurre d arachide|beurre de arachide'),
  r(
    BR,
    1,
    'breakfast/spreads/nut-seed-butters',
    'almond butter|cashew butter|tahini|sunflower butter|beurre d amande',
  ),
  r(BR, 1, 'breakfast/spreads/jam', 'jam|jelly|marmalade|preserves|confiture|gelee'),
  r(BR, 1, 'breakfast/spreads/honey', 'honey|miel'),
  r(BR, 1, 'breakfast/spreads/maple-syrup', 'maple syrup|sirop d erable'),
  r(BR, 1, 'breakfast/spreads/other-syrups', 'syrup|sirop|sundae syrup|agave'),
  r(
    BR,
    1,
    'breakfast/spreads/chocolate-spreads',
    'nutella|chocolate spread|hazelnut spread|tartinade',
  ),

  // Snacks
  r(S, 1, 'snacks/chips/potato-chips', 'potato chips?|chips de pommes de terre|croustilles'),
  r(S, 1, 'snacks/chips/tortilla-chips', 'tortilla chips?|nacho chips|doritos|tostitos|nachos?'),
  r(S, 1, 'snacks/chips/popcorn', 'popcorn|mais souffle|pop corn'),
  r(S, 1, 'snacks/chips/pretzels', 'pretzels?|bretzels?'),
  r(S, 1, 'snacks/chips/puffs', 'cheese puffs?|cheese curls?|puffs|cheetos'),
  r(S, 1, 'snacks/chips', 'chips|crisps|veggie straws|kettle chips'),
  r(S, 1, 'snacks/crackers/rice-cakes', 'rice cakes?|galettes de riz'),
  r(S, 1, 'snacks/crackers/crackers', 'crackers?|craquelins?|biscottes|ritz|triscuit|wheat thins'),
  r(S, 1, 'snacks/cookies/chocolate-chip', 'chocolate chip cookies?|biscuits aux pepites'),
  r(S, 1, 'snacks/cookies/sandwich-cookies', 'sandwich cookies?|oreo|double stuf'),
  r(S, 1, 'snacks/cookies/shortbread-tea', 'shortbread|tea biscuits?|digestive|biscuits au beurre'),
  r(S, 1, 'snacks/cookies', 'cookies?|biscuits?|biscotti|galettes?'),
  r(S, 1, 'snacks/bars/protein-bars', 'protein bars?|barres? proteinee?s?|barre de proteines'),
  r(
    S,
    1,
    'snacks/bars/granola-bars',
    'granola bars?|barres? granola|chewy bars?|cereal bars?|barres? de cereales',
  ),
  r(S, 1, 'snacks/bars', 'bars?|barres?'),
  r(S, 1, 'snacks/meat-snacks/jerky', 'jerky|biltong|beef sticks?|meat sticks?|pepperoni sticks?'),
  r(
    S,
    1,
    'snacks/nuts-seeds-dried-fruit/trail-mix',
    'trail mix|melange montagnard|mix de randonnee',
  ),
  r(S, 2, 'snacks/nuts-seeds-dried-fruit/almonds', 'almonds?|amandes?'),
  r(S, 2, 'snacks/nuts-seeds-dried-fruit/peanuts', 'peanuts?|arachides?|cacahuetes?'),
  r(
    S,
    2,
    'snacks/nuts-seeds-dried-fruit/other-nuts',
    'cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|macadamias?|mixed nuts|noix de cajou|pacanes',
  ),
  r(
    S,
    1,
    'snacks/nuts-seeds-dried-fruit/seeds',
    'sunflower seeds?|pumpkin seeds?|chia seeds?|flax seeds?|hemp seeds?|graines de',
  ),
  r(
    S,
    2,
    'snacks/nuts-seeds-dried-fruit/dried-fruit',
    'raisins?|dried cranberries|dried mango|dried apricots?|dried fruit|dates|prunes|fruits secs',
  ),
  r(S, 1, 'snacks/fruit-snacks/applesauce', 'applesauce|compote de pommes'),
  r(S, 1, 'snacks/fruit-snacks/fruit-gummies', 'fruit snacks?|fruit leathers?|fruit rolls?'),

  // Candy and chocolate
  r(CA, 1, 'candy-chocolate/gum/chewing-gum', 'chewing gum|gum|gomme a macher|gomme'),
  r(
    CA,
    2,
    'candy-chocolate/candy/gummies',
    'gummies|gummy|gummi|gummies candy|jujubes|jelly beans?|sour worms?|gommes?',
  ),
  r(CA, 1, 'candy-chocolate/candy/marshmallows', 'marshmallows?|guimauves?'),
  r(
    CA,
    1,
    'candy-chocolate/candy/hard-candy-mints',
    'hard candy|candy canes?|lollipops?|suckers|mints|breath mints|bonbons durs|jawbreakers',
  ),
  r(CA, 1, 'candy-chocolate/chocolate/dark-chocolate', 'dark chocolate|chocolat noir'),
  r(CA, 1, 'candy-chocolate/chocolate/white-chocolate', 'white chocolate|chocolat blanc'),
  r(
    CA,
    1,
    'candy-chocolate/chocolate/milk-chocolate',
    'milk chocolate bar|chocolat au lait|milk chocolate',
  ),
  r(
    CA,
    1,
    'candy-chocolate/chocolate/candy-bars',
    'chocolate bars?|candy bars?|barres? de chocolat|barre chocolatee',
  ),
  r(
    CA,
    1,
    'candy-chocolate/candy',
    'candy|candies|caramels?|toffee|fudge|brittle|licorice|liquorice|bonbons?|reglisse',
  ),

  // Frozen
  r(F, 1, 'frozen/desserts/ice-cream', 'ice cream|creme glacee|gelato'),
  r(F, 1, 'frozen/desserts/sorbet-frozen-yogurt', 'sorbet|frozen yogurt|yogourt glace'),
  r(
    F,
    1,
    'frozen/desserts/novelties',
    'ice cream bars?|ice cream sandwich|popsicles?|ice pops?|ice cream cones?|ice cream sandwiches|barres? glacee?s?|sandwichs? a la creme glacee|creamsicle',
  ),
  r(F, 1, 'frozen/potatoes/fries', 'french fries|fries|frites|hash browns?|tater tots?'),
  r(F, 1, 'prepared-meals/pizza/frozen-pizza', 'pizza|pizzas'),
  r(
    F,
    1,
    'prepared-meals/pizza/pizza-snacks',
    'pizza pockets?|pizza pops?|pizza rolls?|pizza bites?',
  ),
  r(PR, 1, 'prepared-meals/pasta-dishes/lasagna', 'lasagna|lasagne'),
  r(
    PR,
    1,
    'prepared-meals/pasta-dishes/other-pasta-dishes',
    'mac and cheese|macaroni and cheese|mac cheese|pasta bake|fettuccine alfredo',
  ),
  r(
    PR,
    1,
    'prepared-meals/hand-held/burritos-wraps',
    'burritos?|quesadillas?|taquitos?|enchiladas?',
  ),
  r(
    PR,
    1,
    'prepared-meals/hand-held/savoury-pies',
    'pot pies?|meat pies?|tourtiere|pate au poulet|empanadas?|samosas?',
  ),
  r(
    PR,
    1,
    'prepared-meals/hand-held/appetizers',
    'spring rolls?|egg rolls?|dumplings?|potstickers?|gyoza|wontons?|appetizers?|mozzarella sticks?|rouleaux imperiaux',
  ),
  r(
    PR,
    1,
    'deli/prepared/sandwiches-wraps',
    'sandwiches?|sandwichs?|subs?|club sandwich|panini|wraps?',
  ),
  r(PR, 1, 'deli/prepared/salads', 'pasta salad|potato salad|coleslaw|cole slaw|salade de'),

  // Beverages
  r(
    BV,
    1,
    'beverages/water/sparkling-water',
    'sparkling water|eau petillante|soda water|seltzer|club soda|eau gazeifiee',
  ),
  r(
    BV,
    1,
    'beverages/water/still-water',
    'spring water|drinking water|purified water|eau de source|eau purifiee|mineral water',
  ),
  r(BV, 1, 'beverages/juice/orange-juice', 'orange juice|jus d orange|jus orange'),
  r(BV, 1, 'beverages/juice/apple-juice', 'apple juice|jus de pomme|jus pomme'),
  r(
    BV,
    1,
    'beverages/juice/vegetable-juice',
    'vegetable juice|beet juice|tomato juice|carrot juice|jus de legumes|jus de tomate|clamato',
  ),
  r(BV, 1, 'beverages/juice/lemonade-iced', 'lemonade|limonade'),
  r(BV, 1, 'beverages/juice/smoothies', 'smoothie drink|fruit smoothie|drinkable smoothie'),
  r(BV, 1, 'beverages/juice', 'juice|jus|nectar|cocktail de'),
  r(BV, 1, 'beverages/soft-drinks/cola', 'cola|coca cola|pepsi|coke'),
  r(
    BV,
    1,
    'beverages/soft-drinks/other-soft-drinks',
    'soda|ginger ale|ginger beer|root beer|cream soda|tonic water|soft drink|boisson gazeuse|lime soda|orange soda|lemon lime',
  ),
  r(
    BV,
    1,
    'beverages/energy-sports/energy-drinks',
    'energy drinks?|boisson energisante|monster energy|red bull',
  ),
  r(
    BV,
    1,
    'beverages/energy-sports/sports-drinks',
    'sports drinks?|electrolyte drink|gatorade|powerade|boisson sportive|hydration',
  ),
  r(
    BV,
    1,
    'beverages/coffee/pods',
    'k cups?|coffee pods?|capsules? de cafe|nespresso pods?|cafe en capsules',
  ),
  r(
    BV,
    1,
    'beverages/coffee/whole-bean',
    'whole bean coffee|coffee beans|cafe en grains|grains de cafe',
  ),
  r(BV, 1, 'beverages/coffee/instant-coffee', 'instant coffee|cafe instantane|cafe soluble'),
  r(
    BV,
    1,
    'beverages/coffee/ground-coffee',
    'ground coffee|cafe moulu|dark roast|medium roast|light roast|french roast',
  ),
  r(
    BV,
    1,
    'beverages/tea/herbal-tea',
    'herbal tea|tisane|rooibos|chamomile|camomille|peppermint tea',
  ),
  r(
    BV,
    1,
    'beverages/tea/black-green-tea',
    'green tea|black tea|earl grey|matcha|oolong|chai|the vert|the noir',
  ),
  r(BV, 1, 'beverages/tea/iced-tea', 'iced tea|the glace'),
  r(BV, 1, 'beverages/tea/kombucha', 'kombucha'),
  r(BV, 1, 'beverages/drink-mixes/hot-chocolate', 'hot chocolate|hot cocoa|chocolat chaud'),
  r(BV, 1, 'beverages/alcohol/beer', 'lager|pilsner|ipa|stout|ale|biere|beer'),
  r(
    BV,
    1,
    'beverages/alcohol/wine',
    'red wine|white wine|rose wine|sauvignon|chardonnay|merlot|cabernet|pinot noir|pinot grigio|vin rouge|vin blanc|prosecco|champagne',
  ),
  r(BV, 1, 'beverages/alcohol/spirits', 'vodka|whisky|whiskey|rum|gin|tequila|bourbon|liqueur'),
  r(BV, 1, 'beverages/alcohol/cider-coolers', 'hard cider|hard seltzer|cooler|cidre'),

  // Health
  r(
    H,
    1,
    'health/sports-nutrition/protein-powder',
    'whey|casein|protein powder|isolate|poudre de proteines|collagen peptides?|collagen',
  ),
  r(
    H,
    1,
    'health/sports-nutrition/protein-shakes',
    'protein shakes?|protein drinks?|boisson proteinee|shake proteine',
  ),
  r(
    H,
    1,
    'health/sports-nutrition/pre-workout',
    'pre workout|preworkout|bcaa|creatine|amino acids?',
  ),
  r(
    H,
    1,
    'health/vitamins/vitamins-minerals',
    'vitamin|vitamine|multivitamin|magnesium|zinc|calcium supplement|omega 3|fish oil|probiotics?|supplement',
  ),

  // Produce
  r(PD, 2, 'produce/vegetables/potatoes', 'potatoes|potato|pommes de terre'),
  r(PD, 2, 'produce/vegetables/cucumbers', 'cucumbers?|concombres?'),
  r(PD, 2, 'produce/vegetables/onions-garlic', 'onions?|oignons?|garlic|ail'),
  r(
    PD,
    2,
    'produce/vegetables/carrots-root-vegetables',
    'carrots?|carottes?|beets|beetroot|parsnips?|turnips?',
  ),
  r(PD, 2, 'produce/vegetables/mushrooms', 'mushrooms?|champignons?'),
  r(PD, 2, 'produce/vegetables/peppers', 'bell peppers?|jalapenos?|poivrons?'),
  r(PD, 2, 'produce/fruits/apples', 'apples?|pommes?'),
  r(PD, 2, 'produce/fruits/bananas', 'bananas?|bananes?'),
  r(
    PD,
    2,
    'produce/fruits/berries',
    'blueberries|strawberries|raspberries|blackberries|bleuets|fraises|framboises',
  ),
  r(
    PD,
    2,
    'produce/fruits/citrus',
    'oranges?|lemons?|limes?|grapefruits?|clementines?|mandarins?|citrons?',
  ),

  // Household and personal care
  r(
    HH,
    1,
    'household/paper-wraps/paper',
    'tissues?|paper towels?|toilet paper|facial tissue|napkins?|essuie tout',
  ),
  r(
    HH,
    1,
    'household/paper-wraps/wraps-bags',
    'aluminum foil|plastic wrap|garbage bags?|freezer bags?|sandwich bags?|parchment paper|papier parchemin',
  ),
  r(
    HH,
    1,
    'household/laundry/detergent',
    'laundry detergent|detergent a lessive|fabric softener|dryer sheets?',
  ),
  r(HH, 1, 'household/cleaning/dish', 'dish soap|dishwasher|dish detergent|savon a vaisselle'),
  r(HH, 1, 'personal-care/oral/toothpaste', 'toothpaste|dentifrice'),
  r(HH, 1, 'personal-care/hair/shampoo', 'shampoo|shampooing'),
  r(HH, 1, 'personal-care/body/deodorant', 'deodorant|antiperspirant|desodorisant'),
  r(
    HH,
    1,
    'personal-care/body/soap-body-wash',
    'body wash|hand soap|bar soap|savon pour les mains|gel douche',
  ),
];

/** FNV-1a of a string as 8 hex digits: a short, stable key for an entry's pattern. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** The key an entry has in the calibration: its slug and a hash of its pattern. */
export const ruleKey = (rule: NameRule) => `${rule.slug}#${fnv(rule.re.source)}`;

/**
 * Entries after calibration. `calibration` maps `ruleKey` to how the entry is applied: a slug (an
 * ancestor of its own, when the leaf agreed with OFF tags less than 95% of the time), with `@2`
 * after it when the entry was moved to tier 2 (it names an ingredient or a flavour as often as the
 * product), or null (dropped: no level reached 95%, or fewer than 5 products to measure it on). An
 * entry absent from the map is applied as written. `npm run pipeline -- eval category-calibrate`
 * prints the map.
 */
export function applyCalibration(
  rules: readonly NameRule[],
  calibration: Readonly<Record<string, string | null>>,
): NameRule[] {
  const out: NameRule[] = [];
  for (const rule of rules) {
    const key = ruleKey(rule);
    if (!(key in calibration)) {
      out.push({ ...rule, key });
      continue;
    }
    const value = calibration[key];
    if (!value) continue;
    const [slug = rule.slug, tier] = value.split('@');
    out.push({ ...rule, slug, tier: tier === '2' ? 2 : rule.tier, key });
  }
  return out;
}

export const APPLIED_RULES: readonly NameRule[] = applyCalibration(
  NAME_RULES,
  CATEGORY_RULE_CALIBRATION,
);

export interface NameVerdict {
  slug: string;
  code: number;
  tier: 1 | 2;
  /** The words of the name that matched. */
  matched: string;
  /** The entry's `ruleKey`. */
  key: string;
}

/** Drops "<up to two words> flavour" (a flavour, not the product) and lower-cases. */
export function nameForRules(name: string): string {
  return normalizeName(name)
    .replace(/(?:[a-z0-9]+ ){0,2}(?:flavou?r|saveur)(?: .*)?$/, '')
    .trim();
}

/** The category a name gives, or null when no entry matches. */
export function categorizeName(
  name: string,
  rules: readonly NameRule[] = APPLIED_RULES,
): NameVerdict | null {
  const text = nameForRules(name);
  if (text === '') return null;
  let best: { v: NameVerdict; end: number; len: number } | null = null;
  for (const rule of rules) {
    rule.re.lastIndex = 0;
    let last: RegExpExecArray | null = null;
    for (let m = rule.re.exec(text); m; m = rule.re.exec(text)) {
      last = m;
      if (m[0].length === 0) rule.re.lastIndex++;
    }
    if (!last) continue;
    const end = last.index + last[0].length;
    const len = last[0].length;
    const better =
      !best ||
      rule.tier < best.v.tier ||
      (rule.tier === best.v.tier && (end > best.end || (end === best.end && len > best.len)));
    if (better) {
      best = {
        v: {
          slug: rule.slug,
          code: rule.code,
          tier: rule.tier,
          matched: last[0],
          key: rule.key ?? ruleKey(rule),
        },
        end,
        len,
      };
    }
  }
  return best ? best.v : null;
}

/**
 * The share of a brand's categorised products that one category holds, or null when the brand has
 * fewer than `minProducts` categorised products. `counts` maps a category slug to its products.
 */
export function brandMajority(
  counts: ReadonlyMap<string, number>,
  opts: { minProducts?: number; share?: number } = {},
): { slug: string; share: number; total: number } | null {
  const { minProducts = 5, share = 0.8 } = opts;
  let total = 0;
  let top: [string, number] | null = null;
  for (const [slug, n] of counts) {
    total += n;
    if (!top || n > top[1] || (n === top[1] && slug < top[0])) top = [slug, n];
  }
  if (!top || total < minProducts || top[1] / total < share) return null;
  return { slug: top[0], share: top[1] / total, total };
}
