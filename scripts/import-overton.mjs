import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { withPool } from "../db-export.mjs";

import { policyDOIs as expected } from "../src/v2/policySample.js";
const { retrieved, papers, documents } = JSON.parse(
  await readFile("output/overton-10-results.json", "utf8"),
);
assert.equal(papers.length, 10);
assert.deepEqual(Object.fromEntries(papers.map((p) => [p.pmid, p.doi.toLowerCase()])), expected);
const pairs = documents.flatMap((d) => d.pmids.map((pmid) => [pmid, d.id]));
assert.equal(new Set(documents.map((d) => d.id)).size, 419);
assert.equal(pairs.length, 507);
assert.deepEqual(
  pairs.map((p) => JSON.stringify(p)).sort(),
  papers.flatMap((p) => p.policyDocumentIds.map((id) => JSON.stringify([p.pmid, id]))).sort(),
);
await withPool(async (pool) => {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL lock_timeout = '5s'");
    const { rows } = await db.query(
      `SELECT a.article_id,a.pmid,a.title FROM article a
  JOIN article_collection USING(article_id) JOIN collection USING(collection_id)
  WHERE collection.name='E-Cigs' AND a.pmid=ANY($1)`,
      [Object.keys(expected)],
    );
    assert.equal(rows.length, 10);
    for (const p of papers) {
      const article = rows.find((a) => a.pmid === p.pmid);
      assert.equal(article.title.trim(), p.title.trim());
      p.article_id = article.article_id;
    }
    await db.query(`
  CREATE TABLE IF NOT EXISTS public.policy_source(
   source_id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
   name text NOT NULL, country text NOT NULL, UNIQUE(name,country));
  CREATE TABLE IF NOT EXISTS public.policy_document(
   policy_document_id text PRIMARY KEY, source_id integer NOT NULL REFERENCES public.policy_source,
   title text NOT NULL,published_on date,document_url text,overton_url text,retrieved_at timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS public.overton_lookup(
   article_id integer PRIMARY KEY REFERENCES public.article(article_id),
   doi text NOT NULL, retrieved_at timestamptz NOT NULL);
  CREATE TABLE IF NOT EXISTS public.policy_citation(
   article_id integer REFERENCES public.overton_lookup,policy_document_id text REFERENCES public.policy_document,
   PRIMARY KEY(article_id,policy_document_id));
  CREATE INDEX IF NOT EXISTS policy_citation_document_idx ON public.policy_citation(policy_document_id);
  `);
    const docs = JSON.stringify(documents);
    await db.query(
      `INSERT INTO public.policy_source(name,country)
   SELECT DISTINCT source,country FROM jsonb_to_recordset($1) AS d(source text,country text)
   ON CONFLICT DO NOTHING`,
      [docs],
    );
    await db.query(
      `INSERT INTO public.policy_document
   SELECT d.id,s.source_id,d.title,d.date,d.url,d.overton,$2
   FROM jsonb_to_recordset($1) d(id text,title text,source text,country text,date date,url text,overton text)
   JOIN public.policy_source s ON s.name=d.source AND s.country=d.country
   ON CONFLICT(policy_document_id) DO NOTHING`,
      [docs, retrieved],
    );
    await db.query(
      `INSERT INTO public.overton_lookup
   SELECT article_id,lower(doi),$2 FROM jsonb_to_recordset($1) p(article_id int, doi text)
   ON CONFLICT(article_id) DO NOTHING`,
      [JSON.stringify(papers.map(({ article_id, doi }) => ({ article_id, doi }))), retrieved],
    );
    await db.query(
      `INSERT INTO public.policy_citation
   SELECT a.article_id, pair->>1 FROM jsonb_array_elements($1) pair
   JOIN public.article a ON a.pmid=(pair->>0) WHERE a.article_id=ANY($2)
   ON CONFLICT DO NOTHING`,
      [JSON.stringify(pairs), rows.map((r) => r.article_id)],
    );
    const check = await db.query(
      `SELECT a.pmid,l.doi,c.policy_document_id id FROM public.overton_lookup l
   JOIN public.article a USING(article_id) LEFT JOIN public.policy_citation c USING(article_id)
   WHERE a.article_id=ANY($1)`,
      [rows.map((r) => r.article_id)],
    );
    assert.equal(new Set(check.rows.map((r) => r.pmid)).size, 10);
    for (const r of check.rows) assert.equal(r.doi, expected[r.pmid]);
    assert.deepEqual(
      check.rows
        .filter((r) => r.id)
        .map((r) => JSON.stringify([r.pmid, r.id]))
        .sort(),
      pairs.map((p) => JSON.stringify(p)).sort(),
    );
    await db.query("COMMIT");
    console.log("Verified 10 lookups, 419 policy documents, 507 unique citation links.");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally {
    db.release();
  }
}).catch((e) => {
  console.error(e.code, e.message.slice(0, 180));
  process.exitCode = 1;
});
