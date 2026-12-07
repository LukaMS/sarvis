// P4.25 audit list (read-only, dev project): every OFF brand key on 20+ products that matches an
// approved brand by its name or an alias, with the brand, its current owner, the owner's country
// and the top parent. Prints JSON lines, most products first.
//
//   node --experimental-strip-types --env-file-if-exists=../.env src/jobs/brand-audit-list.ts [min]
import { brandKey, clusterBrands } from '@sarvis/core';

import { getServiceClient } from '../db/client.ts';
import { PAGE_SIZE, fail, from } from '../db/query.ts';
import { loadOffBrandStrings } from '../sources/wikidata/index.ts';

type Row = Record<string, unknown>;

async function all(
  table: string,
  columns: string,
  order: string[],
  filter?: [string, unknown],
): Promise<Row[]> {
  const db = getServiceClient();
  const out: Row[] = [];
  for (let page = 0; ; page++) {
    let q = from(db, table as never).select(columns);
    for (const o of order) q = q.order(o);
    q = q.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (filter) q = q.eq(filter[0], filter[1]);
    const { data, error } = await q;
    if (error) fail(`Reading ${table}`, error);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE_SIZE) return out;
  }
}

async function main() {
  const min = Number(process.argv[2] ?? 20);
  const clusters = clusterBrands(await loadOffBrandStrings()).filter((c) => c.products >= min);
  const brands = await all(
    'brands',
    'id, slug, name, aliases, status, wikidata_qid, is_private_label, source_id, source_url',
    ['id'],
    ['review_status', 'approved'],
  );
  const sources = new Map((await all('sources', 'id, key', ['id'])).map((s) => [s.id, s.key]));
  const byKey = new Map<string, Row[]>();
  for (const b of brands) {
    const keys = new Set<string>();
    for (const t of [b.name as string, ...((b.aliases as string[] | null) ?? [])]) {
      const k = brandKey(t);
      if (k) keys.add(k);
    }
    for (const k of keys) byKey.set(k, [...(byKey.get(k) ?? []), b]);
  }
  const owners = new Map<string, Row[]>();
  for (const o of await all(
    'brand_current_owner',
    'brand_id, company_id, company_slug, company_name, relation',
    ['brand_id', 'company_id'],
  )) {
    owners.set(o.brand_id as string, [...(owners.get(o.brand_id as string) ?? []), o]);
  }
  const companies = new Map(
    (await all('companies', 'id, slug, country, kind, review_status, wikipedia_title', ['id'])).map(
      (c) => [c.id, c],
    ),
  );
  const tops = new Map(
    (
      await all('company_ultimate_parent', 'company_id, ultimate_parent_slug, depth', [
        'company_id',
        'ultimate_parent_slug',
      ])
    ).map((t) => [t.company_id, t]),
  );
  let n = 0;
  let mentions = 0;
  for (const c of clusters) {
    const matched = byKey.get(c.key);
    if (!matched) continue;
    n++;
    mentions += c.products;
    const { data: sample, error } = await from(getServiceClient(), 'products')
      .select('name, brand_text')
      .eq('status', 'active')
      .ilike('brand_text', `%${c.variants[0]?.brand.replace(/[%_\\]/g, '\\$&') ?? c.name}%`)
      .order('id')
      .limit(5);
    if (error) fail('Reading sample products', error);
    console.log(
      JSON.stringify({
        key: c.key,
        name: c.name,
        products: c.products,
        variants: c.variants.slice(0, 4).map((v) => `${v.brand} (${v.products})`),
        sample: (sample ?? []).map((p) => `${p.name} [${p.brand_text}]`),
        brands: matched.map((b) => ({
          slug: b.slug,
          name: b.name,
          qid: b.wikidata_qid,
          status: b.status,
          pl: b.is_private_label,
          source: sources.get(b.source_id),
          url: b.source_url,
          owners: (owners.get(b.id as string) ?? []).map((o) => {
            const co = companies.get(o.company_id) ?? {};
            const top = tops.get(o.company_id);
            return {
              slug: o.company_slug,
              name: o.company_name,
              country: co.country ?? null,
              kind: co.kind,
              wiki: co.wikipedia_title ?? null,
              qid: co.wikidata_qid ?? null,
              top: top?.ultimate_parent_slug ?? null,
            };
          }),
        })),
      }),
    );
  }
  console.error(`clusters>=${min}: ${clusters.length}; matched: ${n}; mentions: ${mentions}`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
