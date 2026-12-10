export const edges = {
  DISCLOSED_COI:['Author','Org','Conflict of interest'],
  AFFILIATED_WITH:['Author','Org','Affiliation'],
  AUTHORED:['Author','Paper','Wrote'],
  funding:['Org','Paper','Funded'],
  CITES:['Paper','Paper','Cites']
};
export const presets={
  disclosures:['DISCLOSED_COI','AFFILIATED_WITH'], funding:['funding'],
  coauthors:['AUTHORED'],citations:['CITES'],all:Object.keys(edges)
};
export const typeName=t=>t==='company'?'Industry':t[0].toUpperCase()+t.slice(1);
export function typeIndex(rows,options,companies=[]){
  const index=new Map();
  function add(name,values){
    const key=name.trim().toLowerCase();
    if(!index.has(key))index.set(key,new Set());
    for(const t of values)index.get(key).add(t);
  }
  for(const name of companies)add(name,['company']);
  for(const [raw,name,,types] of rows){
    if(raw)add(raw,types);
    if(name)add(name,types);
  }
  for(const field of Object.values(options))for(const [name,variants] of field.aliases||[]){
    for(const v of variants)add(name,index.get(v.trim().toLowerCase())||[]);
  }
  return index;
}
export function prepare(graph,index){
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  const types=new Map();
  for(const n of graph.nodes)if(n.label==='Org'){
    const values=new Set();
    for(const name of [n.name,...(n.memberNames||[])])for(const t of index.get(name.trim().toLowerCase())||[])values.add(t);
    types.set(n.id,values.size?[...values]:['unclassified']);
  }
  return {byId,types,links:graph.links};
}
export function restrict({byId,types,links,coi,paperIds},enabled,type,includeIsolated=false){
  const nodes=new Map(),kept=[];
  function get(id){
    if(!nodes.has(id)){
      const n={...byId.get(id),degree:0,counts:{},affiliated:null,disclosed:null,cites:null};
      if(coi && n.label!=='Org')n.coi=coi.has(id);
      nodes.set(id,n);
    }
    return nodes.get(id);
  }
  for(const l of links){
    if(!enabled.has(l.rel))continue;
    if(type && [l.source,l.target].some(id=>types.has(id)&&!types.get(id).includes(type)))continue;
    const a=get(l.source),b=get(l.target);
    kept.push(l);
    a.degree++;b.degree++;
    for(const n of [a,b])n.counts[l.rel]=(n.counts[l.rel]||0)+1;
    if(l.rel==='CITES'){
      (a.cites??=new Set()).add(b.id);
      b.counts.incoming=(b.counts.incoming||0)+1;
    }
    if(l.rel==='AFFILIATED_WITH')(a.affiliated??=new Set()).add(b.id);
    if(l.rel==='DISCLOSED_COI')(a.disclosed??=new Set()).add(b.id);
  }
  if(includeIsolated){
    if(paperIds)for(const pmid of paperIds)get('p:'+pmid);
    else for(const id of byId.keys())get(id);
  }
  return {nodes:[...nodes.values()],links:kept,lookup:nodes,types};
}
export const metrics={
  Org:[['funding','Papers funded'],['DISCLOSED_COI','Authors reporting a tie'],['AFFILIATED_WITH','Affiliated authors']],
  Author:[['AUTHORED','Papers published'],['DISCLOSED_COI','Organizations disclosed'],['AFFILIATED_WITH','Affiliations']],
  Paper:[['mostCited','Most cited'],['AUTHORED','Authors'],['funding','Funders']]
};
