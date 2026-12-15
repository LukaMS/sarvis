// `node scripts/seed-compare.mjs` (P6.13): calls the public RPCs as `anon` on the dev project and on the
// local stack and compares the JSON for the cases the e2e specs read. get_product, get_company and
// find_product_by_gtin must be equal; search_products on the local stack holds a slice of dev's
// catalog, so each local row must equal the dev row of the same product (the order and the rows that
// aren't in the seed may differ). Needs `.env` (dev URL and anon key) and the local stack running.
// Prints counts and names, no key.
import { createClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [
      l.slice(0, l.indexOf('=')),
      l
        .slice(l.indexOf('=') + 1)
        .trim()
        .replace(/^"|"$/g, ''),
    ]),
);
const st = JSON.parse(
  spawnSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8', shell: true }).stdout,
);
const dev = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
const local = createClient(st.API_URL, st.ANON_KEY);

const rpc = async (c, fn, args) => {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
};
let bad = 0;
const report = (what, ok, note = '') => {
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${note ? ' ' + note : ''}`);
};

const COMPANIES = [
  'kellanova',
  'chocolats-favoris',
  'h-j-heinz-company',
  'dr-pepper-snapple-group',
  'loblaw-companies',
  'nestle-ch',
  'no-such-company-zq',
];
const PRODUCTS = [
  '53a91862-d3ed-4162-ac36-719e606ddc41',
  '747ce42b-4399-4281-8099-e47754b60bb0',
  '0f2e4c93-e04e-44e4-a533-d8f6b2db1cbd',
  'b1e18907-afe6-4aae-8fb0-a48686726524',
  '4f0750fe-ade4-455c-946a-7dafab399f45',
  '00000000-0000-4000-8000-000000000000',
];
const GTINS = ['00010000005998', '03017620422003', '00036000291452'];
const TERMS = ['coca cola', 'coca cola zero', 'nestle', 'yogurt', 'nutella', 'zzqxjvk'];

for (const slug of COMPANIES) {
  const [a, b] = await Promise.all([
    rpc(dev, 'get_company', { p_slug: slug }),
    rpc(local, 'get_company', { p_slug: slug }),
  ]);
  report(`get_company ${slug}`, JSON.stringify(a) === JSON.stringify(b));
}
for (const id of PRODUCTS) {
  const [a, b] = await Promise.all([
    rpc(dev, 'get_product', { p_id: id }),
    rpc(local, 'get_product', { p_id: id }),
  ]);
  report(`get_product ${id.slice(0, 8)}`, JSON.stringify(a) === JSON.stringify(b));
}
for (const g of GTINS) {
  const [a, b] = await Promise.all([
    rpc(dev, 'find_product_by_gtin', { p_gtin: g }),
    rpc(local, 'find_product_by_gtin', { p_gtin: g }),
  ]);
  report(`find_product_by_gtin ${g}`, JSON.stringify(a) === JSON.stringify(b));
}
const key = (r) => JSON.stringify(r);
for (const q of TERMS) {
  const [a, b] = await Promise.all([
    rpc(dev, 'search_products', { q, max_rows: 1000 }),
    rpc(local, 'search_products', { q, max_rows: 1000 }),
  ]);
  const devRows = new Set((a ?? []).map(key));
  const same = (b ?? []).filter((r) => devRows.has(key(r))).length;
  report(
    `search_products "${q}"`,
    same === (b ?? []).length,
    `dev ${a?.length ?? 0} rows, local ${b?.length ?? 0}, local rows equal to a dev row ${same}`,
  );
}
process.exit(bad === 0 ? 0 : 1);
