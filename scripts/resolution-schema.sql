CREATE SCHEMA IF NOT EXISTS resolution;
CREATE TABLE IF NOT EXISTS resolution.runs (
 run_id text PRIMARY KEY, collection text NOT NULL, version text NOT NULL,
 created_at timestamptz DEFAULT now(), UNIQUE(collection,run_id)
);
CREATE TABLE IF NOT EXISTS resolution.active (
 collection text PRIMARY KEY, run_id text NOT NULL,
 FOREIGN KEY(collection,run_id) REFERENCES resolution.runs(collection,run_id)
);
CREATE TABLE IF NOT EXISTS resolution.members (
 run_id text REFERENCES resolution.runs, member_id text, role text NOT NULL,
 source_id text NOT NULL, raw_name text, block_key text, method text NOT NULL,
 entity_id text NOT NULL, review boolean NOT NULL, PRIMARY KEY(run_id,member_id)
);
CREATE INDEX IF NOT EXISTS members_block ON resolution.members(run_id,block_key);
CREATE TABLE IF NOT EXISTS resolution.author_candidates (
 run_id text, left_id text, right_id text, shared_coauthors integer NOT NULL,
 PRIMARY KEY(run_id,left_id,right_id),
 FOREIGN KEY(run_id,left_id) REFERENCES resolution.members,
 FOREIGN KEY(run_id,right_id) REFERENCES resolution.members
);
CREATE TABLE IF NOT EXISTS resolution.decisions (
 member_id text PRIMARY KEY, entity_id text NOT NULL, canonical_name text NOT NULL,
 reviewed_at timestamptz DEFAULT now()
);
CREATE OR REPLACE VIEW resolution.current_entities AS
 SELECT a.collection,m.run_id,m.member_id,m.role,m.source_id,m.raw_name,m.block_key,
 coalesce(d.entity_id,m.entity_id) AS entity_id,
 coalesce(d.canonical_name,m.raw_name) AS display_name,
 CASE WHEN d.member_id IS NOT NULL THEN 'reviewed' ELSE m.method END AS method,
 d.member_id IS NULL AND m.review AS needs_review
 FROM resolution.active a JOIN resolution.members m USING(run_id)
 LEFT JOIN resolution.decisions d USING(member_id);
CREATE OR REPLACE VIEW resolution.author_review AS
 SELECT a.collection,c.left_id,l.raw_name AS left_name,c.right_id,r.raw_name AS right_name,c.shared_coauthors
 FROM resolution.active a JOIN resolution.author_candidates c USING(run_id)
 JOIN resolution.members l ON l.run_id=c.run_id AND l.member_id=c.left_id
 JOIN resolution.members r ON r.run_id=c.run_id AND r.member_id=c.right_id
 LEFT JOIN resolution.decisions dl ON dl.member_id=c.left_id
 LEFT JOIN resolution.decisions dr ON dr.member_id=c.right_id
 WHERE coalesce(dl.entity_id,l.entity_id)<>coalesce(dr.entity_id,r.entity_id)
 AND (dl.member_id IS NULL OR dr.member_id IS NULL);
CREATE OR REPLACE VIEW resolution.organization_review AS
 SELECT block_key,array_agg(DISTINCT raw_name ORDER BY raw_name) AS variants,
 array_agg(DISTINCT role) AS roles,count(DISTINCT member_id) AS members
 FROM resolution.current_entities WHERE block_key LIKE 'org:%'
 GROUP BY block_key HAVING count(DISTINCT entity_id)>1 AND bool_or(method<>'reviewed');
