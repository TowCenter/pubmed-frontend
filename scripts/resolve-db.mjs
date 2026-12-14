import { exportInstitutions } from "./export-institutions.mjs";
import { withPool } from "../db-export.mjs";
import { resolve, key } from "./entity-matching.mjs";
import { readFileSync } from "node:fs";
const [name, ...flags] = process.argv.slice(2);
if (!name || name.startsWith("-") || flags.some((f) => !["--apply","--all-authors"].includes(f))) {
  console.error('Usage: npm run resolve -- "Collection name" [--apply] [--all-authors]');
  process.exit(1);
}
const apply = flags.includes("--apply");
await withPool(async (pool) => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ" + (apply ? "" : " READ ONLY"));
    const query = async (sql) => (await db.query(sql, [name])).rows;
    const scope =
      "SELECT DISTINCT ac.article_id FROM article_collection ac JOIN collection c USING(collection_id) WHERE c.name=$1";
    const authors =
      await query(`SELECT aa.article_id,au.author_id,au.full_name,au.orcid FROM (${scope}) s
      JOIN article_author aa USING(article_id) JOIN author au USING(author_id)
      WHERE nullif(trim(au.full_name),'') IS NOT NULL`);
    const institutions = await query(`WITH scope AS (${scope}), refs AS (
      SELECT DISTINCT institution_id,'funding' AS role FROM scope JOIN article_funding USING(article_id)
      UNION ALL SELECT DISTINCT institution_id,'affiliation' FROM scope JOIN author_affiliation USING(article_id))
      SELECT refs.*,i.name FROM refs JOIN institution i USING(institution_id) WHERE i.name IS NOT NULL`);
    const disclosures = await query(`SELECT DISTINCT co.coi_institution AS name FROM (${scope}) s
      JOIN author_coi co USING(article_id) WHERE nullif(trim(co.coi_institution),'') IS NOT NULL`);
    if (!authors.length && !institutions.length && !disclosures.length)
      throw Error("Unknown or empty collection: " + name);
    const { records, candidates, skipped } = resolve(authors, institutions, disclosures);
    records.sort((a, b) => a.id.localeCompare(b.id));
    candidates.sort((a, b) => a.a.localeCompare(b.a) || a.b.localeCompare(b.b));
    const run = key("v1", name, records, candidates);
    const counts = {};
    for (const r of records) counts[r.role] = (counts[r.role] || 0) + 1;
    console.log({
      collection: name,
      run,
      counts,
      authorPairs: candidates.length,
      skippedLargeBlocks: skipped,
      orcidRecords: records.filter((r) => r.method === "orcid").length,
      unparsed: records.filter((r) => r.method === "unparsed").length,
    });
    if (!apply) {
      await db.query("ROLLBACK");
      console.log("Preview only. No writes.");
      return;
    }
    await db.query(readFileSync(new URL("./resolution-schema.sql", import.meta.url), "utf8"));
    const inserted = await db.query(
      "INSERT INTO resolution.runs(run_id,collection,version) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [run, name, "v1"],
    );
    async function batches(rows, sql) {
      for (let i = 0; i < rows.length; i += 5000)
        await db.query(sql, [run, JSON.stringify(rows.slice(i, i + 5000))]);
    }
    if (inserted.rowCount) {
      await batches(
        records,
        `INSERT INTO resolution.members
        SELECT $1,id,role,source,name,block,method,entity_id,review FROM jsonb_to_recordset($2)
        AS x(id text,role text,source text,name text,block text,method text,entity_id text,review boolean)`,
      );
      await batches(
        candidates,
        `INSERT INTO resolution.author_candidates
        SELECT $1,a,b,count FROM jsonb_to_recordset($2) AS x(a text,b text,count integer)`,
      );
    }
    const result = await db.query(
      `SELECT (SELECT count(*) FROM resolution.members WHERE run_id=$1) AS members,
      (SELECT count(*) FROM resolution.author_candidates WHERE run_id=$1) AS pairs`,
      [run],
    );
    if (+result.rows[0].members !== records.length || +result.rows[0].pairs !== candidates.length)
      throw Error("Count mismatch");
    await db.query(
      "INSERT INTO resolution.active(collection,run_id) VALUES ($1,$2) ON CONFLICT(collection) DO UPDATE SET run_id=excluded.run_id",
      [name, run],
    );
    await db.query("COMMIT");
    console.log(inserted.rowCount ? "Saved and verified." : "Reused existing snapshot.");
  } catch (error) {
    await db.query("ROLLBACK");
    throw new Error(error.message.slice(0, 500));
  } finally {
    db.release();
  }
  await exportInstitutions(pool, name);
});

if (apply) await (await import("./export-coi-groups.mjs")).exportCoiGroups(name, {allAuthors:flags.includes("--all-authors")});
