import { publishedCollections } from "./published-collections.mjs";
import { withPool } from "../db-export.mjs";
import { writeFileSync } from "node:fs";
import { slugify } from "../src/lib/collectionSlug.js";

export async function exportInstitutions(db, collection) {
  const { rows } = await db.query(
    `
    WITH scope AS (SELECT DISTINCT article_id,pmid FROM article_collection
      JOIN collection USING(collection_id) JOIN article USING(article_id) WHERE collection.name=$1),
    refs AS (
      SELECT 'funding' AS role,institution_id,pmid FROM scope JOIN article_funding USING(article_id)
      UNION ALL SELECT 'affiliation',institution_id,pmid FROM scope JOIN author_affiliation USING(article_id)
    ), papers AS (SELECT role,institution_id::text AS source_id,array_agg(DISTINCT pmid::text) AS ids
      FROM refs WHERE pmid IS NOT NULL GROUP BY role,institution_id)
    SELECT p.role,coalesce(r.raw_name,i.name) AS raw_name,r.display_name,r.method,r.block_key,r.entity_id,p.ids
    FROM papers p JOIN institution i ON i.institution_id::text=p.source_id
    LEFT JOIN resolution.current_entities r ON r.role=p.role AND r.source_id=p.source_id AND r.collection=$1
    WHERE nullif(btrim(coalesce(r.raw_name,i.name)),'') IS NOT NULL ORDER BY raw_name,p.source_id`,
    [collection],
  );
  const groups = new Map();
  for (const r of rows) {
    const reviewed = r.method === "reviewed";
    const key = reviewed ? "review:" + r.entity_id : r.block_key || "raw:" + r.raw_name;
    if (!groups.has(key))
      groups.set(key, { names: new Set(), funding: new Set(), affiliations: new Set(), reviewed });
    const g = groups.get(key);
    g.names.add(r.raw_name);
    if (reviewed) g.label = r.display_name;
    for (const id of r.ids) g[r.role === "funding" ? "funding" : "affiliations"].add(id);
  }
  const data = Array.from(groups.values(), (g) => [
    g.label || null,
    [...g.names],
    [...g.funding],
    [...g.affiliations],
  ]);
  writeFileSync(
    new URL("../public/institutions-" + slugify(collection) + ".json", import.meta.url),
    JSON.stringify(data),
  );
  console.log(
    collection,
    data.length,
    "organization groups,",
    data.filter((g) => g[1].length > 1).length,
    "with variants",
  );
}
if (
  process.argv[1] === new URL(import.meta.url).pathname ||
  process.argv[1] === decodeURIComponent(new URL(import.meta.url).pathname)
) {
  await withPool(async (pool) => {
    const { rows } = await pool.query("SELECT collection FROM resolution.active WHERE collection = ANY($1::text[])",[publishedCollections]);
    for (const { collection } of rows) await exportInstitutions(pool, collection);
  });
}
