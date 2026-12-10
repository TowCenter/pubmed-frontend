import { createHash } from "node:crypto";
import { affiliationNames, normalizeInstitution } from "../src/lib/institutionSearch.js";

export const key = (...parts) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const split = (s) =>
  s
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean);
function orcid(value) {
  const id = (value || "")
    .trim()
    .replace(/^https?:\/\/orcid.org\//i, "")
    .replaceAll("-", "")
    .toUpperCase();
  if (!/^\d{15}[\dX]$/.test(id)) return null;
  let sum = 0;
  for (const digit of id.slice(0, 15)) sum = (sum + Number(digit)) * 2;
  const check = (12 - (sum % 11)) % 11;
  return id[15] === (check === 10 ? "X" : String(check)) ? id : null;
}

export function resolve(authors, institutions, disclosures) {
  const records = new Map(),
    teams = new Map(),
    buckets = new Map();
  const add = (id, role, source, name, block, method) => {
    if (!records.has(id)) {
      records.set(id, { id, role, source: String(source), name, block, method });
      if (block) {
        if (!buckets.has(block)) buckets.set(block, new Set());
        buckets.get(block).add(id);
      }
    }
  };
  for (const { author_id, article_id, full_name, orcid: raw } of authors) {
    const id = "a:" + author_id;
    if (!teams.has(article_id)) teams.set(article_id, new Set());
    teams.get(article_id).add(id);
    if (records.has(id)) continue;
    const verified = orcid(raw);
    add(
      id,
      "author",
      author_id,
      full_name,
      verified ? "orcid:" + verified : null,
      verified ? "orcid" : "source",
    );
  }
  for (const { institution_id, role, name } of institutions) {
    let parts = role === "affiliation" ? affiliationNames(name) : split(name);
    // Unparsed addresses remain traceable by source ID, never used as organization names.
    if (!parts.length) add(key(role, institution_id), role, institution_id, null, null, "unparsed");
    for (const part of new Set(parts)) organization(role, institution_id, part);
  }
  for (const { name } of disclosures)
    for (const part of split(name)) organization("disclosure", key(part), part);
  function organization(role, source, name) {
    const stem = normalizeInstitution(name).replace(
      / (incorporated|inc|limited|ltd|llc|plc|corp|corporation|gmbh|company|companies|co)$/,
      "",
    );
    const generic =
      /^(school|department|faculty|division|college|center|centre|institute) (of|for) /.test(
        stem,
      ) && !/university|hospital/.test(stem);
    const block = !generic && (stem.length >= 4 || /\d/.test(stem)) ? "org:" + stem : null;
    add(
      key(role, source, name),
      role,
      source,
      name,
      block,
      block ? "organization_name" : "unparsed",
    );
  }
  // Only compare names that share a surname, first initial AND a co-author.
  const conflictingOrcids = new Set();
  const peers = new Map(),
    conflicts = new Set(),
    shared = new Map();
  for (const team of teams.values()) {
    const seen = new Set();
    for (const id of team) {
      const block = records.get(id).block;
      if (block && seen.has(block)) conflictingOrcids.add(block);
      seen.add(block);
    }
    if (team.size > 30) continue;
    for (const id of team) {
      const tokens = normalizeInstitution(records.get(id).name).split(" ");
      if (tokens.length < 2) continue;
      const prefix = tokens.at(-1) + " " + tokens[0][0];
      for (const other of team)
        if (other !== id) {
          const k = prefix + ":" + other;
          if (!peers.has(k)) peers.set(k, new Set());
          peers.get(k).add(id);
        }
    }
  }
  const papers = new Map();
  for (const { article_id, author_id } of authors) {
    const id = "a:" + author_id;
    if (!papers.has(id)) papers.set(id, new Set());
    papers.get(id).add(article_id);
  }
  const candidates = [];
  let skipped = 0;
  for (const ids of peers.values()) {
    if (ids.size > 50) {
      skipped++;
      continue;
    }
    const names = [...ids].sort();
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const a = names[i],
          b = names[j],
          pair = a + "|" + b;
        if (conflicts.has(pair)) continue;
        if (!shared.has(pair)) {
          const x = records.get(a),
            y = records.get(b);
          const [u, v] = [x, y].map((r) => normalizeInstitution(r.name).split(" ").slice(0, -1));
          if (
            (x.block && y.block) ||
            u.some(
              (s, k) =>
                v[k] && s !== v[k] && (s[0] !== v[k][0] || Math.min(s.length, v[k].length) > 1),
            ) ||
            [...papers.get(a)].some((p) => papers.get(b).has(p))
          ) {
            conflicts.add(pair);
            continue;
          }
        }
        shared.set(pair, (shared.get(pair) || 0) + 1);
      }
  }
  for (const [pair, count] of shared) {
    const [a, b] = pair.split("|");
    candidates.push({ a, b, count });
  }
  // Never promote a similarity bucket to an identity. Only identifiers and
  // explicit reviewer mappings may connect different source records.
  const pending = new Set(candidates.flatMap((c) => [c.a, c.b]));
  for (const r of records.values()) {
    if (conflictingOrcids.has(r.block)) r.method = "orcid_conflict";
    r.entity_id = r.method === "orcid" ? key(r.block) : key(r.id);
    r.review =
      pending.has(r.id) ||
      r.method === "orcid_conflict" ||
      r.method === "unparsed" ||
      (r.method === "organization_name" && buckets.get(r.block).size > 1);
  }
  return { records: [...records.values()], candidates, skipped };
}
