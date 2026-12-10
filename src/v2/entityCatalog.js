// Limit global suggestions and legacy saved merges to source names in this collection.
export function datasetGroups(groups, papers, affiliations, options) {
  const present = new Set();
  for (const paper of papers) {
    for (const name of paper.authors) present.add('a:' + name);
    for (const name of paper.orgs) present.add('o:' + name);
  }
  for (const entries of Object.values(affiliations)) {
    for (const [, name] of entries) present.add('o:' + name);
  }
  for (const field of Object.values(options)) {
    for (const name of field.items) present.add('o:' + name);
    for (const variants of field.aliases?.values() || []) {
      for (const name of variants) present.add('o:' + name);
    }
  }
  const scoped = [];
  for (const group of groups) {
    const members = group.members.filter(id => present.has(id));
    if (members.length) scoped.push({...group, members, memberNames:members.map(id => id.slice(2))});
  }
  return scoped;
}

export function authorCatalog(rows, groups) {
  const canonical = new Map(), aliases = new Map(), papers = new Map();
  for (const group of groups) {
    if (group.label !== 'Author') continue;
    aliases.set(group.name, group.memberNames);
    for (const raw of group.memberNames) canonical.set(raw, group.name);
  }
  for (const paper of rows) {
    for (const raw of paper.authors) {
      const name = canonical.get(raw) || raw;
      if (!papers.has(name)) papers.set(name, new Set());
      papers.get(name).add(paper.pmid);
    }
  }
  return {canonical, aliases, papers, items:[...papers.keys()].sort((a,b) => a.localeCompare(b))};
}

// Preserve the bound array when nothing changed, including on tab switches.
export function remapSelection(selected, canonical) {
  if (!selected.some(name => canonical.has(name) && canonical.get(name) !== name)) return selected;
  return [...new Set(selected.map(name => canonical.get(name) || name))];
}
