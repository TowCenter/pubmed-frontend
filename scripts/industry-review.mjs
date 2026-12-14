import { industryName, inProof } from "./industry-names.mjs";
import { withPool } from "../db-export.mjs";
import { fileURLToPath } from "node:url";
import { exportRankings } from "./export-rankings.mjs";

export async function reviewIndustry(collection) {
  if (!collection) throw Error("Specify a collection");
  await withPool(async (pool) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      const { rows } = await db.query(
        `WITH disclosures AS (
 SELECT DISTINCT a.pmid::text AS pmid,trim(part) AS raw_name,co.coi_proof
 FROM article_collection ac JOIN collection c USING(collection_id)
 JOIN article a USING(article_id) JOIN author_coi co USING(article_id)
 CROSS JOIN LATERAL unnest(string_to_array(co.coi_institution,';')) AS part
 WHERE c.name=$1 AND co.coi_proof IS NOT NULL)
 SELECT DISTINCT d.pmid,d.raw_name,d.coi_proof,p.source_id
 FROM disclosures d JOIN resolution.organization_papers p USING(pmid,raw_name)
 WHERE p.collection=$1 AND p.role='disclosure' AND p.ror_id=''`,
        [collection],
      );
      if (!rows.length) throw Error("No unmatched disclosure evidence. Run classify first.");
      const suggestions = new Map();
      for (const { pmid, raw_name, coi_proof, source_id } of rows) {
        const name = industryName(raw_name);
        if (!name || !inProof(raw_name, coi_proof)) continue;
        suggestions.set(source_id + ":" + pmid, { pmid, source_id, name });
      }
      await db.query(`CREATE TABLE IF NOT EXISTS resolution.industry_suggestions(
 collection text,source_id text,pmid text,group_name text NOT NULL,
 PRIMARY KEY(collection,source_id,pmid));
 CREATE OR REPLACE VIEW resolution.industry_review AS
 SELECT s.collection,s.group_name,s.source_id,s.pmid,p.raw_name
 FROM resolution.industry_suggestions s JOIN resolution.organization_papers p USING(collection,source_id,pmid)
 WHERE p.role='disclosure' AND p.ror_id=''`);
      await db.query("DELETE FROM resolution.industry_suggestions WHERE collection=$1", [
        collection,
      ]);
      const result = await db.query(
        `INSERT INTO resolution.industry_suggestions
 SELECT $1,source_id,pmid,name FROM jsonb_to_recordset($2) AS x(source_id text,pmid text,name text)`,
        [collection, JSON.stringify([...suggestions.values()])],
      );
      if (result.rowCount !== suggestions.size) throw Error("Suggestion count mismatch");
      await db.query("COMMIT");
      console.log(collection, result.rowCount, "text-supported name and PMID pairs");
    } catch (e) {
      await db.query("ROLLBACK");
      throw Error(e.message.slice(0, 400));
    } finally {
      db.release();
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await reviewIndustry(process.argv[2]);
  await exportRankings(process.argv[2]);
}
