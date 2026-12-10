import {quadtree} from 'd3-quadtree';

// Use the same fitted coordinates as the canvas. Zoom changes the pointer
// transform and hit radius, not the node locations in this index.
export function networkIndex(nodes,x,y,visible) {
  const tree=quadtree().x(i=>x(nodes[i])).y(i=>y(nodes[i]));
  const indices=[];
  for(let i=0;i<nodes.length;i++)if(visible(nodes[i]))indices.push(i);
  tree.addAll(indices);
  function nearest(mx,my,padding,radius,maxRadius){
    let best=-1,distance=(maxRadius+padding)**2;
    const first=tree.find(mx,my,maxRadius+padding);
    if(first===undefined)return null;
    function check(i){
      const n=nodes[i],d=(x(n)-mx)**2+(y(n)-my)**2;
      if(d>distance || (d===distance && i>=best))return;
      if(d<(radius(n)+padding)**2){best=i;distance=d;}
    }
    // The nearest center might belong to a smaller circle that misses.
    // Visit larger overlapping candidates and preserve original tie order.
    check(first);
    tree.visit((cell,left,top,right,bottom)=>{
      const dx=Math.max(left-mx,0,mx-right),dy=Math.max(top-my,0,my-bottom);
      if(dx*dx+dy*dy>distance)return true;
      if(!cell.length)do{check(cell.data);}while((cell=cell.next));
      return false;
    });
    return best<0?null:nodes[best];
  }
  return {nearest};
}
