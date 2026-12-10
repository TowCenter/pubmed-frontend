import {connectionRadius,overviewRadius} from './overview.js';

// Pack in layout coordinates, using the displayed radius when provided.
export function packNodes(nodes,focus=false,root=null){
  const size=n=>n.layoutRadius ?? 2*(focus?connectionRadius:overviewRadius)(n);
  const cell=focus?16:5;
  // Hash collisions only add distance checks. Keep cell lists in typed arrays.
  const slots=2**Math.ceil(Math.log2(Math.max(16,nodes.length*4)));
  const grid=new Uint32Array(slots);
  const key=(i,j)=>(Math.imul(i,73856093)^Math.imul(j,19349663))&(slots-1);
  let entries=0,next=new Uint32Array(Math.max(128,nodes.length*6)),owners=new Uint32Array(next.length);
  const radii=new Float64Array(nodes.length),xs=new Float64Array(nodes.length),ys=new Float64Array(nodes.length);
  const cos=new Float64Array(1024),sin=new Float64Array(1024);
  for(let i=0;i<1024;i++){cos[i]=Math.cos(i*2.399963229728653);sin[i]=Math.sin(i*2.399963229728653);}
  const order=nodes.slice().sort((a,b)=>(b===root)-(a===root)||size(b)-size(a));
  const gap=focus?1.5:.25;
  function blocked(x,y,r){
    // In descending order the next circle is never larger than its
    // predecessor. Each stored footprint includes room for that next radius.
    for(let id=grid[key(Math.floor(x/cell),Math.floor(y/cell))];id;id=next[id]){
      const i=owners[id];
      if((xs[i]-x)**2+(ys[i]-y)**2<(radii[i]+r)**2)return i;
    }
    return -1;
  }
  for(let k=0;k<order.length;k++){
    const n=order[k],r=size(n)+gap;
    const x0=Number.isFinite(n.x)?n.x:0,y0=Number.isFinite(n.y)?n.y:0;
    let x=x0,y=y0,d=0;
    for(let i=1;;i++){
      const hit=blocked(x,y,r);
      if(hit<0)break;
      // Skip the entire occupied interior of a hub. Widen the search
      // gradually in dense regions, including coincident seed positions.
      d=Math.max(d*(focus?1.13:1.34)+r*.65,radii[hit]+r-Math.sqrt((xs[hit]-x0)**2+(ys[hit]-y0)**2)+.01);
      const angle=(k+i)&1023;
      x=x0+d*cos[angle];y=y0+d*sin[angle];
    }
    n.x=xs[k]=x;n.y=ys[k]=y;
    radii[k]=r;
    const reach=r+(order[k+1]?size(order[k+1])+gap:0);
    for(let i=Math.floor((x-reach)/cell);i<=Math.floor((x+reach)/cell);i++){
      for(let j=Math.floor((y-reach)/cell);j<=Math.floor((y+reach)/cell);j++){
        const id=key(i,j);
        if(++entries===next.length){
          const a=new Uint32Array(entries*2),b=new Uint32Array(entries*2);
          a.set(next);b.set(owners);next=a;owners=b;
        }
        next[entries]=grid[id];owners[entries]=k;grid[id]=entries;
      }
    }
  }
}
