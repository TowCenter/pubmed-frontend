// Radius encodes entity type. Within each band, nearby angles reduce line
// crossings. Angles and individual rows have no quantitative meaning.
export function organizationRings(root,byId,neighbors,byStep=false){
  root.x=root.y=0;
  const bands=[[],[],[],[],[]];
  const direct=neighbors.get(root.id)||new Set();
  const sharedPapers=new Set();
  if(!byStep)for(const id of direct){
    if(byId.get(id)?.label!=='Author')continue;
    for(const peer of neighbors.get(id)||[])if(byId.get(peer)?.label==='Paper')sharedPapers.add(peer);
  }
  for(const n of byId.values()){
    if(n===root)continue;
    if(byStep){
      (bands[n.step-1]??=[]).push(n);
      continue;
    }
    const collaborator=n.label==='Author' && !direct.has(n.id) &&
      [...(neighbors.get(n.id)||[])].some(id=>sharedPapers.has(id));
    bands[n.label==='Author' && n.step===3?3:collaborator?2:n.label==='Author'?0:n.label==='Paper'?1:4].push(n);
  }
  const gap=30,tau=2*Math.PI,angles=new Map();
  const spacing=Math.max(80,Math.sqrt(byId.size)*3);
  let radius=spacing;
  const names=[];
  const compare=(a,b)=>typeof a.id==='number'?a.id-b.id:a.id.localeCompare(b.id);
  for(const [index,band] of bands.entries()){
    if(!band.length)continue;
    if(byStep){
      const types=new Set(band.map(n=>n.label));
      const labels=[];
      if(types.has('Author'))labels.push(root.label==='Author'?'Authors':index===0?'Authors':index===2?'Co-authors':index===4?'Further co-authors':'Authors');
      if(types.has('Paper'))labels.push('Papers');
      if(types.has('Org'))labels.push('Organizations');
      names.push(labels.join(' + '));
    }else names.push(['Authors','Papers','Co-authors','Third-degree co-authors','Other organizations'][index]);
    // Group authors by their most connected secondary organization. Place
    // papers and organizations near the circular mean of their authors.
    const bearings=new Map();
    for(const n of band){
      let anchor=null,x=0,y=0;
      for(const id of neighbors.get(n.id)||[]){
        if(id===root.id)continue;
        const peer=byId.get(id);
        if(index===0 && peer.label==='Org' && (!anchor || peer.degree>anchor.degree ||
          (peer.degree===anchor.degree && compare(peer,anchor)<0)))anchor=peer;
        if(angles.has(id) && (byStep||peer.label==='Author'||peer.label==='Paper'&&index>=2)){
          x+=Math.cos(angles.get(id));y+=Math.sin(angles.get(id));
        }
      }
      bearings.set(n,index===0 ? String(anchor?.id??'') : (Math.atan2(y,x)+tau)%tau);
    }
    band.sort((a,b)=>(index===0 ? bearings.get(a).localeCompare(bearings.get(b)) :
      bearings.get(a)-bearings.get(b)) || compare(a,b));
    // A row's chord length must clear the node diameter. Spread surplus
    // space across all rows instead of leaving a nearly empty final ring.
    const rows=[];
    let capacity=0;
    while(capacity<band.length){
      const slots=Math.floor(Math.PI/Math.asin(gap/(2*radius)));
      rows.push({radius,slots});capacity+=slots;radius+=gap;
    }
    let remaining=band.length;
    const positions=[];
    for(const row of rows){
      const count=Math.round(remaining*row.slots/capacity);
      remaining-=count;capacity-=row.slots;
      for(let i=0;i<count;i++)positions.push({angle:tau*(i+.5)/count,r:row.radius});
    }
    positions.sort((a,b)=>a.angle-b.angle);
    // Rotate the band as a unit to align it with previously placed peers.
    let x=0,y=0;
    if(index)band.forEach((n,i)=>{
      const delta=bearings.get(n)-positions[i].angle;
      x+=Math.cos(delta);y+=Math.sin(delta);
    });
    const rotation=Math.atan2(y,x);
    band.forEach((n,i)=>{
      const {angle,r}=positions[i],a=angle+rotation;
      n.x=r*Math.cos(a);n.y=r*Math.sin(a);
      angles.set(n.id,a);
    });
    radius+=spacing-gap;
  }
  return {extent:radius-spacing,names};
}
