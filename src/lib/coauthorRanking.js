// Resolve variants before excluding self. A PMID contributes at most once per person.
export function coauthorRanking(rows, canonical, samePaper = true) {
  const papers = new Map(), disclosed = new Set(), counts = new Map();
  for (const row of rows) {
    if (!row.pmid) continue;
    let authors = row.authors_detail;
    if (typeof authors === "string") {
      try { authors = JSON.parse(authors); } catch { continue; }
    }
    if (!Array.isArray(authors)) continue;
    const id = String(row.pmid);
    if (!papers.has(id)) papers.set(id, {team:new Set(), direct:new Set()});
    const {team, direct} = papers.get(id);
    for (const author of authors) {
      const raw = author.name?.trim();
      if (!raw) continue;
      const name = canonical.get(raw) || raw;
      team.add(name);
      if (author.coi?.some(value => value?.replace(/;/g, "").trim())) {
        direct.add(name);
        disclosed.add(name);
      }
    }
  }
  for (const {team, direct} of papers.values()) {
    const eligible = samePaper ? direct : disclosed;
    let n = 0;
    for (const name of team) if (eligible.has(name)) n++;
    for (const name of team) {
      if (n > Number(eligible.has(name))) counts.set(name, (counts.get(name) || 0) + 1);
    }
  }
  return Array.from(counts, ([name,count]) => ({name,count,disclosed:disclosed.has(name)}))
    .sort((a,b) => b.count - a.count || a.name.localeCompare(b.name));
}
