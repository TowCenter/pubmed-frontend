// Use graph edges for direct ties and paper evidence for disclosure frequency.
// An author can report the same company under several names on one paper.
export function organizationFocus(graph,evidence,visibleIds){
  if(graph.roots.size!==1)return null;
  const org=graph.lookup.get(graph.roots.values().next().value);
  if(org?.label!=='Org')return null;
  const direct=new Set(), papers=new Map(), others=new Map();
  for(const n of graph.nodes){
    if(n.label!=='Author'||!n.disclosed?.has(org.id))continue;
    direct.add(n.id);
    papers.set(n.name,new Set());
    for(const id of n.disclosed){
      if(id!==org.id && graph.lookup.has(id))others.set(id,(others.get(id)||0)+1);
    }
  }
  for(const row of evidence?.byOrg.get(org.name)||[]){
    if(visibleIds.has(row.pmid))papers.get(row.author)?.add(row.pmid);
  }
  const name=id=>graph.lookup.get(id).name;
  const order=(ids,score)=>[...ids].sort((a,b)=>score(b)-score(a)||name(a).localeCompare(name(b)));
  const authors=order(direct,id=>papers.get(name(id)).size);
  const companies=order(others.keys(),id=>others.get(id));
  const labels=[];
  for(let i=0;i<Math.max(authors.length,companies.length);i++){
    if(authors[i])labels.push(authors[i]);
    if(companies[i])labels.push(companies[i]);
  }
  if(org.step===0){
    const shown=new Set([org.id,...labels]);
    const remaining=graph.nodes.filter(n=>!shown.has(n.id)).sort((a,b)=>b.degree-a.degree||a.name.localeCompare(b.name));
    for(const n of remaining)labels.push(n.id);
  }
  return {org,direct,labels};
}
