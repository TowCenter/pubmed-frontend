import {attachPolicy} from './policyLinks.js';
import {edges} from './explore.js';
const relations=Object.keys(edges);
// Only the most recent request at each stage can publish results. Replacing
// a filter also invalidates its pending neighborhood and ranking responses.
export function latestRequests(worker,fail,ready){
  const stages=['filter','select','rank'];
  const pending=new Map();
  let sequence=0,busy=0;
  function pump(){
    if(busy || !pending.size)return;
    const [id,task]=pending.entries().next().value;
    busy=id;
    worker.postMessage({op:task.op,id,args:task.args});
    task.args=null;
  }
  worker.onmessage=({data})=>{
    if(data.display){ready(data.display);return;}
    if(!data.id && data.error){fail(data.error);return;}
    if(data.id!==busy)return;
    busy=0;
    const task=pending.get(data.id);
    if(!task){pump();return;}
    pending.delete(data.id);
    if(data.error)fail(data.error);
    else task.done(data.result);
    pump();
  };
  worker.onerror=e=>fail(e.message);
  return (op,args,done)=>{
    for(const [id,task] of pending)if(stages.indexOf(task.op)>=stages.indexOf(op))pending.delete(id);
    const id=++sequence;
    pending.set(id,{op,done,args});
    pump();
  };
}

