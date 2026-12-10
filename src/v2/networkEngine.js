import {industryJournals,rankJournals} from './journals.js';
import {degreeOptions} from './degreeOptions.js';
import {focusForce} from './focusForce.js';
import {organizationRings} from './organizationRings.js';
import {expandBranches} from './branches.js';
import {edges} from './explore.js';
import {authorIntersection,neighborhood} from '../lib/relationshipViews.js';

const relations=Object.keys(edges);
const authored=relations.indexOf('AUTHORED'), cites=relations.indexOf('CITES');

// Store endpoint and paper references as integers. No canvas nodes or nested
// graph objects cross the thread boundary when a filter changes.
export function createSnapshot(catalog,types,papers){
  const {nodes,links}=catalog.graph;
  const ids=new Map(nodes.map((n,i)=>[n.id,i]));
  const labels=nodes.map(n=>n.label),names=nodes.map(n=>n.name);
  const titles=new Map(),aliases=new Map(),classes=new Map();
  nodes.forEach((n,i)=>{
    if(n.title)titles.set(i,n.title);
    if(n.memberNames?.length)aliases.set(i,n.memberNames);
    if(types.has(n.id))classes.set(i,types.get(n.id));
  });
  const all=links.slice();
  for(const batch of catalog.citations().values())for(const edge of batch)all.push(edge);
  const source=new Uint32Array(all.length),target=new Uint32Array(all.length);
  const rel=new Uint8Array(all.length),coi=new Uint8Array(all.length);
  const numbers=new Map();
  all.forEach((l,i)=>{
    source[i]=ids.get(l.source);target[i]=ids.get(l.target);
    rel[i]=relations.indexOf(l.rel);coi[i]=+!!l.coi;
    if(i<links.length)numbers.set(l,i);
  });
  const paper=new Uint32Array(papers.length),years=new Uint16Array(papers.length);
  const journals=new Map(), journalNames=new Map();
  const offsets=new Uint32Array(papers.length+1);
  papers.forEach((p,i)=>{
    paper[i]=ids.get('p:'+p.pmid);years[i]=Number(p.year)||0;
    const title=p.journal?.trim().replace(/\s+/g,' ');
    if(title){
      const key=title.toLowerCase();
      if(!journalNames.has(key))journalNames.set(key,title);
      journals.set(paper[i],journalNames.get(key));
    }
    offsets[i+1]=offsets[i]+catalog.paperLinks.get(p.pmid).length;
  });
  const refs=new Uint32Array(offsets[papers.length]);
  papers.forEach((p,i)=>{
    let k=offsets[i];
    for(const l of catalog.paperLinks.get(p.pmid))refs[k++]=numbers.get(l);
  });
  return {all,data:paperDisclosureEdges({journals,ids:nodes.map(n=>n.id),labels,names,titles,aliases,classes,source,target,rel,coi,paper,years,offsets,refs,baseLength:links.length})};
}

// Keep raw author ties for attribution and ranking. One visual link per PMID/org.
export function paperDisclosureEdges(data){
  const conflict=relations.indexOf('DISCLOSED_COI');
  const projected=new Uint32Array(data.refs.length),papers=[],orgs=[];
  const originalLength=data.rel.length;
  for(let i=0;i<data.paper.length;i++){
    let seen;
    for(let k=data.offsets[i];k<data.offsets[i+1];k++){
      const e=data.refs[k];
      if(data.rel[e]!==conflict)continue;
      const org=data.target[e];
      seen??=new Map();
      if(!seen.has(org)){
        seen.set(org,originalLength+papers.length);
        papers.push(data.paper[i]);orgs.push(org);
      }
      projected[k]=seen.get(org);
    }
  }
  const source=new Uint32Array(originalLength+papers.length),target=new Uint32Array(source.length),rel=new Uint8Array(source.length);
  source.set(data.source);target.set(data.target);rel.set(data.rel);
  source.set(papers,originalLength);target.set(orgs,originalLength);rel.fill(conflict,originalLength);
  return {...data,source,target,rel,projected,originalLength};
}

