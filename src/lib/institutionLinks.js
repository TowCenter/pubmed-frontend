import { affiliationNames } from "./institutionSearch.js";

// Keep the byline and PMID from the source record for each affiliation.
export function institutionLinks(groups, affiliationRows) {
  const byPaper = new Map();
  function paper(pmid) {
    if (!byPaper.has(pmid)) byPaper.set(pmid, { funders: new Set(), affiliations: new Map(), organizations: new Set() });
    return byPaper.get(pmid);
  }
  const canonical = new Map();
  for (const [label, variants, funded] of groups) {
    const name = label || variants.reduce((a,b) => a.length <= b.length ? a : b);
    for (const variant of variants) canonical.set(variant, name);
    for (const pmid of funded) {
      const row = paper(pmid);
      row.funders.add(name);
      row.organizations.add(name);
    }
  }
  for (const [pmid, entries] of Object.entries(affiliationRows)) {
    const row = paper(pmid);
    for (const [author, address] of entries) {
      const parts = affiliationNames(address);
      const names = parts.filter(n => !/^(department|division|faculty|school|laboratory) of /i.test(n));
      const affiliations = row.affiliations.get(author) || new Set();
      for (const n of names.length ? names : parts.length ? parts : [address]) {
        const org = canonical.get(n) || n;
        affiliations.add(org);
        row.organizations.add(org);
      }
      row.affiliations.set(author, affiliations);
    }
  }
  return byPaper;
}

export function addInstitutionLinks(graph, byPaper) {
  if (!byPaper.size) return graph;
  const nodes = new Map(graph.nodes.map(n => [n.id, {...n}]));
  const links = [...graph.links], affiliations = new Map();
  function connect(source, name, rel, pmid) {
    const from = nodes.get(source);
    if (!from) return;
    const target = "o:" + name;
    if (!nodes.has(target)) nodes.set(target, {id:target, name, label:"Org", degree:0, x:from.x, y:from.y});
    const org = nodes.get(target);
    if (rel === "AFFILIATED_WITH") {
      if (!affiliations.has(source)) affiliations.set(source,new Map());
      const previous = affiliations.get(source).get(target);
      if (previous) { previous.pmids.push(pmid); return; }
    }
    const edge = {source,target,rel,pmids:[pmid]};
    if (rel === "AFFILIATED_WITH") affiliations.get(source).set(target,edge);
    links.push(edge);
    from.degree++;
    org.degree++;
  }
  for (const [pmid, row] of byPaper) {
    if (!nodes.has("p:"+pmid)) continue;
    for (const org of row.funders) connect("p:"+pmid, org, "FUNDED_BY", pmid);
    for (const [author, names] of row.affiliations)
      for (const org of names) connect("a:"+author, org, "AFFILIATED_WITH", pmid);
  }
  return {nodes:[...nodes.values()],links};
}
