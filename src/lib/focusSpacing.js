// Work on the local layout copies only. Compress distant outliers, then move
// crowded points to the closest free spot along a golden-angle spiral.
export function spaceFocus(nodes, selected) {
  if (!nodes.length) return;
  const ordered = [...nodes].sort((a,b)=>Number(selected.has(b.id))-Number(selected.has(a.id)) ||
    (b.degree||0)-(a.degree||0));
  const step=28, span=step*Math.sqrt(nodes.length)*0.75;
  function axis(key){
    const values=nodes.map(n=>n[key]||0).sort((a,b)=>a-b);
    const center=values[Math.floor(values.length/2)];
    const scale=Math.max(1,values[Math.floor(values.length*.9)]-values[Math.floor(values.length*.1)]);
    return v=>span*Math.tanh(((v||0)-center)*2/scale);
  }
  const X=axis('x'),Y=axis('y'),cells=new Map();
  const key=(i,j)=>i*1000000+j;
  for(const n of ordered){
    const x=X(n.x),y=Y(n.y);
    for(let k=0;;k++){
      const a=k*2.399963229728653, r=k?step*Math.sqrt(k):0;
      const u=x+r*Math.cos(a),v=y+r*Math.sin(a);
      const i=Math.floor(u/step),j=Math.floor(v/step);
      let free=true;
      for(let dx=-1;dx<=1&&free;dx++)for(let dy=-1;dy<=1&&free;dy++){
        const bucket=cells.get(key(i+dx,j+dy));
        if(bucket?.some(p=>(p.x-u)**2+(p.y-v)**2<step**2))free=false;
      }
      if(!free)continue;
      n.x=u;n.y=v;
      const slot=key(i,j);
      if(!cells.has(slot))cells.set(slot,[]);
      cells.get(slot).push(n);
      break;
    }
  }
}

export function focusRadius(size,baseScale,zoom){
  // Radius never exceeds 11 layout units, including while zooming out.
  return Math.min(size/Math.sqrt(zoom),Math.min(11,size*1.45)*baseScale);
}
