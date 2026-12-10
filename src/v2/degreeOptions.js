// Only walk outward from the selected entity. A disabled branch cannot
// reappear as a back edge from a later degree.
export function degreeOptions(root,index,data,depth,disabled,pairs=[],question){
  const {source,target,labels}=data;
  const steps=new Map([[root,0]]),links=[],levels=[],visited=new Set();
  const reachedBy=new Map([[root,new Set(['root'])]]);
  // Index only the reporting authors for each exact paper–organization pair.
  const reports=new Map();
  for(let i=0;i<pairs.length;i+=2){
    const edge=pairs[i],paper=pairs[i+1],org=target[edge];
    if(!reports.has(paper))reports.set(paper,new Map());
    const byOrg=reports.get(paper);
    if(!byOrg.has(org))byOrg.set(org,new Set());
    byOrg.get(org).add(source[edge]);
  }
  let frontier=[root];
  for(let d=1;frontier.length && d<=depth+1;d++){
    const options=new Map(),next=[];
    for(const from of frontier)for(const e of index.get(from)){
      const to=source[e]===from?target[e]:source[e];
      if(visited.has(e) || (steps.get(to)??Infinity)<d-1 || to===root)continue;
      if(steps.get(to)===d-1 && from>to)continue;
      visited.add(e);
      const reverse=from===root && labels[root]==='Author' && index.kind(e)==='AUTHORED' &&
        (question==='orgLinks' || question==='conflicts');
      const kind=reverse?'DISCLOSED_COI':index.kind(e);
      const viaPaper=!reverse && kind==='DISCLOSED_COI' && labels[to]==='Paper';
      const label=reverse?'Org':viaPaper?'Author':labels[to];
      const title=kind==='AUTHORED' ? label==='Paper'?'Papers by these authors':labels[root]==='Author'?'Co-authors':'Authors'
        :kind==='DISCLOSED_COI'?viaPaper?'COI authors via PMID':'Organizations named in disclosures'
        :kind==='funding'?label==='Paper'?'Funded papers':'Funders'
        :label==='Author'?'Affiliated authors':'Affiliations';
      const origin=labels[from];
      const key=d+'-'+kind+'-'+label+(kind==='DISCLOSED_COI' && origin==='Author'?'-fromAuthor':'');
      if(!options.has(key))options.set(key,{key,title,label,kind,origin,degree:d,parents:new Set()});
      const option=options.get(key);
      for(const parent of reachedBy.get(from))option.parents.add(parent);
      if(d>depth || disabled.includes(key))continue;
      function reach(id){
        if(!steps.has(id)){steps.set(id,d);next.push(id);reachedBy.set(id,new Set());}
        if(steps.get(id)===d)reachedBy.get(id).add(key);
      }
      if(reverse){
        let found=false;
        for(const leg of index.get(to)){
          if(index.kind(leg)!=='DISCLOSED_COI' || !reports.get(to)?.get(target[leg])?.has(from))continue;
          found=true;
          links.push(leg);visited.add(leg);reach(target[leg]);
        }
        if(!found)continue;
      }else if(kind==='DISCLOSED_COI'){
        const paper=viaPaper?to:from,org=viaPaper?from:to;
        const authors=reports.get(paper)?.get(org);
        if(!authors?.size)continue;
        let found=false;
        for(const leg of index.get(paper)){
          if(index.kind(leg)!=='AUTHORED' || !authors.has(target[leg]))continue;
          found=true;
          links.push(leg);visited.add(leg);reach(target[leg]);
        }
        if(!found)continue;
      }
      links.push(e);
      reach(to);
    }
    if(options.size)levels.push([...options.values()].map(o=>({...o,parents:[...o.parents]})));
    frontier=next;
  }
  return {nodes:[...steps.keys()],steps,links:[...new Set(links)],levels};
}
