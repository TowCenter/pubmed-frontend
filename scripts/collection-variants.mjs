import { key } from "./entity-matching.mjs";
import { normalizeInstitution } from "../src/lib/institutionSearch.js";

function authorParts(name) {
  const words = name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/['’.]/gu, "").trim().split(/\s+/);
  if (words.length < 2 || words.some(w => !/^[\p{L}-]+$/u.test(w))) return null;
  return { surname: words.pop(), given: words };
}

function compatible(a, b) {
  if (!a || !b || a.surname !== b.surname) return false;
  return a.given.slice(0, b.given.length).every((word, i) => {
    const other = b.given[i];
    return word === other || (word[0] === other[0] && Math.min(word.length, other.length) === 1);
  });
}

function orgKey(name) {
  const stem = normalizeInstitution(name).replace(/^the /, "")
    .replace(/(?: (?:company|co|inc|incorporated|ltd|limited|llc|gmbh|corp|corporation))+$/, "");
  return stem.length >= 4 && !/^(?:department|division|school|companies|industry|university)$/.test(stem)
    ? stem.replaceAll(" ", "") : null;
}

// Extend existing editable groups only when every member is compatible.
// An initial that could refer to two full names cannot bridge those names.
export function extendCollectionGroups(collection, rows, papers, groups) {
  const existing = new Map(groups.flatMap(g => g.members.map(id => [id, g])));
  const buckets = new Map();
  for (const r of rows) {
    const author = r.role === "author";
    const parts = author ? authorParts(r.raw_name) : null;
    const signature = author ? parts && parts.surname + "|" + parts.given[0][0] : orgKey(r.raw_name);
    if (!signature) continue;
    const label = author ? "Author" : "Org";
    const block = label + "|" + signature;
    if (!buckets.has(block)) buckets.set(block, new Map());
    const bucket = buckets.get(block);
    const group = existing.get((author ? "a:" : "o:") + r.raw_name);
    const id = group?.id ?? r.raw_name;
    if (!bucket.has(id)) bucket.set(id, {group, label, records: []});
    bucket.get(id).records.push({r, parts});
  }
  const replaced = new Set(), additions = [];
  for (const bucket of buckets.values()) {
    const seeds = [...bucket.values()];
    if (seeds.length < 2) continue;
    const matches = (a, b) => a.records.every(x => b.records.every(y =>
      a.label === "Org" || compatible(x.parts, y.parts)));
    const seen = new Set();
    for (const seed of seeds) {
      if (seen.has(seed)) continue;
      const component = [seed];
      seen.add(seed);
      for (const item of component) for (const other of seeds) {
        if (!seen.has(other) && matches(item, other)) {
          seen.add(other);
          component.push(other);
        }
      }
      if (component.length < 2 || component.some(a => component.some(b => a !== b && !matches(a,b)))) continue;
      const records = component.flatMap(s => s.records.map(x => x.r));
      const names = [...new Set(records.map(r => r.raw_name))].sort();
      if (component.some(s => s.group && (!s.group.provisional ||
          s.group.memberNames.some(n => !names.includes(n))))) continue;
      if (records.some(r => ["reviewed", "orcid_conflict"].includes(r.method))) continue;
      if (seed.label === "Author") {
        if (!records.some(r => authorParts(r.raw_name).given[0].length > 1)) continue;
        if (new Set(records.filter(r => r.method === "orcid").map(r => r.entity_id)).size > 1) continue;
        const byline = new Map(), identities = new Map();
        let conflict = false;
        for (const r of records) {
          if (identities.has(r.raw_name) && identities.get(r.raw_name) !== r.entity_id) conflict = true;
          identities.set(r.raw_name, r.entity_id);
          for (const id of papers.get(r.source_id) || []) {
            if (byline.has(id) && byline.get(id) !== r.raw_name) conflict = true;
            byline.set(id, r.raw_name);
          }
        }
        if (conflict) continue;
      }
      const prior = component.map(s => s.group).filter(Boolean);
      prior.forEach(g => replaced.add(g.id));
      const sorted = [...names].sort((a,b) => seed.label === "Author" ? b.length-a.length : a.length-b.length);
      additions.push({
        id: "merge:er-coi-" + key(collection,seed.label,names).slice(0,20),
        label: seed.label, name: seed.label === "Org" && prior.length ? prior[0].name : sorted[0],
        members: names.map(n => (seed.label === "Author" ? "a:" : "o:") + n), memberNames: names,
        provisional: true, priorIds: prior.map(g => g.id),
        reason: seed.label === "Author" ? "Compatible names and initials with one unambiguous match in this collection."
          : "Organization names match after normalizing punctuation, spacing and corporate suffixes."
      });
    }
  }
  return [...groups.filter(g => !replaced.has(g.id)), ...additions];
}
