import {applyMerges} from '../lib/graphFilters.js';

export function networkFor(papers,{teams,points},groups){
  const nodes=new Map(), links=[], disclosures=new Map();
  function node(label,name){
    const key=label[0]+':'+name;
    if(nodes.has(key))return nodes.get(key);
    const id=key.toLowerCase().slice(0,2)+name;
    const pair=points[key];
    const angle=Number(name)*2.399963;
    const [x,y]=pair || [5100*Math.cos(angle),5100*Math.sin(angle)];
    const n={id,label,name,x,y,degree:0,coi:false,papers:0,coiPapers:0,coiOrgs:0};
    nodes.set(key,n);
    return n;
  }
  for(const p of papers){
    const paper=node('Paper',p.pmid);
    paper.title=p.title;
    for(const [name,orgs] of teams[p.pmid] || []){
      const author=node('Author',name);
      const coi=orgs.length>0;
      paper.degree++;author.degree++;author.papers++;
      links.push({source:paper.id,target:author.id,rel:'AUTHORED',coi});
      if(coi){author.coi=paper.coi=true;author.coiPapers++;}
      for(const org of orgs){
        const target=node('Org',org);
        const key=author.id+'\0'+target.id;
        if(disclosures.has(key)){
          const edge=disclosures.get(key);
          edge.weight++;
          edge.pmids.push(p.pmid);
          continue;
        }
        const edge={source:author.id,target:target.id,rel:'DISCLOSED_COI',weight:1,pmids:[p.pmid]};
        author.degree++;author.coiOrgs++;target.degree++;
        disclosures.set(key,edge);links.push(edge);
      }
    }
  }
  return applyMerges([...nodes.values()],links,groups);
}

// Only join affiliations through an explicit author, PMID and institution record.
export function institutionalView(kind,graph,options,citations,affiliations,groups,paperLinks=null){
  const full=kind==='all';
  const affiliation=kind==='disclosures';
  const byId=new Map(graph.nodes.map(n=>[n.id,n]));
  const nodes=new Map(),links=[];
  function add(a,b,rel){
    if(!a || !b)return;
    for(const n of [a,b]){
      if(!nodes.has(n.id))nodes.set(n.id,{...n,degree:0});
      nodes.get(n.id).degree++;
    }
    const edge={source:a.id,target:b.id,rel};
    links.push(edge);
    return edge;
  }
  const aliases=new Map();
  for(const group of groups)for(const id of group.members)aliases.set(id,group.id);
  const orgs=new Map();
  for(const n of graph.nodes)if(n.label==='Org'){
    for(const name of [n.name,...(n.memberNames||[])])orgs.set(name.toLowerCase(),n);
  }
  const orgGroups=new Map();
  for(const group of groups)if(group.label==='Org'){
    const existing=byId.get(group.id);
    if(existing && group.memberNames)existing.memberNames=group.memberNames;
    orgGroups.set(group.name,group);
    for(const id of group.members)orgGroups.set(id.slice(2),group);
  }
  function organization(name){
    const group=orgGroups.get(name);
    if(group){
      if(byId.has(group.id))return byId.get(group.id);
      const node={...group,merged:group.members.length,degree:0,x:0,y:0};
      byId.set(group.id,node);
      return node;
    }
    const key=name.toLowerCase();
    if(!orgs.has(key)){
      const i=orgs.size,angle=i*2.399963,r=2400+2200*(i%97)/97;
      orgs.set(key,{id:'institution:'+name,name,label:'Org',x:r*Math.cos(angle),y:r*Math.sin(angle)});
    }
    return orgs.get(key);
  }
  if(full || affiliation){
    for(const edge of graph.links){
      if(!full && edge.rel!=='DISCLOSED_COI')continue;
      const link=add(byId.get(edge.source),byId.get(edge.target),edge.rel);
      if(!paperLinks)continue;
      if(edge.rel==='AUTHORED'){
        link.coi=edge.coi;
        paperLinks.get(edge.source.slice(2)).push(link);
      }else if(edge.rel==='DISCLOSED_COI'){
        for(const id of new Set(edge.pmids))paperLinks.get(id).push(link);
      }
    }
    const affiliationEdges=new Map();
    for(const paper of graph.nodes){
      if(paper.label!=='Paper')continue;
      for(const [name,institution] of affiliations[paper.name] || []){
        const author=byId.get(aliases.get('a:'+name)||'a:'+name);
        if(!author)continue;
        const org=organization(institution);
        let edges=affiliationEdges.get(author.id);
        if(!edges)affiliationEdges.set(author.id,edges=new Map());
        if(!edges.has(org.id)){
          edges.set(org.id,add(author,org,'AFFILIATED_WITH'));
          if(!paperLinks)(nodes.get(author.id).affiliated??=new Set()).add(org.id);
        }
        paperLinks?.get(paper.name).push(edges.get(org.id));
      }
    }
    if(!paperLinks)for(const edge of links)if(edge.rel==='DISCLOSED_COI'){
      (nodes.get(edge.source).disclosed??=new Set()).add(edge.target);
    }
  }
  const funded=new Map();
  if(!affiliation)for(const [name,ids] of options.funding.papers){
    const org=organization(name);
    if(!funded.has(org.id))funded.set(org.id,new Set());
    const seen=funded.get(org.id);
    for(const id of ids)if(!seen.has(id)){
      seen.add(id);
      const edge=add(org,byId.get('p:'+id),'funding');
      if(edge)paperLinks?.get(id).push(edge);
    }
  }
  if(full){
    for(const n of graph.nodes)if(n.label==='Paper'){
      if(!nodes.has(n.id))nodes.set(n.id,{...n,degree:0});
      for(const id of citations?.[n.name]||[]){
        const from=byId.get('p:'+id);
        if(from){add(from,n,'CITES');(nodes.get(from.id).cites??=new Set()).add(n.id);}
      }
    }
  }
  return {nodes:[...nodes.values()],links,teams:null};
}

