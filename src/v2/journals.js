import citedness from './journal-citedness.json' with {type:'json'};

const journalKey=name=>name.trim().replace(/\s+/g,' ').toLowerCase();
const scores=new Map(citedness.map(score=>[journalKey(score.journal),score]));
export const journalCitedness=name=>scores.get(journalKey(name));

// Build once per dataset, keeping the original title for display.
export function journalIndex(papers) {
  const titles = new Map(), ids = new Map();
  for (const {journal, pmid} of papers) {
    const title = journal?.trim().replace(/\s+/g, ' ');
    if (!title) continue;
    const key = title.toLowerCase();
    if (!titles.has(key)) {
      titles.set(key, title);
      ids.set(title, []);
    }
    ids.get(titles.get(key)).push(pmid);
  }
  const items = [...ids.keys()].sort((a,b) => ids.get(b).length - ids.get(a).length || a.localeCompare(b));
  const counts = new Map(items.map(title => [title, ids.get(title).length.toLocaleString()]));
  return {items, ids, counts};
}

export function journalSelection(index, selected) {
  if (!selected.length) return null;
  const result = new Set();
  for (const name of selected) for (const id of index.ids.get(name) || []) result.add(id);
  return result;
}

export function restrictPapers(ids, matches) {
  if (!ids || !matches) return ids ?? matches;
  return new Set([...ids].filter(id => matches.has(id)));
}

// One bit per relationship per PMID. Multiple authors or companies never
// increase the number of distinct papers in a journal.
export function industryJournals(data, scope, fundingCode) {
  const {source, target, classes, journals} = data;
  const flags = new Map();
  for(const p of scope.papers)if(journals.has(p))flags.set(p,0);
  function add(paper, org, bit) {
    if (classes.get(org)?.includes('company') && journals.has(paper))
      flags.set(paper, (flags.get(paper) || 0) | bit);
  }
  for (const e of scope.links) {
    if (data.rel[e] === fundingCode) add(target[e], source[e], 1);
  }
  for (let j=0; j<scope.disclosurePairs.length; j+=2) {
    add(scope.disclosurePairs[j+1], target[scope.disclosurePairs[j]], 2);
  }
  const groups = new Map();
  for (const [i, bits] of flags) {
    const journal = journals.get(i);
    if (!groups.has(journal)) groups.set(journal, {journal, funded:0, disclosed:0, papers:[]});
    const group = groups.get(journal);
    if (bits & 1) group.funded++;
    if (bits & 2) group.disclosed++;
    group.papers.push({i, bits});
  }
  return groups;
}

export function rankJournals(groups, {metric, term, page, size, journal}, citationCounts) {
  const byCitedness = metric==='meanCitedness';
  const bit = byCitedness || metric==='papers' || metric==='mostCited' ? 0 : metric==='funded' ? 1 : metric==='disclosed' ? 2 : 3;
  const q = term.trim().toLowerCase();
  const rows = journal
    ? (groups.get(journal)?.papers || []).filter(p => !bit || (p.bits & bit))
    : [...groups.values()].filter(g => g.journal.toLowerCase().includes(q))
      .map(({journal, funded, disclosed, papers}) => ({
        journal, funded, disclosed, count: byCitedness ? journalCitedness(journal)?.value : metric==='mostCited' ? papers.reduce((sum,p)=>sum+citationCounts[p.i],0) : bit===1 ? funded : bit===2 ? disclosed : bit===3 ? papers.filter(p=>p.bits).length : papers.length
      })).filter(r => byCitedness ? r.count!=null : metric==='mostCited' || r.count)
      .sort((a,b) => b.count-a.count || a.journal.localeCompare(b.journal));
  if(journal && metric==='mostCited')rows.sort((a,b)=>citationCounts[b.i]-citationCounts[a.i]);
  const total = rows.length, offset = Math.min(page, Math.max(0,Math.ceil(total/size)-1))*size;
  return {total, offset, rows:rows.slice(offset,offset+size)};
}
