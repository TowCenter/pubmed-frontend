export const modes = {
  all: ['All relationships','Co-authorship and disclosure each count as one degree.', ['Paper','Author','Org']],
  disclosures: ['Disclosures','Authors linked to organizations they disclosed on papers in view.', ['Author','Org']],
  citations: ['Citations','Arrows point from the citing PMID to the cited PMID. Both papers must be in view.', ['Paper']],
  paperOrgs: ['Citations + disclosures','Arrows show citations. Orange links mark organizations disclosed on that paper.', ['Paper','Org']],
  coauthors: ['Co-authorship','Authors are linked when they share a paper. Dark blue indicates a disclosure in view.', ['Author']],
  combined: ['Co-authorship + disclosures','Select an organization to see its direct disclosers and their co-authors. Shared papers can differ from the disclosure paper.', ['Author','Org']],
  samePaper: ['Co-authors on disclosure papers','A blue link requires a shared paper where at least one of the two authors disclosed. Orange links show direct disclosures.', ['Author','Org']]
};

// Shared by the original network and V2. Only enabled edges enter this index.
export function authorIntersection(selected,neighborsAll,byIdAll){
  const labelOf=id=>byIdAll.get(id)?.label;
  const hi=new Set(selected), visible=new Set(selected);
  const authorsOf = (id) =>
    [...(neighborsAll.get(id) || [])].filter((nb) => labelOf(nb) === "Author");
  // Each selected node constrains which AUTHORS are relevant:
  //   selected Author → authors who co-authored with them (+ themselves)
  //   selected Org    → authors directly connected to that org
  //   selected Paper  → authors on that paper
  // Relevant authors must satisfy EVERY selected constraint (intersection),
  // e.g. "authors who disclosed Juul AND co-authored a paper with Polosa".
  const constraintSets = selected.map((id) => {
    if (labelOf(id) === "Author") {
      const co = new Set([id]);
      for (const p of neighborsAll.get(id) || []) {
        if (labelOf(p) === "Paper") for (const a of authorsOf(p)) co.add(a);
      }
      return co;
    }
    return new Set(authorsOf(id)); // Org or Paper → its incident authors
  });
  let relevant = new Set(constraintSets[0]);
  for (let i = 1; i < constraintSets.length; i++)
    relevant = new Set([...relevant].filter((x) => constraintSets[i].has(x)));

  // Author set = selected authors + relevant authors.
  const authorSet = new Set(relevant);
  for (const id of selected) if (labelOf(id) === "Author") authorSet.add(id);
  for (const a of authorSet) visible.add(a);

  // A bridge must include a selected author when the query has one.
  // Papers shared only by their collaborators do not prove that connection.
  const roots=selected.filter(id=>labelOf(id)==="Author");
  const paperCount = new Map();
  for (const a of authorSet) {
    for (const nb of neighborsAll.get(a) || []) {
      if (labelOf(nb) === "Paper") paperCount.set(nb, (paperCount.get(nb) || 0) + 1);
    }
  }
  for (const [pid,c] of paperCount) {
    if(c>=2 && (!roots.length || roots.some(id=>neighborsAll.get(pid)?.has(id))))visible.add(pid);
  }

  // Emphasize the relevant authors (the answer to the cross-filter query).
  const shared = new Set([...relevant].filter((id) => !hi.has(id)));
  return {visible,shared,hasMatch:relevant.size>0};
}

// In All relationships, include each paper as evidence and visit its
// authors in the same step. A selected PMID still starts at its authors.
export function neighborhood(root, depth, neighbors, byId, mode) {
  const visible = new Set([root]);
  let frontier = [root];
  for (let step = 0; step < Math.max(1, depth || 1) && frontier.length; step++) {
    const next = [];
    function visit(id) {
      if (visible.has(id)) return;
      visible.add(id);
      next.push(id);
    }
    for (const id of frontier) {
      for (const peer of neighbors.get(id) || []) {
        if (visible.has(peer)) continue;
        if (mode === 'all' && byId.get(peer)?.label === 'Paper') {
          visible.add(peer);
          for (const author of neighbors.get(peer) || []) visit(author);
        } else {
          visit(peer);
        }
      }
    }
    frontier = next;
  }
  return visible;
}

