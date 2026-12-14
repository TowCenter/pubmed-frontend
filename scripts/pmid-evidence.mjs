import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { normalizeInstitution as norm } from "../src/lib/institutionSearch.js";
import { key } from "./entity-matching.mjs";
export async function evidence(ids) {
  const dir = ".cache/ror/works";
  mkdirSync(dir, { recursive: true });
  const out = new Map(),
    jobs = [];
  const sorted = [...new Set(ids)].filter((x) => /^\d+$/.test(x)).sort();
  for (let i = 0; i < sorted.length; i += 50) jobs.push(sorted.slice(i, i + 50));
  let done = 0;
  async function worker() {
    while (jobs.length) {
      const batch = jobs.shift(),
        file = dir + "/" + key(batch) + ".json";
      if (!existsSync(file)) {
        const params = new URLSearchParams({
          filter: "pmid:" + batch.join("|"),
          select: "ids,authorships,funders",
          per_page: "100",
        });
        if (process.env.OPENALEX_API_KEY) params.set("api_key", process.env.OPENALEX_API_KEY);
        let data;
        for (let i = 0; i < 5; i++) {
          const res = await fetch("https://api.openalex.org/works?" + params, {
            signal: AbortSignal.timeout(60000),
          }).catch(() => null);
          if (res?.ok) {
            data = await res.json();
            break;
          }
          if (res && res.status < 500 && res.status !== 429)
            throw Error("OpenAlex HTTP " + res.status);
          await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
        }
        if (!data?.results?.length)
          throw Error("No OpenAlex results for batch starting " + batch[0]);
        const slim = [];
        for (const w of data.results) {
          const pmid = w.ids.pmid?.split("/").filter(Boolean).pop();
          if (!batch.includes(pmid)) continue;
          const affiliations = [];
          for (const a of w.authorships || []) {
            const inst = new Map(a.institutions.map((x) => [x.id, x.ror]));
            for (const f of a.affiliations || [])
              for (const id of f.institution_ids || []) {
                if (inst.get(id))
                  affiliations.push([key(norm(f.raw_affiliation_string)), inst.get(id)]);
              }
          }
          slim.push([
            pmid,
            {
              work: w.ids.openalex,
              affiliations,
              funders: (w.funders || [])
                .filter((f) => f.ror)
                .map((f) => [norm(f.display_name), f.ror]),
            },
          ]);
        }
        writeFileSync(file + ".tmp", JSON.stringify(slim));
        renameSync(file + ".tmp", file);
      }
      for (const [id, w] of JSON.parse(readFileSync(file))) out.set(id, w);
      if (++done % 50 === 0) console.log("OpenAlex batches", done);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
  console.log("OpenAlex works", out.size, "of", sorted.length);
  return out;
}
