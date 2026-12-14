import {groupVariants,sharedOrganizations} from './organizationVariants.js';
import {companyGroups} from './companyAliases.js';
// Only an unambiguous registry ID can connect a raw name to a registry record.
export function resolveOrganizations(rows,groups,excluded,coiNames=[],affiliations,funding){
  if(!affiliations || !funding)return registryGroups(rows,groups,excluded,coiNames);
  const {claimed,overrides,groups:rest}=companyGroups(groups,excluded,coiNames,affiliations,funding);
  // Extend unique registry matches to case, punctuation and spacing variants.
  // Keep company subsidiaries separate and leave ambiguous names unresolved.
  const key=s=>s.toLowerCase().replace(/[.,]/g,'').replace(/\s+/g,' ').trim();
  const exact=new Map(), known=new Set();
  const registry=rows.filter(([raw])=>!claimed.has(raw));
  for(const row of registry){
    const [raw,name,id]=row;
    if(!raw || !name || !id)continue;
    known.add(raw);
    for(const text of [raw,name]){
      const k=key(text);
      if(!exact.has(k))exact.set(k,row);
      else if(exact.get(k)?.[2]!==id)exact.set(k,null);
    }
  }
  function extend(raw){
    if(!raw || known.has(raw) || claimed.has(raw))return;
    known.add(raw);
    const found=exact.get(key(raw));
    if(found)registry.push([raw,...found.slice(1)]);
  }
  for(const raw of coiNames)extend(raw);
  for(const name of funding.papers.keys()){
    extend(name);
    for(const raw of funding.aliases?.get(name)||[])extend(raw);
  }
  for(const entries of Object.values(affiliations))for(const [,name] of entries)extend(name);
  const result=registryGroups(registry,rest,excluded,[...coiNames].filter(n=>!claimed.has(n)));
  result.companies=new Set();
  for(const group of overrides){
    result.groups.push(group);
    result.companies.add(group.name);
    result.aliases.set(group.name,group.memberNames);
    for(const raw of group.memberNames)result.canonical.set(raw,group.name);
  }
  groupVariants(result,excluded,coiNames,affiliations,funding);
  result.shared=sharedOrganizations(result.groups);
  for(const raw of result.shared.keys())result.canonical.delete(raw);
  return result;
}
function registryGroups(rows,groups,excluded,coiNames){
  const rawNames=new Set(rows.map(row=>row[0])), ids=new Map(), labels=new Map(), buckets=new Map(), owners=new Map();
  for(const name of coiNames)rawNames.add(name);
  for(const [raw,name,id] of rows){
    if(!raw||!id||!name)continue;
    labels.set(id,name);
    for(const key of [raw,name]){
      if(!ids.has(key))ids.set(key,id);
      else if(ids.get(key)!==id)ids.set(key,null);
    }
  }
  for(const g of groups)if(g.label==='Org'){
    for(const name of g.memberNames||[])owners.set(name,g);
  }
  for(const [name,id] of ids){
    if(!id || !rawNames.has(name))continue;
    if(!buckets.has(id))buckets.set(id,new Set());
    buckets.get(id).add(name);
  }
  const additions=[], replaced=new Set(),used=new Set(groups.filter(g=>g.label==='Org').map(g=>g.name));
  for(const [ror,names] of buckets){
    const id='merge:er-ror-'+ror.split('/').pop();
    if(excluded.has(id))continue;
    const existing=new Set([...names].map(n=>owners.get(n)).filter(Boolean));
    const base=existing.size===1?[...existing][0]:null;
    if(existing.size && (!base || !base.id.startsWith('merge:er-') ||
      base.memberNames.some(n=>ids.get(n) && ids.get(n)!==ror)))continue;
    if(base){
      replaced.add(base.id);
      for(const n of base.memberNames)names.add(n);
    }
    let name=base?.name||labels.get(ror);
    if(!base && (used.has(name)||ids.get(name)===null))name+=' ('+ror.split('/').pop()+')';
    used.add(name);
    const memberNames=[...names];
    additions.push({id,label:'Org',name,memberNames,members:memberNames.map(n=>'o:'+n),
      reason:'Matched to '+labels.get(ror)+' · '+ror,ror,priorIds:base?[base.id]:[],provisional:base?.provisional});
  }
  const resolved=[...groups.filter(g=>!replaced.has(g.id)).map(g=>({...g})),...additions];
  const aliases=new Map(),canonical=new Map();
  for(const g of resolved)if(g.label==='Org'){
    const names=g.memberNames||g.members.map(m=>m.slice(2));
    const registryName=g.ror && labels.get(g.ror);
    aliases.set(g.name,registryName && ids.get(registryName)===g.ror && !names.includes(registryName)
      ? [...names,registryName] : names);
    for(const n of names)canonical.set(n,g.name);
    if(g.ror && ids.get(labels.get(g.ror))===g.ror)canonical.set(labels.get(g.ror),g.name);
  }
  return {groups:resolved,aliases,canonical};
}