export function startNetwork(papers,data,groups,options,index,fail,slug){
  let display;
  const worker=new Worker(new URL('./networkWorker.js',import.meta.url),{type:'module'});
  const send=latestRequests(worker,fail,value=>{display=value;});
  const {teams,points,layout,affiliations,citations}=data;
  try{
    worker.postMessage({op:'init',args:{slug,
      papers:papers.map(({pmid,title,year,journal})=>({pmid,title,year,journal})),
      data:{teams,points,layout,affiliations,citations},groups,index,
      options:{funding:{papers:options.funding.papers}}
    }});
  }catch(error){worker.terminate();throw error;}
  let revision=0,closed=false,pickerKey,pickerChoices;
  function filter(args,done){
    const version=++revision;
    send('filter',{...args,pickerKey},({items,papers,choiceKey})=>{
      if(items){
        pickerChoices={};
        for(const [label,indices] of Object.entries(items))pickerChoices[label]=Array.from(indices,i=>display.names[i]);
        pickerKey=choiceKey;
      }
      const choices=pickerChoices;
      const paperIds=new Set(Array.from(papers,i=>display.names[i]));
      done({choices,paperIds,select(query,show,sample){
        if(closed || revision!==version)return;
        send('select',query,scope=>show(materialize({...scope,legend:query.legend},display,(params,publish)=>{
          if(!closed && revision===version)send('rank',params,publish);
        },sample)));
      }});
    });
  }
  return {filter,close(){closed=true;worker.terminate();}};
}
// Only the renderer's node objects and its hover lookups live on the UI thread.
export function materialize(scope,display,rank,sample){
  const {ids:keys,labels,names,xy,titles,aliases,types,source,target,rel}=display;
  const lookup=new Map(),nodes=new Array(scope.nodes.length);
  for(let k=0;k<nodes.length;k++){
    const i=scope.nodes[k],n={slot:k,id:keys[i],name:names[i],label:labels[i],
      x:scope.positions?.[2*k]??xy[2*i],y:scope.positions?.[2*k+1]??xy[2*i+1],muted:!!scope.mutedNodes?.[k],workerIndex:i,degree:scope.degrees[k],step:scope.steps?.[k],
      coi:!!scope.flags[k],title:titles.get(i),memberNames:aliases.get(i)};

    nodes[k]=n;lookup.set(n.id,n);
  }
  const links=[],disclosureLines=[];
  for(let k=0;k<scope.links.length;k++){
    const i=scope.links[k];
    const l={muted:!!scope.mutedLinks?.[k],source:keys[source[i]],target:keys[target[i]],rel:relations[rel[i]]};
    const key=l.rel==='CITES'?'cites':l.rel==='DISCLOSED_COI'?'disclosed':l.rel==='AFFILIATED_WITH'?'affiliated':null;
    links.push(l);
    if(l.rel==='DISCLOSED_COI' && lookup.get(l.source).label==='Paper'){
      const paper=lookup.get(l.source);
      disclosureLines.push({paper,org:lookup.get(l.target),papers:[paper]});
    }

    if(l.muted){
      const reverse=l.rel==='funding';
      const field=l.rel==='DISCLOSED_COI'?'mutedDisclosure':l.rel==='AFFILIATED_WITH'?'mutedAffiliation':'mutedPeers';
      (lookup.get(reverse?l.target:l.source)[field]??=new Set()).add(reverse?l.source:l.target);
    }
    if(key)(lookup.get(l.source)[key]??=new Set()).add(l.target);
  }
  // Each reference identifies the precise author–organization edge on a PMID.
  const disclosures=[],byEdge=new Map();
  for(let j=0;j<(scope.disclosureRefs?.length||0);j+=2){
    const e=scope.disclosureRefs[j],paper=lookup.get(keys[scope.disclosureRefs[j+1]]);
    if(!paper)continue;
    let tie=byEdge.get(e);
    if(!tie){
      tie={author:lookup.get(keys[source[e]]),org:lookup.get(keys[target[e]]),papers:new Set()};
      byEdge.set(e,tie);
      disclosures.push(tie);
    }
    tie.papers.add(paper);
    (tie.author.disclosed??=new Set()).add(tie.org.id);
    (paper.reporters??=new Map());
    if(!paper.reporters.has(tie.org.id))paper.reporters.set(tie.org.id,new Set());
    paper.reporters.get(tie.org.id).add(tie.author.id);
  }
  const ids=indices=>new Set(indices.map(i=>keys[i]));
  const policy=sample && scope.legend?.show?.Paper!==false
    ? attachPolicy(sample,nodes,links,lookup,scope.roots.length>0,scope.legend) : null;
  const neighbors=scope.starts && {get(id){
    const i=lookup.get(id)?.workerIndex;
    const set=new Set(policy?.peers.get(id));
    if(i===undefined)return set;
    for(let j=scope.starts[i];j<scope.starts[i+1];j++)set.add(keys[scope.peers[j]]);
    return set;
  }};
  // Convert compact worker IDs to positions in the degree-sorted vertex
  // buffer. Avoid two string lookups per edge on large overviews.
  function edgeIndices(show){

    const visible=show && (!show.Author||!show.Org||!show.Paper)
      ?links.filter(e=>show[lookup.get(e.source).label] && show[lookup.get(e.target).label]):links;
    const result=new Uint32Array(visible.length*2);
    let front=0,back=visible.length;
    for(const l of visible)if(!l.muted && l.rel==='DISCLOSED_COI')back--;
    let coiIndex=back;
    result.coiCount=visible.length-back;
    for(let k=0;k<visible.length;k++){
      const e=visible[k];
      const j=e.muted?front++:e.rel==='DISCLOSED_COI'?coiIndex++:--back;
      result[2*j]=lookup.get(e.source).slot;
      result[2*j+1]=lookup.get(e.target).slot;
    }
    result.mutedCount=front;
    return result;
  }
  return {policy,levels:scope.levels,forceLayout:scope.roots.length===1 && !!scope.positions&&!scope.rings,packed:!!scope.positions,disclosureLines,disclosures,nodes,links,lookup,types,neighbors,edgeIndices,rings:scope.rings,layoutId:scope.layoutId,roots:ids(scope.roots),shared:ids(scope.shared),hasMatch:scope.hasMatch,
    rank(params,done){
      rank(params,response=>done({...response,rows:response.rows.map(r=>r.journal?r:({...r,node:lookup.get(keys[r.i])??{id:keys[r.i],label:labels[r.i],name:names[r.i],title:titles.get(r.i)}}))}));
    }};
}
