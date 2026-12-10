export function normalizeInstitution(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

const institution = /\b(?:univers\p{L}+|hospital\p{L}*|institut\p{L}*|college|academy|polytechnic|foundation|gmbh|llc|corporation|centre|center|school|clinic|laborator\p{L}+|facult\p{L}+|medical system|health system|agency|ministry|association|society|council|pharma\p{L}*|labs?|health service|inc|ltd|company|international|technologies|biotech)\b/iu;

export function affiliationNames(value) {
  return value
    .replace(/,\s+(?=(?:inc|ltd|llc)\b)/gi,' ')
    .split(/[;,]/).map(name=>name.trim().replace(/^\d+\s*/, '').replace(/[.\s]+$/, ''))
    .filter(name=>name.length>=4 && name.length<=160 && !/@|https?:|electronic address|correspondence|\d{4,}/i.test(name) && institution.test(name));
}

export function buildInstitutionOptions(rows, groups=null) {
  if (groups?.length && rows.length) return resolvedOptions(rows,groups);
  const result = {};
  for (const field of ['funding','affiliations']) {
    const byName = new Map();
    for (const row of rows) {
      if (!row[field]) continue;
      const names = field==='funding' ? row[field].split(';').map(n=>n.trim()) : affiliationNames(row[field]);
      for (const name of names) {
        if (!name || name.includes('@')) continue;
        const key = normalizeInstitution(name);
        if (!key) continue;
        if (!byName.has(key)) byName.set(key,{name,ids:new Set()});
        byName.get(key).ids.add(String(row.pmid));
      }
    }
    const generic = name => field === 'affiliations' &&
      /^(?:department|school|faculty|college|division|section|laboratory) of /i.test(name) &&
      !/university|hospital|institute/i.test(name);
    const sorted = [...byName.values()].sort((a,b)=>Number(generic(a.name))-Number(generic(b.name)) ||
      b.ids.size-a.ids.size || a.name.localeCompare(b.name));
    result[field] = {
      items:sorted.map(x=>x.name),
      counts:new Map(sorted.map(x=>[x.name,x.ids.size])),
      papers:new Map(sorted.map(x=>[x.name,x.ids]))
    };
  }
  return result;
}

export function institutionMatcher(query, options) {
  const tests = [];
  for (const field of ['funding','affiliations']) {
    const names = query[field] || [];
    if (!names.length) continue;
    const matches = names.map(name=>{
      const ids = options[field].papers.get(name);
      if (ids) return row=>ids.has(String(row.pmid));
      const term = normalizeInstitution(name);
      return row=>Boolean(term) && normalizeInstitution(row[field]).includes(term);
    });
    tests.push(row=>matches.some(test=>test(row)));
  }
  return tests.length ? row=>tests.every(test=>test(row)) : null;
}

// Each group carries independent PMID lists for funding and affiliation.
function resolvedOptions(rows, groups) {
  const visible=new Set(rows.map(row=>String(row.pmid)));
  const result={};
  for(const field of ['funding','affiliations']){
    const papers=new Map(), aliases=new Map(), counts=new Map();
    for(const [canonical,names,funding,affiliations] of groups){
      const ids=new Set((field==='funding'?funding:affiliations).filter(id=>visible.has(id)));
      if(!ids.size) continue;
      const base=canonical || names.reduce((a,b)=>a.length<=b.length?a:b);
      let label=base;
      for(let i=2;papers.has(label);i++) label=base+' ('+i+')';
      papers.set(label,ids);
      if(names.length>1 || names[0]!==label) aliases.set(label,names);
      counts.set(label,!canonical && names.length>1?'Suggested · '+ids.size:ids.size);
    }
    const items=[...papers.keys()].sort((a,b)=>papers.get(b).size-papers.get(a).size || a.localeCompare(b));
    result[field]={items,papers,aliases,counts};
  }
  return result;
}
