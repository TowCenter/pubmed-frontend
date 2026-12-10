import { parseAuthorsDetail } from "./columnValues.js";

export function evidenceForNode(records, node, authors, orgs, allowed, orgFilter) {
  const rows = [];
  for (const record of records) {
    const pmid = String(record.pmid);
    if (allowed && !allowed.has(pmid)) continue;
    const author = authors.get(record.author) || record.author;
    if (node.label === 'Paper' && pmid !== String(node.name)) continue;
    if (node.label === 'Author' && author !== node.name) continue;
    const names = [...new Set(record.organizations.split(';').map(s=>s.trim()).filter(Boolean)
      .map(name => orgs.get(name) || name))];
    if (node.label === 'Org' && !names.includes(node.name)) continue;
    if (orgFilter && !names.includes(orgFilter)) continue;
    rows.push({...record,pmid,authorName:author,names});
  }
  return rows;
}

export function paperStatements(articles, node, allowed, selectedAuthors, selectedOrgs, selectedPmids, authors, orgs) {
  const rows = [];
  for (const article of articles) {
    const pmid = String(article.pmid);
    if (!article.coi?.trim() || (allowed && !allowed.has(pmid)) ||
        (node.label === "Paper" && pmid !== node.name) ||
        (selectedPmids.length && !selectedPmids.includes(pmid))) continue;

    const organizations = new Set(), matchedAuthors = new Set();
    for (const entry of parseAuthorsDetail(article.authors_detail, article.authors)) {
      const author = authors.get(entry.name) || entry.name;
      if ((node.label === "Author" && node.name !== author) ||
          (selectedAuthors.length && !selectedAuthors.includes(author))) continue;
      for (const raw of entry.coi) {
        const org = orgs.get(raw) || raw;
        if ((node.label === "Org" && node.name !== org) ||
            (selectedOrgs.length && !selectedOrgs.includes(org))) continue;
        matchedAuthors.add(author);
        organizations.add(raw);
      }
    }
    if (!matchedAuthors.size && (node.label !== "Paper" || selectedAuthors.length || selectedOrgs.length)) continue;
    rows.push({pmid, proof:article.coi, authors:[...matchedAuthors], organizations:[...organizations].join("; "),
      names:[...new Set([...organizations].map(raw => orgs.get(raw) || raw))]});
  }
  return rows;
}

// Preserve the author–organization pairing stored in the JSONB column.
export function storedReasons(records, node, selectedAuthors, selectedOrgs, authors, orgs) {
  const papers = new Map();
  for (const row of records) {
    if (!row.coi_reasons) continue;
    const author = authors.get(row.author) || row.author;
    const pmid = String(row.pmid);
    if ((node.label === "Paper" && node.name !== pmid) ||
        (node.label === "Author" && node.name !== author) ||
        (selectedAuthors.length && !selectedAuthors.includes(author))) continue;
    for (const [raw, values] of Object.entries(row.coi_reasons)) {
      const org = orgs.get(raw) || raw;
      if ((node.label === "Org" && node.name !== org) || (selectedOrgs.length && !selectedOrgs.includes(org))) continue;
      if (!Array.isArray(values)) continue;
      const reasons = values.filter(v => typeof v === "string" && v.trim());
      if (!reasons.length) continue;
      if (!papers.has(pmid)) papers.set(pmid, new Map());
      const entries = papers.get(pmid);
      const key = JSON.stringify([author,org]);
      if (!entries.has(key)) entries.set(key,{author,org,reasons:[]});
      const entry = entries.get(key);
      entry.reasons = [...new Set([...entry.reasons,...reasons])];
    }
  }
  return new Map([...papers].map(([id,entries]) => [id,[...entries.values()]]));
}
