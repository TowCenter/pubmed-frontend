import {layoutCache} from './layoutCache.js';
import {incrementalReflow} from './reflow.js';
import {createSnapshot,createEngine} from './networkEngine.js';
import {buildCatalog} from './network.js';
import {positionNetwork} from './overview.js';
import {prepare} from './explore.js';

let layout,engine,initializing,snapshot,xy,cache,defaultView;
async function initialize({slug,papers,data,groups,options,index}){
  const catalog=buildCatalog(papers,data,groups,options);
  const {types}=prepare(catalog.graph,index);
  snapshot=createSnapshot(catalog,types,papers).data;
  cache=await layoutCache(slug,snapshot,data.layout);
  engine=createEngine(snapshot,cache);
  // Keep provenance and ranking indexes here. Share only the columns used
  // for canvas rendering, search and interaction.
  const {nodes}=catalog.graph;
  positionNetwork(catalog.graph,typeof data.layout==='string'?JSON.parse(data.layout):data.layout);
  xy=new Float64Array(nodes.length*2);
  nodes.forEach((n,i)=>{xy[2*i]=n.x;xy[2*i+1]=n.y;});
  layout=incrementalReflow(snapshot,xy);
  const {labels,names,titles,aliases,source,target,rel}=snapshot;
  const display={ids:snapshot.ids,labels,names,titles,aliases,types,xy:xy.slice(),
    source:source.slice(),target:target.slice(),rel:rel.slice()};
  self.postMessage({display},[display.xy.buffer,display.source.buffer,display.target.buffer,display.rel.buffer]);
}
self.onmessage=async ({data:{id,op,args}})=>{
  try{
    if(op==='init'){initializing=initialize(args);await initializing;return;}
    await initializing;
    if(!engine)return;
    if(op==='filter')defaultView=args.question==='all' && !args.range && !args.match && !args.type &&
      !args.groups.length && !args.people.length && !args.orgs.length && !args.pmids.length;
    const result=engine[op](args);
    if(op==='select'){
      const standard=defaultView && !args.legend;
      if(standard && cache?.overview?.length===result.nodes.length*2){
        result.positions=cache.overview.slice();
      }else{
        layout(result,args.legend);
        if(standard && cache){
          cache.overview=result.positions.slice();
          cache.save('overview',cache.overview);
        }
      }
    }
    const buffers=Object.values(op==='filter' ? result.items||{} : result).filter(ArrayBuffer.isView).map(v=>v.buffer);
    if(result.papers)buffers.push(result.papers.buffer);
    self.postMessage({id,result},buffers);
  }catch(error){self.postMessage({id,error:error.message});}
};
