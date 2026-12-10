import {packNodes} from './packNodes.js';
import {connectionRadius,overviewRadius} from './overview.js';

// Retain the force layout's relative positions, then close holes in the subset.
export function reflow(result,data,seed,legend){
  const {nodes,degrees,roots,positions}=result;
  const focus=roots.length>0,radius=focus?connectionRadius:overviewRadius;
  const visible=id=>!legend || legend.show[data.labels[id]];
  if(legend && !Object.values(legend.show).every(Boolean)){
    const counts=new Uint32Array(data.labels.length),pairs=new Set();
    for(const e of result.links){
      const a=data.source[e],b=data.target[e];
      if(!visible(a)||!visible(b)||a===b)continue;
      const key=Math.min(a,b)*counts.length+Math.max(a,b);
      if(pairs.has(key))continue;
      pairs.add(key);counts[a]++;counts[b]++;
    }
    for(let i=0;i<nodes.length;i++)degrees[i]=counts[nodes[i]];
  }
  const dots=[],out=new Float64Array(nodes.length*2);
  let root=null,x=0,y=0,area=0;
  for(let i=0;i<nodes.length;i++){
    const id=nodes[i];
    if(!visible(id))continue;
    const j=positions?i:id,xy=positions||seed;
    const dot={i,x:xy[2*j],y:xy[2*j+1],degree:degrees[i]};
    dot.layoutRadius=radius(dot)*(legend?.sizes?.[data.labels[id]]??1);
    if(roots.length===1 && id===roots[0])root=dot;
    dots.push(dot);x+=dot.x;y+=dot.y;area+=(dot.layoutRadius+(focus?1.5:.25))**2;
  }
  if(dots.length){
    x=root?.x??x/dots.length;y=root?.y??y/dots.length;
    let spread=0;
    for(const d of dots)spread+=(d.x-x)**2+(d.y-y)**2;
    const scale=Math.min(1,Math.sqrt(area*dots.length/Math.max(1,spread))*(focus?2.4:1.65));
    for(const d of dots){d.x=(d.x-x)*scale;d.y=(d.y-y)*scale;}
    shortenLinks(dots,root,result,data,focus);
    packNodes(dots,focus,root);
    for(const d of dots){out[2*d.i]=d.x;out[2*d.i+1]=d.y;}
  }
  result.positions=out;
}

// Relax long visible links before collision packing. Low-degree neighbors
// move most, so a widely shared institution cannot pull entire teams together.
function shortenLinks(dots,root,result,data,focus){
  if(!result.links.length || dots.length<2)return;
  const local=new Int32Array(data.labels.length).fill(-1);
  dots.forEach((d,i)=>{local[result.nodes[d.i]]=i;});
  const dx=new Float64Array(dots.length),dy=new Float64Array(dots.length);
  const weight=new Float64Array(dots.length);
  const passes=result.links.length>100000?3:6;
  for(let pass=0;pass<passes;pass++){
    dx.fill(0);dy.fill(0);weight.fill(0);
    for(const e of result.links){
      const i=local[data.source[e]],j=local[data.target[e]];
      if(i<0 || j<0 || i===j)continue;
      const a=dots[i],b=dots[j],x=b.x-a.x,y=b.y-a.y;
      const distance=Math.sqrt(x*x+y*y);
      const ideal=a.layoutRadius+b.layoutRadius+(focus?9:2.5);
      if(distance<=ideal)continue;
      const pull=(distance-ideal)/distance;
      const wa=1/Math.sqrt(Math.max(1,b.degree)),wb=1/Math.sqrt(Math.max(1,a.degree));
      dx[i]+=x*pull*wa;dy[i]+=y*pull*wa;weight[i]+=wa;
      dx[j]-=x*pull*wb;dy[j]-=y*pull*wb;weight[j]+=wb;
    }
    for(let i=0;i<dots.length;i++){
      const d=dots[i];
      if(d===root || !weight[i])continue;
      const step=.34/(weight[i]*Math.pow(Math.max(1,d.degree),.25));
      d.x+=dx[i]*step;d.y+=dy[i]*step;
    }
  }
}

// Worker-local, bounded history. Compare actual topology, not just selection
// names: dates, question, search and legend changes may alter the layout.
export function incrementalReflow(data,seed){
  const recent=[];
  const same=(a,b)=>a.length===b.length && a.every((v,i)=>v===b[i]);
  return (result,legend)=>{
    const style=JSON.stringify(legend??null);
    const {nodes,links,roots}=result;
    const at=recent.findIndex(v=>v.style===style && same(v.roots,roots) &&
      same(v.nodes,nodes) && same(v.links,links));
    if(at>=0){
      const hit=recent.splice(at,1)[0];
      recent.unshift(hit);
      result.positions=hit.positions.slice();
      result.degrees=hit.degrees.slice();
      return;
    }
    const prev=recent[0];
    if(prev && prev.style===style && roots.length>1 && nodes.length<prev.nodes.length &&
        prev.roots.length && prev.roots.every(id=>roots.includes(id))){
      const slots=new Map();
      prev.nodes.forEach((id,i)=>slots.set(id,i));
      if(nodes.every(id=>slots.has(id))){
        result.positions=Float64Array.from({length:2*nodes.length},(_,i)=>
          prev.positions[2*slots.get(nodes[i>>1])+(i%2)]);
      }
    }
    reflow(result,data,seed,legend);
    const bytes=nodes.byteLength+links.byteLength+result.positions.byteLength+result.degrees.byteLength;
    const limit=8*1024*1024;
    if(bytes<=limit){
      recent.unshift({style,bytes,roots:roots.slice(),nodes:nodes.slice(),links:links.slice(),
        positions:result.positions.slice(),degrees:result.degrees.slice()});
      let used=0;
      for(let i=0;i<recent.length;i++){
        used+=recent[i].bytes;
        if(i>=8 || used>limit){recent.length=i;break;}
      }
    }
  };
}