// The catalog lives for one dataset and one revision of its combined nodes.
// Paper filters reuse canonical edges, including those supported by several PMIDs.
export function buildCatalog(papers,data,groups,options){
  const paperLinks=new Map(papers.map(p=>[p.pmid,[]]));
  const base=networkFor(papers,data,groups);
  const graph=institutionalView('all',base,options,null,data.affiliations,groups,paperLinks);
  const paperIds=new Set(paperLinks.keys());
  let citationIndex;
  function citations(){
    if(citationIndex)return citationIndex;
    citationIndex=new Map();
    for(const [id,sources] of Object.entries(data.citations||{})){
      if(!paperIds.has(id))continue;
      for(const from of sources){
        if(!paperIds.has(from))continue;
        if(!citationIndex.has(id))citationIndex.set(id,[]);
        citationIndex.get(id).push({source:'p:'+from,target:'p:'+id,rel:'CITES'});
      }
    }
    return citationIndex;
  }
  return {graph,paperLinks,paperIds,citations};
}

export function filterCatalog(catalog,rows,withCitations){
  const full=rows.length===catalog.paperIds.size;
  const paperIds=full?catalog.paperIds:new Set(rows.map(p=>p.pmid));
  const links=full?(withCitations?catalog.graph.links.slice():catalog.graph.links):[];
  const coi=full?null:new Set();
  if(!full){
    const seen=new Set();
    for(const id of paperIds)for(const edge of catalog.paperLinks.get(id)){
      if(edge.rel==='AUTHORED'){
        if(edge.coi){coi.add(edge.source);coi.add(edge.target);}
      }else if(edge.rel!=='funding'){
        if(seen.has(edge))continue;
        seen.add(edge);
      }
      links.push(edge);
    }
  }
  if(withCitations){
    const index=catalog.citations();
    for(const id of paperIds)for(const edge of index.get(id)||[]){
      if(full || paperIds.has(edge.source.slice(2)))links.push(edge);
    }
  }
  return {links,paperIds,coi};
}
