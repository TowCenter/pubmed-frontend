import Papa from 'papaparse';

export const intentColors = {
  Supporting: '#008461', Contradicting: '#cf3c32', Mentioning: '#396cce',
  Mixed: '#8947ae', Unclassified: '#8592a1'
};

export const pairKey = (source, target) => source + '>' + target;

export function parseIntents(csv) {
  const {data, meta, errors} = Papa.parse(csv.replace(/\r\n?/g, "\n"), {
    header:true, skipEmptyLines:'greedy', transformHeader:s=>s.trim().toLowerCase()
  });
  const fields = ['citing_pmid','cited_pmid','classification'];
  if (!fields.every(k=>meta.fields?.includes(k)) || errors.some(e=>e.type!=='Delimiter'))
    throw new Error('Use the three columns in the download template.');
  const pairs = new Map();
  for (const [i,row] of data.entries()) {
    const [from,to,raw] = fields.map(k=>row[k]?.trim());
    if (!/^\d+$/.test(from) || !/^\d+$/.test(to) || from===to)
      throw new Error('Invalid PMID pair on row '+(i+2));
    const value = raw.toLowerCase().replace(/^contrasting$/, 'contradicting');
    if (!value || value==='unclassified' || value==='unknown') continue;
    const type = Object.keys(intentColors).find(k=>k.toLowerCase()===value);
    if (!type) throw new Error('Unknown classification on row '+(i+2));
    const key = pairKey('p:'+from,'p:'+to);
    pairs.set(key, pairs.has(key) && pairs.get(key)!==type ? 'Mixed' : type);
  }
  if (!pairs.size) throw new Error('The file has no classified pairs.');
  return pairs;
}

export function pairTemplate(edges) {
  return ['citing_pmid,cited_pmid,classification', ...edges.map(e =>
    e.source.slice(2)+','+e.target.slice(2)+',')].join('\r\n');
}
