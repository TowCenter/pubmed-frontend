// Keep the PMID, author and organization together. A graph edge on its own
// cannot establish which paper carried a disclosure.
export function indexDisclosures(records,authors,orgs,teams={},shared=new Map()){
  const byAuthor=new Map(),byOrg=new Map();
  for(const row of records){
    const pmid=String(row.pmid);
    const author=authors.get(row.author)||row.author;
    const names=new Set(row.organizations.split(';').map(n=>n.trim()).filter(Boolean));
    for(const raw of names)for(const org of shared.get(raw)||[orgs.get(raw)||raw]){
      const stored=row.coi_reasons?.[raw];
      const reasons=Array.isArray(stored)?stored.filter(value=>typeof value==='string' && value.trim()):[];
      const entry={author,org,pmid,raw,proof:row.proof,reasons};
      if(!byAuthor.has(author))byAuthor.set(author,[]);
      byAuthor.get(author).push(entry);
      if(!byOrg.has(org))byOrg.set(org,[]);
      byOrg.get(org).push(entry);
    }
  }
  // Use the same paper-level links as the canvas even before proof text loads.
  for(const [pmid,team] of Object.entries(teams)){
    for(const [name,names] of team){
      if(!names.length)continue;
      const author=authors.get(name)||name;
      for(const raw of names)for(const org of shared.get(raw)||[orgs.get(raw)||raw]){
        if(byAuthor.get(author)?.some(r=>r.pmid===pmid && r.org===org))continue;
        const entry={pmid,author,org,raw};
        if(!byAuthor.has(author))byAuthor.set(author,[]);
        if(!byOrg.has(org))byOrg.set(org,[]);
        byAuthor.get(author).push(entry);
        byOrg.get(org).push(entry);
      }
    }
  }
  const writers=new Map(),byPaper=new Map();
  for(const rows of byOrg.values())for(const entry of rows){
    const {pmid}=entry;
    if(!byPaper.has(pmid))byPaper.set(pmid,[]);
    byPaper.get(pmid).push(entry);
    if(!writers.has(pmid))writers.set(pmid,new Set((teams[pmid]||[]).map(([name])=>authors.get(name)||name)));
  }
  return {byAuthor,byOrg,byPaper,writers};
}

export function matchingDisclosures(index,author,selected,allowed,people=[],pmids=[]){
  if(!index || (!author && !selected.length))return [];
  if(!selected.length)return (index.byAuthor.get(author)||[]).filter(r=>allowed.has(r.pmid) && (!pmids.length || pmids.includes(r.pmid)));
  // A co-author's disclosure belongs to the paper that carried it.
  return selected.flatMap(n=>index.byOrg.get(n)||[]).filter(r=>{
    if(!allowed.has(r.pmid) || (pmids.length && !pmids.includes(r.pmid)))return false;
    const wrote=name=>r.author===name || index.writers.get(r.pmid)?.has(name);
    return (!author || wrote(author)) && people.every(wrote);
  }).sort((a,b)=>Number(b.author===author)-Number(a.author===author));
}

export function authorDetails(node,rows,selected,lookup){
  const items=new Map();
  for(const row of rows){
    const key='coi:'+row.org;
    if(!items.has(key))items.set(key,{name:row.org,pmids:new Set()});
    const item=items.get(key);
    item.pmids.add(row.pmid);
  }
  for(const [ids,affiliation] of [[node.disclosed,false],[node.affiliated,true]]){
    for(const id of ids||[]){
      const name=lookup.get(id)?.name;
      if(!name || (selected.length && !selected.includes(name)))continue;
      const key=(affiliation?'aff:':'coi:')+name;
      if(!items.has(key))items.set(key,{name,affiliation,pmids:new Set()});
    }
  }
  return [...items.values()].sort((a,b)=>Number(!!a.affiliation)-Number(!!b.affiliation)||b.pmids.size-a.pmids.size);
}

export function affiliationDetails(source,authors,orgs,allowed,shared=new Map()){
  const byAuthor=new Map();
  for(const [pmid,rows] of Object.entries(source)){
    if(!allowed.has(pmid))continue;
    for(const [rawAuthor,rawOrg] of rows)for(const org of shared.get(rawOrg)||[orgs.get(rawOrg)||rawOrg]){
      const author=authors.get(rawAuthor)||rawAuthor;

      if(!byAuthor.has(author))byAuthor.set(author,new Map());
      const entries=byAuthor.get(author);
      const previous=entries.get(org);
      if(!previous || Number(pmid)>Number(previous.pmid)){
        entries.set(org,{pmid,text:rawOrg.replace(/\S+@\S+/g,'').trim()});
      }
    }
  }
  return byAuthor;
}
