import { writeReport } from "./ror-report.mjs";
import { evidence } from "./pmid-evidence.mjs";
import { paperMatch } from "./paper-match.mjs";
import { normalizeInstitution as norm } from "../src/lib/institutionSearch.js";
import { families, sectors } from "./ror-sector.mjs";
import { withPool } from "../db-export.mjs";
import { registry, version, source } from "./ror-registry.mjs";
import { buildIndex } from "./ror-match.mjs";
import { key } from "./entity-matching.mjs";
import { slugify } from "../src/lib/collectionSlug.js";
import { writeFileSync, mkdirSync } from "node:fs";
const [collection, ...flags] = process.argv.slice(2);
if (!collection || collection.startsWith("-") || flags.some((f) => f !== "--apply"))
  throw Error('Usage: npm run classify -- "E-Cigs" [--apply]');
const { match, orgs } = buildIndex(registry());
const rows = await withPool(
  async (db) =>
    (
      await db.query(
        `
 WITH scope AS (SELECT DISTINCT article_id,pmid FROM article_collection JOIN collection USING(collection_id)
 JOIN article USING(article_id) WHERE collection.name=$1 AND pmid IS NOT NULL),
 refs AS (SELECT 'funding' AS role,institution_id,pmid FROM scope JOIN article_funding USING(article_id)
 UNION ALL SELECT 'affiliation',institution_id,pmid FROM scope JOIN author_affiliation USING(article_id)),
 papers AS (SELECT role,institution_id,array_agg(DISTINCT pmid::text) AS ids FROM refs GROUP BY role,institution_id)
 SELECT role,institution_id::text AS source_id,i.name AS raw,ids,NULL::text[] AS proofs FROM papers JOIN institution i USING(institution_id)
 WHERE nullif(trim(i.name),'') IS NOT NULL
 UNION ALL SELECT 'disclosure',NULL,trim(part),array_agg(DISTINCT pmid::text),array_agg(DISTINCT pmid::text) FILTER(WHERE position(lower(trim(part)) in lower(coi_proof))>0 AND length(trim(part))>=4) FROM scope JOIN author_coi USING(article_id)
 CROSS JOIN LATERAL unnest(string_to_array(coi_institution,';')) AS part WHERE trim(part)<>'' GROUP BY trim(part)
 `,
        [collection],
      )
    ).rows,
);
if (!rows.length) throw Error("Unknown or empty collection");
const works = await evidence(
  await withPool(async (db) =>
    (
      await db.query(
        "SELECT DISTINCT pmid::text FROM article JOIN article_collection USING(article_id) JOIN collection USING(collection_id) WHERE collection.name=$1",
        [collection],
      )
    ).rows.map((r) => r.pmid),
  ),
);
const used = new Set(),
  links = [],
  report = { collection, version, source, roles: {} };
