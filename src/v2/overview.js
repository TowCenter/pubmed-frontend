// Circle area is proportional to distinct neighbors at a common legend scale.
export const connectionRadius=n=>1.65*Math.sqrt(Math.max(1,n.degree));
export const overviewRadius=n=>connectionRadius(n)*.44;
// The same reference coordinates are used for every filter combination.
export function overview(nodes){
  return [...nodes].sort((a,b)=>b.degree-a.degree || a.id.localeCompare(b.id));
}

// Resolve browser-only combines and splits against the reference dataset.
// If there is no saved position, use the mean of directly linked neighbors.
export function positionNetwork(graph,layout){
  const missing=new Map(),placed=new Map();
  for(const n of graph.nodes){
    const point=layout[n.id];
    if(point){
      [n.x,n.y]=point;
      placed.set(n.id,n);
    }else missing.set(n.id,{node:n,x:0,y:0,count:0});
  }
  if(!missing.size)return graph;
  function add(id,peer){
    const sum=missing.get(id),other=placed.get(peer);
    if(!sum || !other)return;
    sum.x+=other.x;sum.y+=other.y;sum.count++;
  }
  for(const {source,target} of graph.links){add(source,target);add(target,source);}
  for(const {node,x,y,count} of missing.values()){
    if(count){node.x=x/count;node.y=y/count;}
    else if(!Number.isFinite(node.x+node.y)){node.x=0;node.y=0;}
  }
  return graph;
}