export function organizationOptions(options,canonical,shared=new Map()){
  const result={};
  for(const [field,source] of Object.entries(options)){
    const papers=new Map(),aliases=new Map();
    for(const [name,ids] of source.papers){
      const names=[name,...(source.aliases?.get(name)||[])];
      const matches=new Set(names.map(n=>canonical.get(n)).filter(Boolean));
      const targets=new Set(names.flatMap(n=>shared.get(n)||[]));
      if(!targets.size)targets.add(matches.size===1?[...matches][0]:name);
      for(const label of targets){
      if(!papers.has(label))papers.set(label,new Set());
      for(const id of ids)papers.get(label).add(id);
      if(!aliases.has(label))aliases.set(label,new Set());
      for(const n of names)aliases.get(label).add(n);
      }
    }
    for(const [name,set] of aliases){
      if(set.size===1 && set.has(name))aliases.delete(name);
      else aliases.set(name,[...set]);
    }
    const items=[...papers.keys()].sort((a,b)=>papers.get(b).size-papers.get(a).size||a.localeCompare(b));
    result[field]={papers,aliases,items,counts:new Map(items.map(n=>[n,papers.get(n).size]))};
  }
  return result;
}

// Build the picker and its PMID index from the same three relationships as the graph.
export function organizationCatalog(rows, affiliations, funding, resolved) {
  const papers = new Map(), aliases = new Map(), spellings = new Map();
  function add(name, id) {
    if (!papers.has(name)) papers.set(name, new Set());
    papers.get(name).add(id);
  }
  function institution(raw) {
    const canonical = resolved.canonical.get(raw);
    if (canonical || resolved.aliases.has(raw)) return canonical || raw;
    const key = raw.toLowerCase();
    if (!spellings.has(key)) spellings.set(key, raw);
    return spellings.get(key);
  }
  function addAlias(name, raw) {
    if (name === raw) return;
    if (!aliases.has(name)) aliases.set(name, new Set(resolved.aliases.get(name) || [name]));
    aliases.get(name).add(raw);
  }
  for (const paper of rows) {
    for (const raw of paper.orgs) {
      if (resolved.shared?.has(raw)) {
        for (const name of resolved.shared.get(raw)) add(name,paper.pmid);
        continue;
      }
      const name = resolved.canonical.get(raw) || raw;
      spellings.set(raw.toLowerCase(), name);
      add(name, paper.pmid);
    }
  }
  for (const paper of rows) {
    for (const [, raw] of affiliations[paper.pmid] || []) {
      if (resolved.shared?.has(raw)) {
        for (const name of resolved.shared.get(raw)) add(name,paper.pmid);
        continue;
      }
      const name = institution(raw);
      add(name, paper.pmid);
      addAlias(name, raw);
    }
  }
  for (const [raw, ids] of funding.papers) {
    const name = institution(raw);
    for (const id of ids) add(name, id);
    addAlias(name, raw);
    for (const variant of funding.aliases?.get(raw) || []) addAlias(name, variant);
  }
  const searchAliases = new Map(resolved.aliases);
  for (const [name, variants] of aliases) searchAliases.set(name, [...variants]);
  return {items: [...papers.keys()].sort((a,b) => a.localeCompare(b)), papers, aliases: searchAliases};
}
