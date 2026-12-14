// Shared Postgres queries for offline exports and the dashboard API.
import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';


// Aggregate each relationship once for the selected papers before joining.
const articleSql = (single = false) => `
WITH scope AS MATERIALIZED (
 SELECT a.article_id FROM article a JOIN article_embedding e USING(article_id)
 WHERE ${single ? 'a.pmid=$2 AND' : '$1::text IS NULL OR'} EXISTS (
 SELECT 1 FROM article_collection ac JOIN collection col USING(collection_id)
 WHERE ac.article_id=a.article_id AND col.name=$1)
), disclosures AS MATERIALIZED (
 SELECT co.article_id,co.author_id,NULLIF(btrim(co.coi_institution),'') AS org,
 NULLIF(btrim(co."COI_raw_text"),'') AS proof
 FROM author_coi co JOIN scope USING(article_id)
), by_author AS (
 SELECT article_id,author_id,array_agg(DISTINCT org) AS orgs
 FROM disclosures WHERE org IS NOT NULL GROUP BY article_id,author_id
), authors AS (
 SELECT aa.article_id,string_agg(au.full_name,'; ' ORDER BY aa.author_order) AS authors,
 json_agg(json_build_object('name',au.full_name,'coi',d.orgs) ORDER BY aa.author_order) AS authors_detail
 FROM scope JOIN article_author aa USING(article_id) JOIN author au USING(author_id)
 LEFT JOIN by_author d USING(article_id,author_id) GROUP BY aa.article_id
), by_paper AS (
 SELECT article_id,string_agg(DISTINCT proof,' | ') AS coi,string_agg(DISTINCT org,'; ') AS coi_org
 FROM disclosures GROUP BY article_id
), affiliations AS (
 SELECT af.article_id,string_agg(DISTINCT i.name,'; ') AS affiliations FROM scope
 JOIN author_affiliation af USING(article_id) JOIN institution i USING(institution_id) GROUP BY af.article_id
), funders AS (
 SELECT fu.article_id,string_agg(DISTINCT i.name,'; ') AS funding FROM scope
 JOIN article_funding fu USING(article_id) JOIN institution i USING(institution_id) GROUP BY fu.article_id
), terms AS (
 SELECT ak.article_id,string_agg(k.keyword_text,'; ' ORDER BY ak.keyword_id) AS keywords FROM scope
 JOIN article_keyword ak USING(article_id) JOIN keyword k USING(keyword_id) GROUP BY ak.article_id
), memberships AS (
 SELECT ac.article_id,string_agg(DISTINCT col.name,'; ' ORDER BY col.name) AS collections FROM scope
 JOIN article_collection ac USING(article_id) JOIN collection col USING(collection_id) GROUP BY ac.article_id
)
SELECT a.pmid,a.title,a.abstract,a.journal,a.publication_year,a.publication_month,a.publication_day,
 a.pubmed_url,e.x,e.y,au.authors,au.authors_detail,t.keywords,
 (SELECT string_agg(c.citing_pmid,';') FROM article_citation c WHERE c.article_id=a.article_id) AS cited_by_pmids,
 d.coi,d.coi_org,af.affiliations,f.funding,m.collections
FROM scope JOIN article a USING(article_id) JOIN article_embedding e USING(article_id)
LEFT JOIN authors au USING(article_id) LEFT JOIN by_paper d USING(article_id)
LEFT JOIN affiliations af USING(article_id) LEFT JOIN funders f USING(article_id)
LEFT JOIN terms t USING(article_id) LEFT JOIN memberships m USING(article_id)
`;
function buildSql(collection) {
  return {sql: articleSql(),params:[collection || null]};
}

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Build an ISO YYYY-MM-DD that `new Date()` parses, from messy parts. */
function isoDate(year, month, day) {
  if (year == null || `${year}`.trim() === '') return '';
  const y = parseInt(`${year}`, 10);
  if (Number.isNaN(y)) return '';
  let mo = 1;
  const m = `${month ?? ''}`.trim().toLowerCase();
  if (m) {
    if (MONTHS[m.slice(0, 3)]) mo = MONTHS[m.slice(0, 3)];
    else if (/^\d+$/.test(m)) mo = Math.min(12, Math.max(1, parseInt(m, 10)));
  }
  let da = 1;
  const d = `${day ?? ''}`.trim();
  if (/^\d+$/.test(d)) da = Math.min(31, Math.max(1, parseInt(d, 10)));
  return `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
}

/** Open a pool for one query, run `fn(pool)`, and always close it after. */
export async function withPool(fn) {
  const { default: pg } = await import('pg');
  const caPath = process.env.DB_SSL_CA || 'global-bundle.pem';
  const ca = fs.readFileSync(path.resolve(caPath), 'utf8');

  const pool = new pg.Pool({
    host: process.env.DB_HOST,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: { ca, rejectUnauthorized: true }, // verify cert against RDS CA bundle
  });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

export async function collectionInventory() {
  return withPool(async pool => (await pool.query(`
    SELECT c.name, count(DISTINCT ac.article_id)::integer AS papers
    FROM collection c LEFT JOIN article_collection ac USING(collection_id)
    GROUP BY c.collection_id,c.name ORDER BY c.name
  `)).rows);
}

/** Names of every collection that has at least one article, e.g. ["Creatine", "E-Cigs"]. */
export async function listCollections() {
  return withPool(async (pool) => {
    const { rows } = await pool.query(`
      SELECT col.name FROM collection col
      WHERE EXISTS (SELECT 1 FROM article_collection ac WHERE ac.collection_id = col.collection_id)
      ORDER BY col.name
    `);
    return rows.map((r) => r.name);
  });
}

/**
 * Query Postgres and return a CSV string with the columns the app expects.
 * Pass `{ collection: "Creatine" }` to restrict to just that collection's
 * articles; omit it for the full (unscoped) set.
 */
export async function buildCsv({ collection } = {}) {
  const { sql, params } = buildSql(collection);
  return withPool(async (pool) => {
    const { rows } = await pool.query(sql, params);
    const out = rows.map(articleRow);
    return Papa.unparse(out);
  });
}

function articleRow(r) {
    return {
      pmid: r.pmid,
      title: r.title,
      abstract: r.abstract,
      journal: r.journal,
      authors: r.authors,
      authors_detail: r.authors_detail ? JSON.stringify(r.authors_detail) : '',
      keywords: r.keywords,
      coi: r.coi,
      coi_org: r.coi_org,
      affiliations: r.affiliations,
      funding: r.funding,
      collections: r.collections,
      cited_by_pmids: r.cited_by_pmids,
      url: r.pubmed_url,
      date: isoDate(r.publication_year, r.publication_month, r.publication_day),
      x: r.x,
      y: r.y,
    };
}

export async function articleDetail(db, collection, pmid) {
  const sql = articleSql(true);
  const {rows} = await db.query(sql,[collection,pmid]);
  if (!rows.length) return null;
  const row = articleRow(rows[0]);
  delete row.collections;
  row.cited_by_pmids ??= '';
  return row;
}

// Match the DOI normalization used by the enrichment job, including proxy URLs.
export async function sciteForCollection(collection) {
  return withPool(async pool => {
    const {rows} = await pool.query(String.raw`
      WITH normalized AS MATERIALIZED (
        SELECT a.article_id, a.pmid, regexp_replace(
        coalesce(substring(lower(btrim(a.doi)) from '10\.\d{4,9}/[^\s]+'),
                 regexp_replace(lower(btrim(a.doi)), '^doi:\s*', '')),
        '[)\],.;]+$', '') AS doi
        FROM article a WHERE a.pmid IS NOT NULL AND a.doi IS NOT NULL
      ), unique_dois AS (
        SELECT doi FROM normalized GROUP BY doi HAVING count(DISTINCT pmid) = 1
      )
      SELECT a.pmid, t.doi, t.total, t.supporting, t.contradicting, t.mentioning,
             t.unclassified, t.citing_publications
      FROM normalized a
      JOIN unique_dois u ON u.doi = a.doi
      JOIN article_collection ac ON ac.article_id = a.article_id
      JOIN collection c ON c.collection_id = ac.collection_id
      JOIN article_scite_tallies t ON t.doi = a.doi
      WHERE c.name = $1 AND t.status = 'ok'
    `, [collection]);
    return Object.fromEntries(rows.map(({pmid,...counts})=>[pmid,counts]));
  });
}

// Keep the extracted passage attached to its original author and organization
// list. A passage can describe several relationships on the same paper.
export async function disclosureReasons(collection) {
  return withPool(async pool => {
    const {rows} = await pool.query(`
      SELECT DISTINCT a.pmid, btrim(au.full_name) AS author,
        btrim(co.coi_institution) AS organizations,
        nullif(btrim(co.coi_proof),'') AS proof,
        co.coi_reasons,
        (SELECT jsonb_agg(jsonb_build_object('organization',r.organization,
            'reason',r.reason,'status',r.status) ORDER BY r.organization,r.reason)
         FROM public.author_coi_reasons r
         WHERE r.article_id=co.article_id AND r.author_id=co.author_id
           AND r.source_key=md5(jsonb_build_array(co.coi_institution,co.coi_proof)::text)
           AND r.version='rules-v1') AS reasons
      FROM author_coi co JOIN article a USING(article_id)
      JOIN author au USING(author_id)
      JOIN article_collection ac USING(article_id)
      JOIN collection col USING(collection_id)
      WHERE col.name=$1 AND nullif(btrim(co.coi_institution),'') IS NOT NULL
        AND nullif(btrim(au.full_name),'') IS NOT NULL AND a.pmid IS NOT NULL
      ORDER BY a.pmid, author, organizations`, [collection]);
    return rows;
  });
}

// Local E-Cigs coverage includes completed lookups with zero citations.
export async function policyPilot() {
  return withPool(async db => {
    const {rows} = await db.query(`
      SELECT a.pmid, l.doi, l.retrieved_at, d.policy_document_id AS id, d.title,
        d.published_on::text AS date, d.document_url AS url, d.overton_url AS overton,
        s.name AS source, s.country
      FROM public.overton_lookup l JOIN public.article a USING(article_id)
      LEFT JOIN public.policy_citation c USING(article_id)
      LEFT JOIN public.policy_document d USING(policy_document_id)
      LEFT JOIN public.policy_source s USING(source_id)
      WHERE lower(trim(a.doi))=lower(trim(l.doi))
        AND EXISTS (SELECT 1 FROM public.article_collection ac
          JOIN public.collection c USING(collection_id)
          WHERE ac.article_id=a.article_id AND c.name=$1)
      ORDER BY a.pmid,d.policy_document_id`,
      ['E-Cigs']);
    const papers=new Map(), documents=new Map();
    for(const {pmid,doi,retrieved_at,...doc} of rows){
      papers.set(pmid,{pmid,doi,retrieved:retrieved_at});
      if(!doc.id)continue;
      if(!documents.has(doc.id))documents.set(doc.id,{...doc,pmids:[]});
      documents.get(doc.id).pmids.push(pmid);
    }
    return {papers:[...papers.values()],documents:[...documents.values()]};
  });
}
