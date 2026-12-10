import {packNodes} from './packNodes.js';
import {connectionRadius} from './overview.js';
import {forceSimulation,forceLink,forceManyBody,forceCollide,forceX,forceY} from 'd3-force';

// Run in the network worker. Question changes only alter emphasis.
export function focusForce(cache){
  const recent=cache?.recent instanceof Map?cache.recent:new Map();
  const same=(a,b)=>a.length===b.length && a.every((id,i)=>id===b[i]);
  return (ids,edges,root,source,target)=>{
    const previous=recent.get(root);
    if(previous && same(ids,previous.ids) && same(edges,previous.edges) &&
       previous.xy.length===ids.length*2 && previous.xy.every(Number.isFinite)){
      recent.delete(root);recent.set(root,previous);
      return previous.xy.slice();
    }
    const nodes=ids.map(id=>id===root?{id,fx:0,fy:0}:{id});
    const byId=new Map(nodes.map(n=>[n.id,n]));
    for(const n of nodes)n.degree=0;
    for(const e of edges){
      byId.get(source[e]).degree++;
      byId.get(target[e]).degree++;
    }
    const links=edges.map(e=>({source:source[e],target:target[e]}));
    const ticks=nodes.length<300?145:nodes.length<1500?85:nodes.length<6000?45:22;
    const simulation=forceSimulation(nodes).stop()
      .alphaDecay(1-Math.pow(.002,1/ticks))
      .force('links',forceLink(links).id(n=>n.id).distance(65).strength(l=>
        (l.source.id===root || l.target.id===root) ? .065 : .48))
      .force('repulsion',forceManyBody().strength(-110).theta(1.05).distanceMax(450))
      .force('x',forceX(0).strength(.025))
      .force('y',forceY(0).strength(.025))
      .force('collision',forceCollide(n=>Math.max(8,2*connectionRadius(n)+2)).iterations(2));
    simulation.tick(ticks);
    packNodes(nodes,true,byId.get(root));
    const xy=new Float64Array(nodes.length*2);
    nodes.forEach((n,i)=>{xy[i*2]=n.x;xy[i*2+1]=n.y;});
    recent.delete(root);
    recent.set(root,{ids:Uint32Array.from(ids),edges:Uint32Array.from(edges),xy});
    let bytes=0;
    for(const v of recent.values())bytes+=v.ids.byteLength+v.edges.byteLength+v.xy.byteLength;
    while(recent.size>12 || bytes>8*1024*1024){
      const first=recent.keys().next().value,v=recent.get(first);
      bytes-=v.ids.byteLength+v.edges.byteLength+v.xy.byteLength;
      recent.delete(first);
    }
    cache?.save('focus',recent);
    return xy.slice();
  };
}