export function createEngine(data,cache){
  const {labels,names,titles,aliases,classes,source,target,rel,coi,paper,years,offsets,refs,baseLength}=data;
  const count=names.length;
  let citationCounts;
  const byId={get:i=>({label:labels[i]})};
  let base,scope,sorted,search,pickerCache;
  const layoutFocus=focusForce(cache);
  const recentRows=[];
  const paperRow=new Uint32Array(count);
  paper.forEach((id,i)=>paperRow[id]=i);
  function filter({range,groups,match,enabled,type,question,pickerKey,people=[],orgs=[],pmids=[],logic='AND'}){
    // Entity selections only narrow results. The picker universe depends on
    // the question, date, organization type and article search.
    const key=question && !match ? JSON.stringify([question,range,type,[...enabled]]) : null;
    const cached=key && pickerCache?.key===key ? pickerCache.items : null;
    // AND can only remove PMIDs. Recheck the original evidence on each
    // remaining paper, since a newly selected org can change which edges matter.
    const narrow=key && logic==='AND' && !groups.length && (people.length || orgs.length || pmids.length);
    const selections=[people,orgs,pmids];
    let candidates=null;
    if(narrow && cached){
      for(const prior of recentRows){
        if(prior.key!==key || (candidates && candidates.length<=prior.rows.length))continue;
        if(prior.selections.every((list,k)=>list.every(name=>selections[k].includes(name))))candidates=prior.rows;
      }
    }
    const disclosurePairs=[];
    const filters=groups.flat(),wanted={Author:new Set(people),Org:new Set(orgs),Paper:new Set(pmids)};
    const required=filters.length+people.length+orgs.length+pmids.length;
    const selected=i=>wanted[labels[i]].has(names[i]);
    const choices=new Set(),hits=new Set(),authors=new Set();
    const conflict=relations.indexOf('DISCLOSED_COI');
    const requirePair=logic==='AND' && question==='conflicts' && people.length && orgs.length;
    const intersection=logic==='AND' && people.length+orgs.length+pmids.length>=2;
    const affiliation=relations.indexOf('AFFILIATED_WITH'),funding=relations.indexOf('funding');
    const collaborator=question==='collaborators' && logic==='AND' && people.length;
    const otherReports=new Set();
    const visible=new Uint8Array(count),used=new Uint8Array(rel.length),flags=new Uint8Array(count);
    const papers=[],links=[],available=new Set();
    const accepted=new Uint8Array(refs.length);
    const include=relations.map(r=>enabled.has(r));
    const allowed=i=>!type || labels[i]!=='Org' || classes.get(i)?.includes(type);
    const sparse=candidates && !include[cites] && candidates.length<paper.length/3 ? [] : null;
    function mark(e){
      if(sparse && !used[e])sparse.push(e);
      used[e]=1;
    }
    for(let row=0;row<(candidates?.length??paper.length);row++){
      const i=candidates?candidates[row]:row;
      const n=paper[i],id=names[n];
      if(range && (years[i]<range[0] || years[i]>range[1]))continue;
      if(match && !match.has(id))continue;
      if(question){
        // Evaluate the evidence for each PMID before deduplicating shared edges.
        hits.clear();authors.clear();otherReports.clear();
        let hasConflict=false,hasEdge=false,matchedPairs=0;
        if(selected(n))hits.add(n);
        for(let k=offsets[i];k<offsets[i+1];k++){
          const e=refs[k],a=source[e],b=target[e],kind=rel[e];
          if(!allowed(a)||!allowed(b))continue;
          // Retain filters on hidden roles when switching questions.
          if(!include[kind] && !(question==='funding' && kind===authored) && question!=='coauthors')continue;
          if(intersection && kind===affiliation && people.length && !selected(a) && question!=='coauthors')continue;
          if(selected(a))hits.add(a);
          if(selected(b))hits.add(b);
          if(kind===authored)authors.add(b);
          if(!include[kind])continue;
          hasEdge=true;
          if(kind===conflict){
            hasConflict=true;
            if(collaborator && !selected(a) && (!orgs.length || selected(b)))otherReports.add(b);
            if(requirePair && selected(a) && selected(b))matchedPairs++;
          }
        }
        if(!hasEdge || (question==='collaborators' && !hasConflict) ||
          (['coauthors','collaborators'].includes(question) && authors.size<2))continue;
        if(!cached)choices.add(n);
        let matches=hits.size;
        for(const ids of filters)if(ids.has(id))matches++;
        const keep=(!required || (logic==='AND'?matches===required:matches>0)) &&
          (!requirePair || matchedPairs===people.length*orgs.length) &&
          (!collaborator || otherReports.size>=Math.max(1,orgs.length));
        // A matching PMID can contain dozens of unrelated authors and ties.
        // Keep selected authors and the people who establish a selected org link.
        const pathAuthors=intersection && keep ? new Set() : null;
        const commonOrgs=pathAuthors?new Map():null;
        if(pathAuthors){
          for(let k=offsets[i];k<offsets[i+1];k++){
            const e=refs[k],a=source[e],b=target[e],kind=rel[e];
            if(!allowed(a)||!allowed(b))continue;
            if(kind===authored && selected(b))pathAuthors.add(b);
            if(kind!==affiliation && kind!==conflict)continue;
            if(!include[kind] && question!=='coauthors')continue;
            if(kind===affiliation && people.length && !selected(a) && question!=='coauthors')continue;
            if(selected(b) || (collaborator && !orgs.length && kind===conflict && !selected(a)))pathAuthors.add(a);
            if(selected(a) && !orgs.length && people.length>1){
              if(!commonOrgs.has(b))commonOrgs.set(b,new Set());
              commonOrgs.get(b).add(a);
            }
          }
        }
        if(cached && !keep)continue;
        let added=false;
        const reporters=question==="conflicts" || question==='orgLinks'?new Set():null;
        for(let k=offsets[i];k<offsets[i+1];k++){
          const e=refs[k],a=source[e],b=target[e],kind=rel[e];
          if(!allowed(a) || !allowed(b))continue;
          if(question==='funding' && kind===authored)choices.add(b);
          if(question==='coauthors' && !include[kind])choices.add(labels[a]==='Org'?a:b);
          if(!include[kind])continue;
          choices.add(a);choices.add(b);
          if(!keep)continue;
          if(pathAuthors){
            if(kind===authored && !pathAuthors.has(b))continue;
            if(kind===funding && orgs.length && !selected(a))continue;
            if(kind===funding && !orgs.length && question!=='funding')continue;
            if(kind===conflict || kind===affiliation){
              if(orgs.length && !selected(b))continue;
              if(kind===affiliation && people.length && !selected(a))continue;
              if(!orgs.length && !collaborator && question==='all')continue;
              if(!orgs.length && !collaborator && !selected(a))continue;
              if(!orgs.length && people.length>1 && !collaborator && commonOrgs.get(b)?.size!==people.length)continue;
            }
          }
          // A direct relationship must match the pair, even on a shared paper.
          if(enabled.size===1 && kind!==authored){
            if(logic==='AND' && ((question!=='funding'&&people.length&&!selected(a)) || (orgs.length&&!selected(labels[a]==='Org'?a:b))))continue;
            if(required && logic==='OR' && !(question==='funding' && authors.size && [...authors].some(selected)) && !selected(n) && matches===hits.size && !selected(a) && !selected(b))continue;
          }
          if(question==='collaborators' && kind===conflict && orgs.length && logic==='AND' && !selected(b))continue;
          if(kind===conflict){
            if(requirePair && (!selected(a)||!selected(b)))continue;
            disclosurePairs.push(e,n);
            if(data.projected)mark(data.projected[k]);
          }
          if(kind===conflict)reporters?.add(a);
          accepted[k]=1;mark(e);added=true;
        }
        if(added && reporters){
          for(let k=offsets[i];k<offsets[i+1];k++){
            const e=refs[k];
            if(rel[e]===authored && reporters.has(target[e]))mark(e);
          }
        }
        if(added){visible[n]=1;papers.push(n);}
        continue;
      }
      if(groups.some(group=>!group.some(ids=>ids.has(id))))continue;
      visible[n]=1;papers.push(n);
      for(let k=offsets[i];k<offsets[i+1];k++)used[refs[k]]=1;
    }
    const end=question && data.projected?rel.length:include[cites]?(data.originalLength??rel.length):baseLength;
    if(sparse)sparse.sort((a,b)=>a-b);
    for(let j=0;j<(sparse?.length??end);j++){
      const e=sparse?sparse[j]:j;
      const a=source[e],b=target[e],kind=rel[e];
      if(kind===cites ? !visible[a] || !visible[b] : !used[e])continue;
      if(kind===conflict){
        flags[a]=1;
        if(question && e<data.originalLength)continue;
      }
      if(kind===authored && coi[e] && !intersection)flags[a]=flags[b]=1;
      if((!include[kind] && !((question==="conflicts" || question==='orgLinks') && kind===authored)) || !allowed(a) || !allowed(b))continue;
      links.push(e);available.add(a);available.add(b);
    }
    if(!type && include.every(Boolean))for(const i of papers)available.add(i);
    const nodes=[...available],lookup={Author:new Map(),Paper:new Map(),Org:new Map()};
    for(const i of nodes)lookup[labels[i]].set(names[i],i);
    const items=cached && pickerKey===key ? null : {};
    if(cached && items){
      for(const label of Object.keys(cached))items[label]=cached[label].slice();
    }else if(items && question){
      for(const key of Object.keys(lookup))items[key]=[];
      for(const i of choices)items[labels[i]].push(i);
      for(const key of Object.keys(items))items[key]=Uint32Array.from(items[key].sort((a,b)=>names[a].localeCompare(names[b])));
    }else if(items)for(const key of Object.keys(lookup))items[key]=Uint32Array.from([...lookup[key].keys()].sort(),name=>lookup[key].get(name));
    if(key && !cached){
      // The worker transfers the result buffers, so retain independent copies.
      pickerCache={key,items:Object.fromEntries(Object.entries(items).map(([label,ids])=>[label,ids.slice()]))};
    }
    if(narrow){
      recentRows.unshift({key,selections:selections.map(list=>list.slice()),rows:Uint32Array.from(papers,id=>paperRow[id])});
      if(recentRows.length>8)recentRows.pop();
    }
    base={nodes,links,flags,papers,lookup,question,disclosurePairs,accepted};
    return {items,choiceKey:key,papers:Uint32Array.from(papers)};
  }
  // Both traversal modes share one packed edge index per filtered graph.
  function edgeIndex(){
    if(base.branchIndex)return base.branchIndex;
    const offsets=new Uint32Array(count+1),edges=new Uint32Array(base.links.length*2);
    for(const e of base.links){offsets[source[e]+1]++;offsets[target[e]+1]++;}
    for(let i=1;i<=count;i++)offsets[i]+=offsets[i-1];
    const pos=offsets.slice();
    for(const e of base.links){edges[pos[source[e]]++]=e;edges[pos[target[e]]++]=e;}
    return base.branchIndex={offsets,edges,get:i=>edges.subarray(offsets[i],offsets[i+1]),kind:e=>relations[rel[e]]};
  }
  // Reserve space for every enabled layer once. Keep only the current
  // selection's layout, and return just the requested depth to the UI.
  let layoutVersion=0;
  function fixedLayout(root,paths){
    const key=JSON.stringify([root,paths]);
    if(base.layout?.key===key)return base.layout;
    const index=edgeIndex();
    let full;
    if(paths)full=expandBranches(root,paths,index,source,target);
    else{
      // A single PMID follows ordinary adjacency up to the three UI levels.
      const steps=new Map([[root,0]]),edgeDepth=new Uint8Array(source.length),links=[];
      for(const [id,d] of steps){
        if(d===3)continue;
        for(const e of index.get(id)){
          const peer=source[e]===id?target[e]:source[e];
          if(!steps.has(peer))steps.set(peer,d+1);
        }
      }
      for(const e of base.links){
        const a=steps.get(source[e]),b=steps.get(target[e]);
        if(a==null || b==null)continue;
        links.push(e);edgeDepth[e]=Math.max(1,a,b);
      }
      full={nodes:[...steps.keys()],links,steps,edgeDepth};
    }
    const {nodes,links,steps,edgeDepth}=full;
    const order=new Map();
    for(const id of nodes)order.set(id,{id,label:labels[id],step:steps.get(id),degree:0});
    for(const e of links){order.get(source[e]).degree++;order.get(target[e]).degree++;}
    const neighbors={*get(id){
      for(const e of index.get(id))if(edgeDepth[e])yield source[e]===id?target[e]:source[e];
    }};
    const rings=organizationRings(order.get(root),order,neighbors,true);
    const xy=new Float64Array(nodes.length*2);
    for(let k=0;k<nodes.length;k++){
      const n=order.get(nodes[k]);xy[k*2]=n.x;xy[k*2+1]=n.y;
    }
    return base.layout={key,version:++layoutVersion,xy,rings,nodes,links,steps,edgeDepth};
  }
  function select({people,orgs,pmids,depth,paths,expansion}){
    const {lookup,flags}=base;
    const requested=[...people.map(n=>lookup.Author.get(n)),...orgs.map(n=>lookup.Org.get(n)),...pmids.map(n=>lookup.Paper.get(n))];
    const roots=new Set(requested.filter(i=>i!==undefined));
    const intersect=requested.length>1 && (people.length || orgs.length);
    let steps,positions,rings,layoutId,levels,disclosurePairs=base.disclosurePairs;
    let {nodes,links}=base,shared=new Set(),hasMatch=true;
    if(base.question){
      hasMatch=links.length>0;
      if(roots.size===1){
        const index=edgeIndex();
        const [root]=roots;
        if(expansion && requested.length===1){
          const slice=degreeOptions(root,index,data,expansion.depth,expansion.disabled,base.disclosurePairs,base.question);
          ({nodes,links,levels,steps}=slice);
          disclosurePairs=[];
          const shown=new Set(),written=new Set();
          for(const e of links){
            if(rel[e]===relations.indexOf('DISCLOSED_COI'))shown.add(source[e]*count+target[e]);
            if(rel[e]===authored)written.add(source[e]*count+target[e]);
          }
          for(let j=0;j<base.disclosurePairs.length;j+=2){
            const e=base.disclosurePairs[j],p=base.disclosurePairs[j+1];
            if(written.has(p*count+source[e]) && shown.has(p*count+target[e]))disclosurePairs.push(e,p);
          }
        }
        // Larger neighborhoods start from the dataset layout. Worker reflow
        // centers the root, shortens visible links and packs the final circles.
        if(nodes.length<=350)positions=layoutFocus(nodes,links,root,source,target);
        if(!steps){
        steps=new Map([[root,0]]);
        for(const [id,d] of steps)for(const e of index.get(id)){
          const peer=source[e]===id?target[e]:source[e];
          if(!steps.has(peer))steps.set(peer,d+1);
        }
        // OR can also include disconnected papers. Keep their overview layout.
        if(steps.size!==nodes.length)steps=undefined;
        }
      }
    }else if(requested.length===1 && (paths || pmids.length===1)){
      if(!roots.size){nodes=[];links=[];hasMatch=false;}
      else{
        const layout=fixedLayout(requested[0],paths);
        const limit=depth??(paths?Infinity:1);
        steps=layout.steps;
        layoutId=layout.version;
        nodes=layout.nodes.filter(i=>steps.get(i)<=limit);
        links=layout.links.filter(e=>layout.edgeDepth[e]<=limit);
        positions=new Float64Array(nodes.length*2);
        let j=0;
        for(let k=0;k<layout.nodes.length;k++)if(steps.get(layout.nodes[k])<=limit){
          positions[j++]=layout.xy[2*k];positions[j++]=layout.xy[2*k+1];
        }
        rings={extent:layout.rings.extent,names:layout.rings.names.slice(0,limit)};
      }
    }else if(intersect && roots.size!==requested.length){
      nodes=[];links=[];hasMatch=false;
    }else if(roots.size){
      // Construct neighbor lists only for nodes reached by the current query.
      if(!base.adj){
        const index=edgeIndex(),cache=new Map();
        base.adj={get(i){
          if(cache.has(i))return cache.get(i);
          const peers=new Set();
          for(const e of index.get(i))peers.add(source[e]===i?target[e]:source[e]);
          if(cache.size<4096)cache.set(i,peers);
          return peers;
        }};
      }
      let visible=new Set(roots);
      if(intersect){
        ({visible,shared,hasMatch}=authorIntersection([...roots],base.adj,byId));
      }else if(requested.length===1 && orgs.length===1){
        // One shared paper represents one collaboration step. Keep the
        // evidence nodes, but never expand via an unrelated organization.
        const root=requested[0];
        steps=new Map([[root,0]]);
        const add=(id,d)=>{
          if(visible.has(id))return false;
          visible.add(id);steps.set(id,d);return true;
        };
        let frontier=[];
        for(const id of base.adj.get(root)||[]){
          add(id,1);
          if(labels[id]==='Author')frontier.push(id);
        }
        const scanned=new Set();
        for(let d=2;d<=depth;d++){
          const next=[];
          // Directly funded papers can also lead to their authors.
          const papers=new Set();
          if(d===2)for(const id of base.adj.get(root)||[]){
            if(labels[id]==='Paper')papers.add(id);
          }
          for(const author of frontier)for(const id of base.adj.get(author)||[]){
            add(id,d);
            if(labels[id]==='Paper')papers.add(id);
          }
          for(const id of papers){
            if(scanned.has(id))continue;
            scanned.add(id);
            for(const peer of base.adj.get(id)||[]){
              if(labels[peer]==='Author' && add(peer,d))next.push(peer);
            }
          }
          // Preserve ordinary funding and citation paths from the root's
          // papers, without using them as shortcuts between author teams.
          if(d===2)for(const id of base.adj.get(root)||[]){
            if(labels[id]==='Paper')for(const peer of base.adj.get(id)||[])add(peer,d);
          }
          frontier=next;
        }
      }else for(const root of roots){
        for(const i of neighborhood(root,depth,base.adj,byId,'direct')){
          if(visible.has(i) && !roots.has(i))shared.add(i);
          visible.add(i);
        }
      }
      links=links.filter(e=>visible.has(source[e]) && visible.has(target[e]));
      if(intersect && (!hasMatch || !links.length)){nodes=[];links=[];hasMatch=false;}
      else nodes=[...visible];
    }
    const degree=new Uint32Array(count);
    for(const e of links){degree[source[e]]++;degree[target[e]]++;}
    // A compact adjacency table avoids a Map of hundreds of thousands of
    // Sets on the UI thread. Focused layouts build their own local adjacency.
    let starts,peers;
    if(!roots.size || base.question){
      starts=new Uint32Array(count+1);
      for(let i=0;i<count;i++)starts[i+1]=starts[i]+degree[i];
      peers=new Uint32Array(links.length*2);
      const cursor=starts.slice();
      for(const e of links){
        const a=source[e],b=target[e];
        peers[cursor[a]++]=b;peers[cursor[b]++]=a;
      }
      if(base.question){
        // Reuse cursor as a per-node stamp. Two relationships to the same
        // organization still represent a single direct neighbor.
        cursor.fill(0);
        for(const id of nodes){
          degree[id]=0;
          for(let k=starts[id];k<starts[id+1];k++){
            const peer=peers[k];
            if(peer===id || cursor[peer]===id+1)continue;
            cursor[peer]=id+1;
            degree[id]++;
          }
        }
      }
      if(roots.size)starts=peers=undefined;
      else nodes=nodes.slice().sort((a,b)=>degree[b]-degree[a] || data.ids[a].localeCompare(data.ids[b]));
    }
    scope={nodes,links,disclosurePairs};sorted=search=null;
    const disclosureRefs=base.question?Uint32Array.from(disclosurePairs):undefined;
    return {levels,disclosureRefs,starts,peers,positions,rings,layoutId,steps:steps && Uint8Array.from(nodes,i=>steps.get(i)),nodes:Uint32Array.from(nodes),links:Uint32Array.from(links),
      degrees:Uint32Array.from(nodes,i=>degree[i]),flags:Uint8Array.from(nodes,i=>flags[i]),
      roots:[...roots],shared:[...shared],hasMatch};
  }
  // Count a PMID once per entity even if it has several authors, roles or aliases.
  function paperCounts(weights){
    const totals=new Uint32Array(count), seen=new Uint32Array(count);
    function add(id,stamp){
      if(seen[id]!==stamp){seen[id]=stamp;totals[id]+=weights ? weights[stamp-1] : 1;}
    }
    for(const p of base.papers){
      const row=paperRow[p];
      for(let k=offsets[row];k<offsets[row+1];k++){
        const e=refs[k];
        if(rel[e]===authored)add(target[e],p+1);
        else if(base.accepted[k])add(labels[source[e]]==='Org'?source[e]:target[e],p+1);
      }
    }
    return totals;
  }
  function rank({tab,metric,term,focus,page,size,journal}){
    if(metric==='mostCited' && !citationCounts){
      citationCounts=new Uint32Array(count);
      for(let e=baseLength;e<(data.originalLength??rel.length);e++){
        if(rel[e]===cites)citationCounts[target[e]]++;
      }
    }
    if(tab==='Journal' && focus==null){
      scope.journalGroups??=industryJournals(data,base,relations.indexOf('funding'));
      return rankJournals(scope.journalGroups,{metric,term,page,size,journal},citationCounts);
    }
    const key=JSON.stringify([tab,metric,focus]);
    if(sorted?.key!==key){
      let rows;
      if(focus!=null){
        rows=[];
        const orgFocus=base.question && labels[focus]==='Org';
        if(orgFocus){
          const byAuthor=new Map();
          for(let j=0;j<scope.disclosurePairs.length;j+=2){
            const edge=scope.disclosurePairs[j],author=source[edge];
            if(target[edge]!==focus)continue;
            if(!byAuthor.has(author))byAuthor.set(author,new Set());
            byAuthor.get(author).add(names[scope.disclosurePairs[j+1]]);
          }
          for(const [i,ids] of byAuthor)rows.push({i,label:'Disclosed COI',pmids:[...ids].sort()});
        }
        for(const e of scope.links){
          const a=source[e],b=target[e],r=relations[rel[e]];
          if(a!==focus && b!==focus)continue;
          if(orgFocus && r==='DISCLOSED_COI')continue;
          const label=r==='CITES'?(a===focus?'Cites':'Cited by'):r==='AUTHORED'?(labels[focus]==='Author'?'Wrote':'Written by'):r==='funding'?(a===focus?'Funded':'Funded by'):edges[r][2];
          rows.push({i:a===focus?b:a,label});
        }
        rows.sort((a,b)=>(b.pmids?.length||0)-(a.pmids?.length||0)||a.label.localeCompare(b.label)||names[a.i].localeCompare(names[b.i]));
      }else if(metric==='mostCited'){
        const totals=tab==='Paper' ? citationCounts : (base.entityCitations??=paperCounts(citationCounts));
        const candidates=tab==='Paper' ? base.papers : scope.nodes.filter(i=>labels[i]===tab);
        rows=candidates.map(i=>({i,count:totals[i]}));
        rows.sort((a,b)=>b.count-a.count || names[a.i].localeCompare(names[b.i]));
      }else if(metric==='papers'){
        if(tab==='Paper'){
          rows=base.papers.map(i=>({i,paperOnly:true}));
          rows.sort((a,b)=>(titles.get(a.i)||names[a.i]).localeCompare(titles.get(b.i)||names[b.i]));
        }else{
          const totals=base.totals??=paperCounts();
          rows=scope.nodes.filter(i=>labels[i]===tab && totals[i]).map(i=>({i,count:totals[i]}));
          rows.sort((a,b)=>b.count-a.count||names[a.i].localeCompare(names[b.i]));
        }
      }else{
        const counts=new Uint32Array(count),kind=metric==='incoming'?cites:relations.indexOf(metric);
        if(tab==='Author' && metric==='connections'){
          // A disclosure and an affiliation can both lead to the same organization.
          // Group peers by author without retaining a hash entry per link.
          // A timestamp per peer deduplicates overlapping relationships.
          const head=new Uint32Array(count),next=new Uint32Array(scope.links.length);
          const seen=new Uint32Array(count);
          for(let k=0;k<scope.links.length;k++){
            const e=scope.links[k],a=source[e],b=target[e];
            const author=labels[a]==='Author'?a:b;
            if(labels[author]!=='Author')continue;
            next[k]=head[author];head[author]=k+1;
          }
          for(const i of scope.nodes){
            for(let j=head[i];j;j=next[j-1]){
              const e=scope.links[j-1],peer=source[e]===i?target[e]:source[e];
              if(seen[peer]===i+1)continue;
              seen[peer]=i+1;counts[i]++;
            }
          }
        }else if(base.question && metric==='DISCLOSED_COI' && tab!=='Paper'){
          for(let j=0,seen=new Set();j<scope.disclosurePairs.length;j+=2){
            const e=scope.disclosurePairs[j];
            if(seen.has(e))continue;
            seen.add(e);counts[source[e]]++;counts[target[e]]++;
          }
        }else for(const e of scope.links)if(rel[e]===kind){
          if(metric!=='incoming')counts[source[e]]++;
          counts[target[e]]++;
        }
        rows=scope.nodes.filter(i=>labels[i]===tab && (!base.question || tab!=='Org' || counts[i]>0)).map(i=>({i,count:counts[i]}));
        rows.sort((a,b)=>b.count-a.count||names[a.i].localeCompare(names[b.i]));
      }
      sorted={rows,key};search=null;
    }
    const q=focus==null?term.trim().toLowerCase():'';
    if(search?.q!==q)search={q,rows:q?sorted.rows.filter(({i})=>names[i].toLowerCase().includes(q) ||
      titles.get(i)?.toLowerCase().includes(q) || aliases.get(i)?.some(s=>s.toLowerCase().includes(q))):sorted.rows};
    const total=search.rows.length,offset=Math.min(page,Math.max(0,Math.ceil(total/size)-1))*size;
    return {total,offset,rows:search.rows.slice(offset,offset+size)};
  }
  return {filter,select,rank};
}
