import { withPool } from "../db-export.mjs";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { slugify } from "../src/lib/collectionSlug.js";

export async function exportRankings(collection) {
  await withPool(async (db) => {
    const { rows } = await db.query(
      `
 SELECT collection,ror_id AS id,display_name AS name,types,role,array_agg(DISTINCT pmid ORDER BY pmid) AS ids
 FROM resolution.organization_papers WHERE ror_id<>'' AND ($1::text IS NULL OR collection=$1)
 GROUP BY collection,ror_id,display_name,types,role`,
      [collection || null],
    );
    const sets = new Map();
    for (const { collection, id, name, types, role, ids } of rows) {
      if (!sets.has(collection)) sets.set(collection, new Map());
      const orgs = sets.get(collection);
      if (!orgs.has(id))
        orgs.set(id, { id, name, types, funding: [], affiliation: [], disclosure: [] });
      orgs.get(id)[role] = ids;
    }
    const review = (await db.query("SELECT to_regclass('resolution.industry_review') AS available"))
      .rows[0].available;
    if (review) {
      const { rows: suggestions } = await db.query(
        `SELECT collection,group_name AS name,array_agg(DISTINCT raw_name ORDER BY raw_name) AS aliases,array_agg(DISTINCT pmid ORDER BY pmid) AS disclosure
   FROM resolution.industry_review WHERE ($1::text IS NULL OR collection=$1) GROUP BY collection,group_name`,
        [collection || null],
      );
      for (const row of suggestions) {
        const id = "suggestion:" + row.name;
        sets
          .get(row.collection)
          ?.set(id, {
            id,
            name: row.name,
            aliases: row.aliases,
            suggested: true,
            types: ["company"],
            funding: [],
            affiliation: [],
            disclosure: row.disclosure,
          });
      }
    }
    for (const [name, orgs] of sets) {
      writeFileSync(
        new URL("../public/rankings-" + slugify(name) + ".json", import.meta.url),
        JSON.stringify([...orgs.values()]),
      );
      console.log(name, orgs.size, "ranking entries");
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await exportRankings();
