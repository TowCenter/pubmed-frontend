// Summaries use the graph's resolved IDs. The paper index includes evidence
// even when the graph is displaying direct author-to-author edges.
export function networkContext(view, selection, index, mode) {
  const nodes = view.nodes;
  const chosen = [...selection].map(id => view.byId.get(id)).filter(Boolean);
  const section = (title, rows, metric) => ({title, rows, metric});
  const order = (list, metric) => [...list].sort((a,b) =>
    (b[metric] || 0) - (a[metric] || 0) || a.name.localeCompare(b.name));
  const people = list => list.filter(n => n.label === 'Author');
  const papers = list => list.filter(n => n.label === 'Paper');
  const authors = people(chosen);
  const citations = mode === 'citations' || mode === 'paperOrgs';
  if (!nodes.length) return [];
  if (!chosen.length) {
    if (citations) return [section('Most cited papers', order(papers(nodes),'incoming'),'incoming')];
    return [section('Most connected authors', order(people(nodes), 'degree'), 'degree')];
  }
  if (view.orgFocus) {
    return [
      section('Most connected co-authors', view.ranking, 'discloserCount'),
      section('Direct disclosers', nodes.filter(n => n.role === 'direct'))
    ];
  }
  const sections = [];
  if (authors.length) {
    const shared = [...(index.neighbors.get(authors[0].id) || [])]
      .filter(id => authors.every(a => index.neighbors.get(a.id)?.has(id)))
      .map(id => index.byId.get(id)).filter(Boolean);
    if (authors.length === chosen.length) {
      sections.push(section(authors.length === 1 ? 'Disclosed organizations' : 'Shared organizations',
        shared.filter(n => n.label === 'Org')));
      sections.push(section(authors.length === 1 ? 'Papers' : 'Shared papers', papers(shared)));
    }
  }
  if (chosen.length > 1) {
    const shared = [...view.shared].map(id => view.byId.get(id)).filter(Boolean);
    const org = chosen.find(n => n.label === 'Org');
    if (org && authors.length === 1 && chosen.length === 2) {
      if (index.neighbors.get(authors[0].id)?.has(org.id))
        sections.unshift(section('Direct disclosure', [org]));
      sections.push(section('Co-authors who disclosed to '+org.name, people(shared).filter(n=>n.id!==authors[0].id)));
    } else sections.push(section('Shared connections', shared));
    return sections;
  }
  const root = chosen[0];
  const near = [...(view.neighbors.get(root.id)||[])].map(id=>view.byId.get(id)).filter(Boolean);
  if (root.label === 'Author') {
    const peers = new Set(people(near));
    for (const p of papers(near)) for (const id of view.neighbors.get(p.id)||[]) {
      const node = view.byId.get(id);
      if (id !== root.id && node?.label === 'Author') peers.add(node);
    }
    sections.splice(1,0,section('Co-authors',order(peers,'papers'),'papers'));
  } else if (root.label === 'Paper' && citations) {
    sections.push(section('Cited by',papers(near).filter(n=>n.cites?.has(root.id))),
      section('References',papers(near).filter(n=>root.cites?.has(n.id))),
      section('Disclosed organizations',near.filter(n=>n.label==='Org')));
  } else sections.push(section(root.label==='Org' && !citations?'Direct disclosers':'Connected nodes',near));
  return sections;
}
