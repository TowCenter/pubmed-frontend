export const baseColors={Author:'#80b5df',Policy:'#148266',Paper:'#8844ad',Org:'#de5a35'};
export function degreeColor(label,degree,shades){
  const hex=baseColors[label];
  const amount=degree===0?0:degree===1?0.1:shades[Math.min(3,degree)]/100;
  return '#'+hex.slice(1).match(/../g).map(pair=>{
    const value=parseInt(pair,16);
    return Math.round(value+(255-value)*amount).toString(16).padStart(2,'0');
  }).join('');
}

// Shortest path over visible edges, including both sides of shared papers.
export function distances(roots,neighbors){
  const steps=new Map(),queue=[...roots];
  for(const id of queue)steps.set(id,0);
  for(const id of queue)for(const peer of neighbors.get(id)||[]){
    if(steps.has(peer))continue;
    steps.set(peer,steps.get(id)+1);
    queue.push(peer);
  }
  return steps;
}
