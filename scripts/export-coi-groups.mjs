import { withPool } from "../db-export.mjs";
import { extendCollectionGroups } from "./collection-variants.mjs";
import { key } from "./entity-matching.mjs";
import { industryName } from "./industry-names.mjs";
import { slugify } from "../src/lib/collectionSlug.js";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function exportCoiGroups(collection, {allAuthors = true} = {}) {
  await withPool(async (db) => {
    const { rows: active } = await db.query(
      `SELECT DISTINCT c.name AS collection FROM collection c JOIN article_collection USING(collection_id)
       WHERE ($1::text IS NULL OR c.name=$1)`,
      [collection || null],
    );
    for (const { collection: name } of active) {
      const { rows } = await db.query(
        `WITH disclosed AS (
 SELECT DISTINCT co.author_id::text AS source_id FROM author_coi co
 JOIN article_collection ac USING(article_id) JOIN collection c USING(collection_id)
 WHERE c.name=$1 AND nullif(trim(co.coi_institution),'') IS NOT NULL)
 SELECT e.source_id,e.member_id,e.raw_name,e.role,e.entity_id,e.block_key,e.method,e.display_name,
 d.source_id IS NOT NULL AS disclosed FROM resolution.current_entities e LEFT JOIN disclosed d USING(source_id)
 WHERE e.collection=$1 AND e.role IN ('disclosure','author')`,
        [name],
      );
      // New collections may predate their first registry resolution run.
      if (!rows.length) {
        const { rows: candidates } = await db.query(`
          WITH scope AS (SELECT article_id FROM article_collection JOIN collection USING(collection_id)
                        WHERE name=$1)
          SELECT DISTINCT 'author' AS role, btrim(full_name) AS raw_name, author_id::text AS source_id
          FROM scope JOIN article_author USING(article_id) JOIN author USING(author_id)
          WHERE nullif(btrim(full_name),'') IS NOT NULL
          UNION
          SELECT 'disclosure', btrim(coi_institution), NULL FROM scope JOIN author_coi USING(article_id)
          WHERE nullif(btrim(coi_institution),'') IS NOT NULL`, [name]);
        for (const row of candidates) {
          rows.push({...row, member_id:row.source_id, entity_id:row.source_id, method:'source'});
        }
      }
      const { rows: pairs } = await db.query(
        "SELECT * FROM resolution.author_review WHERE collection=$1",
        [name],
      );
      const authors = new Map(),
        byName = new Map(),
        buckets = new Map(),
        groups = [];
      function add(k, r) {
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(r);
      }
      for (const r of rows) {
        if (r.role === "author") {
          authors.set(r.member_id, r);
          if (!byName.has(r.raw_name)) byName.set(r.raw_name, new Set());
          byName.get(r.raw_name).add(r.entity_id);
          if (["orcid", "reviewed"].includes(r.method)) add("author:" + r.entity_id, r);
        } else {
          const family = industryName(r.raw_name);
          const k =
            r.method === "reviewed"
              ? "reviewed:" + r.entity_id
              : family
                ? "industry:" + family
                : r.block_key;
          if (k) add(k, r);
        }
      }
      const degree = new Map();
      for (const p of pairs)
        for (const id of [p.left_id, p.right_id]) degree.set(id, (degree.get(id) || 0) + 1);
      for (const p of pairs) {
        const a = authors.get(p.left_id),
          b = authors.get(p.right_id);
        if (
          !a ||
          !b ||
          a.method !== "source" ||
          b.method !== "source" ||
          p.shared_coauthors < 2 ||
          degree.get(a.member_id) !== 1 ||
          degree.get(b.member_id) !== 1
        )
          continue;
        emit("pair:" + p.shared_coauthors, [a, b]);
      }
      function emit(k, members) {
        const author = members[0].role === "author";
        if (
          author &&
          ((!allAuthors && name !== "Energy Drinks" && !members.some((r) => r.disclosed)) ||
            members.some((r) => byName.get(r.raw_name).size > 1))
        )
          return;
        const memberNames = [...new Set(members.map((r) => r.raw_name))].sort();
        if (memberNames.length < 2) return;
        const label = author ? "Author" : "Org";
        const reviewed = members.every((r) => r.method === "reviewed");
        const pair = k.startsWith("pair:");
        const family = k.startsWith("industry:");
        const display = reviewed
          ? members[0].display_name
          : family
            ? k.slice(9)
            : [...memberNames].sort((a, b) =>
                author ? b.length - a.length : a.length - b.length,
              )[0];
        groups.push({
          id: "merge:er-coi-" + key(name, label, memberNames).slice(0, 20),
          name: display,
          label,
          memberNames,
          members: memberNames.map((n) => (author ? "a:" : "o:") + n),
          provisional: !reviewed && (!author || pair),
          reason: reviewed
            ? "Reviewed identity"
            : pair
              ? k.slice(5) + " shared co-authors"
              : author
                ? "Shared ORCID"
                : family
                  ? "Suggested company name group"
                  : "Similar organization names",
        });
      }
      for (const [k, records] of buckets) emit(k, records);
      let exported = groups;
      if (allAuthors || name === "Energy Drinks") {
        const occupied = new Set(groups.filter(g=>g.label==="Author").flatMap(g=>g.memberNames));
        const initials = new Map();
        for (const r of authors.values()) {
          const parts = r.raw_name.trim().toLowerCase().replaceAll(".", "").split(/\s+/);
          if (parts.length < 3) continue;
          const surname = parts.pop();
          const signature = surname + "|" + parts.map(p=>p[0]).join("");
          if (!initials.has(signature)) initials.set(signature, []);
          initials.get(signature).push({r, parts});
        }
        const {rows: bylines} = await db.query(`SELECT aa.author_id::text AS id, aa.article_id
          FROM article_author aa JOIN article_collection ac USING(article_id)
          JOIN collection c USING(collection_id) WHERE c.name=$1`, [name]);
        const papers = new Map();
        for (const {id,article_id} of bylines) {
          if (!papers.has(id)) papers.set(id,new Set());
          papers.get(id).add(article_id);
        }
        for (const pair of initials.values()) {
          if (pair.length !== 2) continue;
          const short = pair.find(x=>x.parts.every(p=>p.length===1));
          const full = pair.find(x=>x.parts[0].length>1);
          if (!short || !full) continue;
          const records = [short.r,full.r];
          if (records.some(r=>occupied.has(r.raw_name) || byName.get(r.raw_name).size!==1 ||
              !["source","orcid"].includes(r.method))) continue;
          if (new Set(records.filter(r=>r.method==="orcid").map(r=>r.entity_id)).size>1) continue;
          if ([...(papers.get(short.r.source_id)||[])].some(p=>papers.get(full.r.source_id)?.has(p))) continue;
          const memberNames = records.map(r=>r.raw_name).sort();
          groups.push({id:"merge:er-coi-"+key(name,"Author",memberNames).slice(0,20),
            label:"Author",name:full.r.raw_name,memberNames,members:memberNames.map(n=>"a:"+n),
            provisional:true,reason:"Same surname and initials; one matching full name in this collection."});
          memberNames.forEach(n => occupied.add(n));
        }
        // A full first name can appear both with and without a middle initial.
        // Compare within the collection, keeping homonyms and conflicting IDs apart.
        const byFirstLast = new Map();
        for (const r of authors.values()) {
          const parts = r.raw_name.trim().normalize("NFC").toLowerCase().replaceAll(".", "").split(/\s+/);
          if (parts.length < 2 || parts[0].length < 2) continue;
          const signature = parts[0] + "|" + parts.at(-1);
          if (!byFirstLast.has(signature)) byFirstLast.set(signature, []);
          byFirstLast.get(signature).push({r, parts});
        }
        for (const candidates of byFirstLast.values()) {
          if (candidates.length !== 2) continue;
          const bare = candidates.find(c => c.parts.length === 2)?.r;
          const expanded = candidates.find(c => c.parts.length === 3 && /^\p{L}$/u.test(c.parts[1]))?.r;
          if (!bare || !expanded) continue;
          const records = [bare, expanded];
          if (records.some(r => occupied.has(r.raw_name) || byName.get(r.raw_name).size !== 1 ||
              !["source", "orcid"].includes(r.method))) continue;
          if (records.every(r => r.method === "orcid") && bare.entity_id !== expanded.entity_id) continue;
          if ([...(papers.get(bare.source_id) || [])].some(id => papers.get(expanded.source_id)?.has(id))) continue;
          const memberNames = records.map(r => r.raw_name).sort();
          groups.push({
            id: "merge:er-coi-" + key(name, "Author", memberNames).slice(0, 20),
            label: "Author", name: expanded.raw_name, memberNames, members: memberNames.map(n => "a:" + n),
            provisional: true, reason: "Same first and last names, with one optional middle initial and no competing full name in this collection."
          });
          memberNames.forEach(n => occupied.add(n));
        }
        exported = extendCollectionGroups(name, rows, papers, groups);
      }
      writeFileSync(
        new URL("../public/coi-groups-" + slugify(name) + ".json", import.meta.url),
        JSON.stringify(exported),
      );
      console.log(
        name,
        exported.filter((g) => g.label === "Org").length,
        "org groups",
        exported.filter((g) => g.label === "Author").length,
        "author groups",
      );
    }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await exportCoiGroups(process.argv.slice(2).find(arg=>!arg.startsWith('--')));
