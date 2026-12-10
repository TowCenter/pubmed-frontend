// Topological order matters. Each path starts only from the preceding
// branch's results, even when several branches reach the same entity.
export const branches=[
  ['coi','Conflict of interest','root','DISCLOSED_COI',true,'Author'],
  ['aff','Affiliation','root','AFFILIATED_WITH',true,'Author'],
  ['fund','Funded papers','root','funding',false,'Paper'],
  ['fundAuthors','Authors of funded papers','fund','AUTHORED',false,'Author'],
  ['fundCites','Papers they cite','fund','CITES',false,'Paper'],
  ['papers','Papers they wrote','authors','AUTHORED',true,'Paper'],
  ['other','Other conflicts','authors','DISCLOSED_COI',false,'Org'],
  ['institutions','Other affiliations','authors','AFFILIATED_WITH',false,'Org'],
  ['coauthors','Co-authors','papers','AUTHORED',false,'Author'],
  ['cited','Papers they cite','papers','CITES',false,'Paper'],
  ['coiPeers','Co-authors’ conflicts','coauthors','DISCLOSED_COI',false,'Org'],
  ['peerPapers','Co-authors’ papers','coauthors','AUTHORED',true,'Paper'],
  ['next','Their co-authors','peerPapers','AUTHORED',false,'Author']
];
const authorBranches=[
  ['coi','Conflicts of interest','root','DISCLOSED_COI',false,'Org'],
  ['aff','Affiliations','root','AFFILIATED_WITH',false,'Org'],
  ['papers','Papers they wrote','root','AUTHORED',true,'Paper'],
  ['fund','Funders of their papers','papers','funding',true,'Org'],
  ['orgAuthors','Authors reporting the same conflicts','coi','DISCLOSED_COI',true,'Author'],
  ['affAuthors','Authors at the same organizations','aff','AFFILIATED_WITH',true,'Author'],
  ['orgPapers','Papers funded by disclosed organizations','coi','funding',false,'Paper'],
  ...branches.filter(([id])=>['coauthors','cited','coiPeers','peerPapers','next'].includes(id)),
  ['peerAff','Co-authors’ affiliations','coauthors','AFFILIATED_WITH',false,'Org']
];
export const definitions=s=>s.authorRoot?authorBranches:branches;
export function initialBranches(enabled,authorRoot=false){
  const selected={authorRoot};
  for(const [id,,parent,rel] of definitions(selected)){
    selected[id]=enabled.has(rel) && (parent==='root'||id==='papers'||id==='coauthors'||id==='fundAuthors'||(authorRoot && id==='peerPapers'));
  }
  return selected;
}
export function branchLevels(selected){
  const levels={root:0,authors:1};
  for(const [id,,parent] of definitions(selected))levels[id]=levels[parent]+1;
  return levels;
}
export function activeBranches(selected,limit=Infinity){
  const levels=branchLevels(selected);
  const active={root:true};
  for(const [id,,parent] of definitions(selected)){
    active.authors=!!(active.coi||active.aff);
    active[id]=!!(active[parent] && selected[id] && levels[id]<=limit);
  }
  return active;
}
export function branchRelations(selected,limit){
  const active=activeBranches(selected,limit);
  return new Set(definitions(selected).filter(([id])=>active[id]).map(b=>b[3]));
}

export function expandBranches(root,selected,index,source,target,limit){
  const active=activeBranches(selected,limit);
  const groups={root:new Set([root]),authors:new Set()};
  const steps=new Map([[root,0]]),links=[],used=new Uint8Array(source.length),levels=branchLevels(selected);
  for(const [id,,parent,rel,reverse] of definitions(selected)){
    if(!active[id])continue;
    const depth=levels[id];
    const found=groups[id]=new Set();
    for(const start of groups[parent]){
      for(let j=index.offsets[start];j<index.offsets[start+1];j++){
        const edge=index.edges[j];
        if(index.kind(edge)!==rel || (reverse?target:source)[edge]!==start)continue;
        const end=(reverse?source:target)[edge];
        if(end===root)continue;
        if(id==='coauthors' && groups.authors.has(end))continue;
        if(id==='peerPapers' && groups.papers.has(end))continue;
        if(id==='next' && (groups.authors.has(end)||groups.coauthors.has(end)))continue;
        found.add(end);
        if(!used[edge])links.push(edge);
        if(!used[edge] || depth<used[edge])used[edge]=depth;
        if(!selected.authorRoot && (id==='coi'||id==='aff'))groups.authors.add(end);
        steps.set(end,Math.min(steps.get(end)??Infinity,depth));
      }
    }
  }
  return {nodes:[...steps.keys()],links,steps,edgeDepth:used};
}

// Open only the prerequisite path. Remember child choices while a parent is off.
export function toggleBranch(selected,key){
  const next={...selected}, active=activeBranches(selected);
  const parents=new Map(definitions(selected).map(([id,,parent])=>[id,parent]));
  if(active[key])next[key]=false;
  else for(let id=key;id && !active[id];id=id==='authors'?'coi':parents.get(id)){
    if(id!=='authors')next[id]=true;
  }
  return next;
}
export function toggleRelation(selected,rel){
  const ids=definitions(selected).filter(b=>b[3]===rel).map(b=>b[0]);
  const active=activeBranches(selected);
  if(!ids.some(id=>active[id]))return toggleBranch(selected,ids[0]);
  const next={...selected};
  for(const id of ids)next[id]=false;
  return next;
}
