export const metrics = {
  total: 'Total statements',
  supporting: 'Supporting',
  contradicting: 'Contradicting',
  mentioning: 'Mentioning',
  unclassified: 'Unclassified',
  citing_publications: 'Citing publications'
};

export function rankedPapers(nodes, tallies, metric) {
  return nodes.filter(n => Number.isFinite(tallies[n.name]?.[metric]))
    .sort((a,b) => tallies[b.name][metric] - tallies[a.name][metric] || b.incoming - a.incoming);
}

// A disclosure belongs to the specific author-paper record, not the author’s career.
export function hasDisclosure(article) {
  let authors = article.authors_detail;
  if (typeof authors === 'string') {
    try { authors = JSON.parse(authors); } catch { return false; }
  }
  return Array.isArray(authors) && authors.some(author =>
    author?.name?.trim() && Array.isArray(author.coi) &&
    author.coi.some(org => typeof org === 'string' && org.replace(/;/g, '').trim()));
}

// Resolve each extracted organization after splitting compound disclosure fields.
export function disclosureIndex(rows, canonical) {
  const byOrg = new Map();
  for (const row of rows) {
    let authors = row.authors_detail;
    if (typeof authors === 'string') {
      try { authors = JSON.parse(authors); } catch { continue; }
    }
    if (!Array.isArray(authors)) continue;
    for (const author of authors) {
      if (!author?.name?.trim() || !Array.isArray(author.coi)) continue;
      for (const raw of author.coi) {
        if (typeof raw !== 'string') continue;
        for (const part of raw.split(';')) {
          const name = part.trim();
          if (!name) continue;
          const org = canonical.get(name) || name;
          if (!byOrg.has(org)) byOrg.set(org, new Set());
          byOrg.get(org).add(row.pmid);
        }
      }
    }
  }
  return byOrg;
}