// Keep teams as lists rather than materializing every pair on large papers.
export function project(mode, nodes, links, articles, groups, includeIsolated = false) {
  if(mode==='all') return {nodes,links,teams:null};
  const citation = mode==='citations'||mode==='paperOrgs';
  const co = ['combined','coauthors','samePaper'].includes(mode);
  const canonical=new Map();
  for(const g of groups) for(const id of g.members) canonical.set(id,g.id);
  const resolve=id=>canonical.get(id)||id;
  const byId=new Map(nodes.map(n=>[n.id,n]));
  // Papers without named authors may be absent from the authorship graph.
  // Keep their citation edges and place them alongside their linked papers.
  const missing=new Map();
  if(citation) for(const article of articles){
    const id='p:'+article.pmid;
    if(!byId.has(id)){
      byId.set(id,{id,label:'Paper',name:String(article.pmid),title:article.title,x:0,y:0});
      missing.set(id,[]);
    }
  }
  const result=new Map(), edges=[], teams=co?new Map():null;
  const get=id=>{
    if(!result.has(id))result.set(id,{...byId.get(id),degree:0,coi:false,coiOrgs:0,coiPapers:0,
      incoming:0,outgoing:0,collaborators:0});
    return result.get(id);
  };
  const orgEdges=new Map();
  const paperTeams=new Map();
  if(co) for(const l of links) if(l.rel==='AUTHORED'){
    if(!paperTeams.has(l.source))paperTeams.set(l.source,[]);
    paperTeams.get(l.source).push(l.target);
  }
  const active=new Set(articles.map(a=>'p:'+a.pmid));
  for(const a of articles){
    const pid='p:'+a.pmid;
    if(!byId.has(pid))continue;
    const declared=new Map();
    let authors;
    try { authors=typeof a.authors_detail==='string'?JSON.parse(a.authors_detail):a.authors_detail; }
    catch { authors=[]; }
    for(const author of authors||[]){
      const id=resolve('a:'+author.name?.trim());
      if(!byId.has(id))continue;
      for(const raw of author.coi||[])for(const part of raw.split(';')){
        const org=resolve('o:'+part.trim());
        if(!byId.has(org))continue;
        if(!declared.has(id))declared.set(id,new Set());
        declared.get(id).add(org);
      }
    }
    if(citation){
      const target=get(pid);
      target.coi=declared.size>0;
      const author = a.authors?.split(';')[0]?.trim().split(/\s+/).pop();
      const year = a.date instanceof Date ? a.date.getFullYear() : a.date?.slice(0,4);
      if(author && year) target.shortLabel = author+" · "+year;
      for(const citing of new Set(a.citedByPmids||[])){
        const source='p:'+citing;
        if(source===pid||!active.has(source)||!byId.has(source))continue;
        const from=get(source);
        from.outgoing++;from.degree++;target.incoming++;target.degree++;
        (from.cites??=new Set()).add(pid);
        edges.push({source,target:pid,rel:'CITES'});
        missing.get(source)?.push(byId.get(pid));
        missing.get(pid)?.push(byId.get(source));
      }
    }
    if(co){
      const team=paperTeams.get(pid)||[];
      if(team.length>=2 && (mode!=='samePaper'||declared.size)){
        const disclosers=mode==='samePaper'?team.filter(id=>declared.has(id)):team;
        for(const id of team){
          const others=declared.has(id)?team:disclosers;
          if(!teams.has(id))teams.set(id,[]);
          teams.get(id).push({pid,others});
          get(id);
        }
      }
    }
    for(const [author,orgs] of declared){
      if(!citation){
        const person=get(author);
        person.coi=true;person.coiPapers++;
      }
      if(mode==='citations')continue;
      const source=citation?pid:author;
      if(!orgEdges.has(source))orgEdges.set(source,new Map());
      const seen=orgEdges.get(source);
      for(const org of orgs){
        if(!seen.has(org))seen.set(org,new Set());
        seen.get(org).add(pid);
      }
    }
  }
  for(const [source,orgs] of orgEdges){
    get(source).coiOrgs=orgs.size;
    if(mode==='coauthors')continue;
    for(const [target,pmids] of orgs){
      get(source).degree++;get(target).degree++;
      edges.push({source,target,rel:'DISCLOSED_COI',weight:pmids.size,pmids:[...pmids]});
    }
  }
  const disclosers = new Set(orgEdges.keys());
  if(co)for(const [id,list] of teams){
    const unique=new Set();
    for(const {others} of list)for(const other of others)if(other!==id)unique.add(other);
    get(id).disclosingPeers = [...unique].filter(other=>disclosers.has(other)).length;
    get(id).collaborators=unique.size;get(id).degree+=unique.size;
  }
  for(const [id,peers] of missing){
    if(!peers.length)continue;
    const angle=Number(id.slice(2))%360*Math.PI/180;
    get(id).x=peers.reduce((s,n)=>s+n.x,0)/peers.length+30*Math.cos(angle);
    get(id).y=peers.reduce((s,n)=>s+n.y,0)/peers.length+30*Math.sin(angle);
  }
  return {nodes:[...result.values()].filter(n=>n.degree || (citation && includeIsolated)),links:edges,teams};
}

