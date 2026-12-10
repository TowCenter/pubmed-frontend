// Keep the mental map stable when refreshing the same dataset. Index each
// placed circle by its bounding cells, so only nearby circles need checking.
export function refreshLayout(nodes,links,previous,radius) {
 const prior=new Map(previous.map(n=>[n.id,n]));
 const neighbors=new Map(nodes.map(n=>[n.id,[]]));
 for(const l of links){
  neighbors.get(l.source).push(l.target);
  neighbors.get(l.target).push(l.source);
 }
 const placed=new Map(),grid=new Map();
 function cells(x,y,r,visit){
  for(let u=Math.floor((x-r)/48);u<=Math.floor((x+r)/48);u++)
   for(let v=Math.floor((y-r)/48);v<=Math.floor((y+r)/48);v++)
    if(!visit(u+','+v))return false;
  return true;
 }
 function place(n,x,y){
  x=Math.round(x*10)/10;y=Math.round(y*10)/10;
  const r=radius(n)+1;
  if(!cells(x,y,r,k=>{
    for(const p of grid.get(k)||[])if((x-p.x)**2+(y-p.y)**2<(r+p.r)**2)return false;
    return true;
  }))return false;
  n.x=x;n.y=y;
  const p={x,y,r};
  placed.set(n.id,p);
  cells(x,y,r,k=>{if(!grid.has(k))grid.set(k,[]);grid.get(k).push(p);return true;});
  return true;
 }
 const ordered=[...nodes].sort((a,b)=>b.degree-a.degree||a.id.localeCompare(b.id));
 for(const n of ordered){
  const old=prior.get(n.id);
  if(old&&Number.isFinite(old.x)&&Number.isFinite(old.y))place(n,old.x,old.y);
 }
 console.log('Reused',placed.size,'of',nodes.length,'core positions');
 for(const n of ordered){
  if(placed.has(n.id))continue;
  const peers=neighbors.get(n.id).map(id=>placed.get(id)).filter(Boolean);
  const center=prior.get(n.id)||peers[0]||{x:0,y:0};
  for(let i=0;;i++){
   const dist=12*Math.sqrt(i),angle=i*2.399963229728653;
   if(place(n,center.x+dist*Math.cos(angle),center.y+dist*Math.sin(angle)))break;
  }
 }
}