function include(id) {
  if (used.has(id) || !orgs.has(id)) return;
  used.add(id);
  orgs.get(id).parents.forEach(include);
}
for (const role of ["funding", "affiliation", "disclosure"]) {
  const checked = new Set(),
    all = new Set(),
    covered = new Set(),
    rank = new Map(),
    miss = [];
  let matched = 0,
    ambiguous = 0,
    total = 0;
  for (const row of rows) {
    if (row.role !== role) continue;
    total++;
    const { raw, ids } = row;
    const { matches, possible } = match(raw, role);
    const source_id = row.source_id || key(raw);
    ids.forEach((p) => all.add(p));
    const grouped = new Map();
    const family = families.get(norm(raw));
    const proofs = new Set(row.proofs || []);
    if (family) include(family);
    possible.forEach(include);
    if (family && orgs.has(family) && !matches.length && !possible.includes(family))
      possible.push(family);
    let any = false;
    for (const pmid of ids) {
      const work = works.get(pmid);
      const paper = paperMatch(raw, role, work, orgs, matches);
      if (paper.length) checked.add(pmid);
      const chosen = paper.length ? paper.map((id) => ({ id, method: "openalex_pmid" })) : matches;
      if (chosen.length) {
        any = true;
        covered.add(pmid);
      }
      for (const { id, method } of chosen.length
        ? chosen
        : [{ id: "", method: possible.length ? "ambiguous" : "unmatched" }]) {
        if (id) {
          include(id);
          if (!rank.has(id)) rank.set(id, new Set());
          rank.get(id).add(pmid);
        }
        const proof = proofs.has(pmid);
        const k = id + method + proof;
        if (!grouped.has(k))
          grouped.set(k, {
            role,
            source_id,
            id,
            method,
            ids: [],
            works: [],
            possible,
            raw,
            proof,
            family: family || null,
          });
        grouped.get(k).ids.push(pmid);
        if (paper.length) grouped.get(k).works.push(work.work);
      }
    }
    links.push(...grouped.values());
    if (any) matched++;
    else {
      if (possible.length) ambiguous++;
      miss.push({
        name: role === "affiliation" ? raw.replace(/\S+@\S+/g, "[email]") : raw,
        papers: ids.length,
        possible,
      });
    }
  }
  const sorted = [...rank]
    .map(([id, s]) => ({ ...orgs.get(id), papers: s.size }))
    .sort((a, b) => b.papers - a.papers || a.label.localeCompare(b.label));
  const summary = {
    pmidEvidence: checked.size,
    total,
    matched,
    ambiguous,
    papers: all.size,
    covered: covered.size,
    organizations: rank.size,
  };
  miss.sort((a, b) => b.papers - a.papers || a.name.localeCompare(b.name));
  report.roles[role] = { summary, rankings: sorted, review: miss.slice(0, 100) };
  console.log(
    role,
    summary,
    sorted.slice(0, 5).map((x) => [x.label, x.papers]),
    miss.slice(0, 5).map((x) => [x.name.slice(0, 70), x.papers]),
  );
}
mkdirSync(".cache/ror", { recursive: true });
writeFileSync(".cache/ror/" + slugify(collection) + "-audit.json", JSON.stringify(report, null, 2));
writeReport(report, ".cache/ror/" + slugify(collection) + "-audit.html");
if (flags.includes("--apply"))
  await withPool(async (pool) => {
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query(`CREATE SCHEMA IF NOT EXISTS resolution;
 CREATE TABLE IF NOT EXISTS resolution.ror_registry(
 version text,ror_id text,display_name text,types text[],parent_ids text[],countries text[],PRIMARY KEY(version,ror_id));
 CREATE TABLE IF NOT EXISTS resolution.ror_matches(
 collection text,role text,source_id text,version text,ror_id text,method text,pmids text[],candidates text[],openalex_works text[],raw_name text,disclosure_text_hit boolean,family_candidate text,
 PRIMARY KEY(collection,role,source_id,ror_id,method,disclosure_text_hit));
 CREATE OR REPLACE VIEW resolution.classified_organizations AS
 SELECT m.*,r.display_name,r.types,r.parent_ids,r.countries FROM resolution.ror_matches m
 LEFT JOIN resolution.ror_registry r USING(version,ror_id)`);
      const records = [...used].map((id) => orgs.get(id));
      await db.query(
        `CREATE TABLE IF NOT EXISTS resolution.ror_sectors(ror_id text PRIMARY KEY, sector text, source_url text)`,
      );
      await db.query(`CREATE OR REPLACE VIEW resolution.organization_papers AS
        SELECT m.collection,m.role,m.source_id,m.raw_name,p.pmid,m.ror_id,m.display_name,m.types,m.parent_ids,m.method,
        m.openalex_works[p.n::int] AS openalex_work,m.disclosure_text_hit,m.family_candidate,f.display_name AS suggested_family,
        f.types AS suggested_types,s.sector,s.source_url,m.version
        FROM resolution.classified_organizations m CROSS JOIN LATERAL unnest(m.pmids) WITH ORDINALITY p(pmid,n)
        LEFT JOIN resolution.ror_registry f ON f.version=m.version AND f.ror_id=m.family_candidate
        LEFT JOIN resolution.ror_sectors s ON s.ror_id=coalesce(nullif(m.ror_id,''),m.family_candidate)`);
      for (const [id, [sector, url]] of Object.entries(sectors))
        await db.query(
          "INSERT INTO resolution.ror_sectors VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",
          ["https://ror.org/" + id, sector, url],
        );
      for (let i = 0; i < records.length; i += 2000)
        await db.query(
          `INSERT INTO resolution.ror_registry
 SELECT $1,id,label,types,parents,countries FROM jsonb_to_recordset($2) AS x(id text,label text,types text[],parents text[],countries text[])
 ON CONFLICT DO NOTHING`,
          [version, JSON.stringify(records.slice(i, i + 2000))],
        );
      await db.query("DELETE FROM resolution.ror_matches WHERE collection=$1", [collection]);
      for (let i = 0; i < links.length; i += 3000)
        await db.query(
          `INSERT INTO resolution.ror_matches
 SELECT $1,role,source_id,$2,id,method,ids,possible,works,raw,proof,family FROM jsonb_to_recordset($3)
 AS x(role text,source_id text,id text,method text,ids text[],possible text[],works text[],raw text,proof boolean,family text)`,
          [collection, version, JSON.stringify(links.slice(i, i + 3000))],
        );
      const check = await db.query(
        `SELECT count(*)::int AS n,count(*) FILTER(WHERE ror_id<>'' AND types IS NULL)::int AS broken
 FROM resolution.classified_organizations WHERE collection=$1`,
        [collection],
      );
      if (check.rows[0].n !== links.length || check.rows[0].broken)
        throw Error("Verification failed");
      await db.query("COMMIT");
      console.log("Verified and saved", links.length);
    } catch (e) {
      await db.query("ROLLBACK");
      throw new Error(e.message.slice(0, 300));
    } finally {
      db.release();
    }
  });
if(flags.includes("--apply")) await (await import("./export-rankings.mjs")).exportRankings(collection);
