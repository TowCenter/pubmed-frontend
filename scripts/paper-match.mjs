import { normalizeInstitution as norm } from "../src/lib/institutionSearch.js";
import { key } from "./entity-matching.mjs";
export function paperMatch(raw, role, work, orgs, base) {
  if (!work || role === "disclosure") return [];
  const name = norm(raw);
  if (role === "affiliation") {
    const hash = key(name);
    return [
      ...new Set(
        work.affiliations.filter(([k, id]) => k === hash && orgs.has(id)).map((x) => x[1]),
      ),
    ];
  }
  const ids = new Set(
    work.funders
      .filter(
        ([n, id]) =>
          orgs.has(id) &&
          (n === name || orgs.get(id).aliases.includes(name) || base.some((m) => m.id === id)),
      )
      .map((x) => x[1]),
  );
  return ids.size === 1 ? [...ids] : [];
}