export function withTeams(base,teams,visible) {
  if(!teams)return base;
  return {get(id){
    const ids=new Set(base.get(id));
    for(const {others} of teams.get(id)||[])for(const other of others)
      if(other!==id&&visible.has(other))ids.add(other);
    return ids;
  }};
}

// A single organization defines the roles. A disclosure to some other
// organization does not turn an indirect collaborator into a direct discloser.
export function organizationView(orgId, byId, adjacency, depth = 2) {
  const direct = [...(adjacency.get(orgId) || [])]
    .filter(id=>byId.get(id)?.label==="Author")
    .sort((a,b)=>byId.get(a).name.localeCompare(byId.get(b).name));
  const directIds = new Set(direct);
  const indirect = new Set();
  const links = [];
  const neighbors = new Map();
  function connect(source,target,rel) {
    links.push({source,target,rel});
    if(!neighbors.has(source))neighbors.set(source,new Set());
    if(!neighbors.has(target))neighbors.set(target,new Set());
    neighbors.get(source).add(target);
    neighbors.get(target).add(source);
  }
  for(const author of direct){
    connect(author,orgId,"DISCLOSED_COI");
    for(const other of adjacency.get(author)||[]){
      if(byId.get(other)?.label!=="Author" || other===author)continue;
      if(directIds.has(other)){
        if(author>other)continue;
      }else if (depth >= 2) indirect.add(other);
      else continue;
      connect(author,other,"COAUTHORED");
    }
  }
  // At this point each green node has only direct disclosers as neighbors.
  // Snapshot unique connections before adding third-degree collaborators.
  const counts = new Map([...indirect].map(id => [id, neighbors.get(id).size]));
  const third = new Set();
  if (depth >= 3) {
    for (const author of indirect) {
      for (const other of adjacency.get(author) || []) {
        if (byId.get(other)?.label !== "Author" || directIds.has(other) || indirect.has(other)) continue;
        third.add(other);
        connect(author,other,"COAUTHORED");
      }
    }
  }
  const nodes=[{...byId.get(orgId),x:0,y:0,role:"organization"}];
  // The chord between consecutive points and the gap between rings are
  // both >= 32 layout units. The renderer caps each radius at 13 units.
  let radius=64;
  function rings(ids,role) {
    let start=0;
    while(start<ids.length){
      const capacity=Math.floor(Math.PI/Math.asin(16/radius));
      const count=Math.min(capacity,ids.length-start);
      for(let i=0;i<count;i++){
        const angle=2*Math.PI*i/count-Math.PI/2;
        nodes.push({...byId.get(ids[start+i]),role,x:radius*Math.cos(angle),y:radius*Math.sin(angle)});
      }
      start+=count;
      radius+=32;
    }
  }
  rings(direct,"direct");
  radius+=20;
  rings([...indirect],"collaborator");
  rings([...third],"third");
  const ranking = nodes.filter(n => n.role === "collaborator");
  for (const node of ranking) node.discloserCount = counts.get(node.id);
  ranking.sort((a,b) => b.discloserCount - a.discloserCount || a.name.localeCompare(b.name));
  return {nodes,links,ranking,byId:new Map(nodes.map(n=>[n.id,n])),neighbors,shared:new Set(),
    focus:true,orgFocus:true,directCount:direct.length,collaboratorCount:indirect.size,thirdCount:third.size,
    labelIds:[orgId,...direct,...indirect,...third].slice(0,500)};
}
