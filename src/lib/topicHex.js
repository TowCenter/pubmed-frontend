
import {colors} from './topicColors.js';
export function classify(papers, dictionary) {
  const groups = new Map();
  const lookup = new Map();
  for (const topic of dictionary.topics) {
    if (!groups.has(topic.group)) groups.set(topic.group, colors[groups.size]);
    for (const {term} of topic.accepted) {
      if (!lookup.has(term)) lookup.set(term, []);
      lookup.get(term).push(topic);
    }
  }
  const rows = papers.filter(p=>p.isActive!==false).map(p=>{
    const matches = new Set();
    for (const raw of (p.keywords||'').split(';')) {
      const term=raw.trim().toLowerCase().replace(/ﬂ/g,'fl').replace(/\s+/g,' ');
      for (const topic of lookup.get(term)||[]) matches.add(topic);
    }
    return {p,matches};
  });
  rows.groups = groups;
  rows.strict = dictionary.collection === "Creatine";
  return rows;
}

// Pointy-top axial coordinates. Round all three cube axes to find the nearest center.
function keyAt(x,y,r) {
  const a=(x/Math.sqrt(3)-y/3)/r, b=y*2/(3*r), c=-a-b;
  let q=Math.round(a),s=Math.round(b);
  const da=Math.abs(q-a),db=Math.abs(s-b),dc=Math.abs(Math.round(c)-c);
  if(da>db && da>dc) q=-s-Math.round(c);
  else if(db>dc) s=-q-Math.round(c);
  return [q,s];
}
export function binTopics(rows,xScale,yScale,margin,w,h,resolution=60) {
  const r=Math.max(4,Math.min(w,h)/resolution);
  const bins=new Map();
  for(const {p,matches} of rows) {
    const [q,s]=keyAt(margin.left+xScale(p.x),margin.top+yScale(p.y),r);
    const key=q+','+s;
    if(!bins.has(key)) bins.set(key,{x:r*Math.sqrt(3)*(q+s/2),y:1.5*r*s,n:0,matched:0,counts:new Map()});
    const cell=bins.get(key);
    cell.n++;
    if(matches.size) cell.matched++;
    for(const topic of matches) cell.counts.set(topic,(cell.counts.get(topic)||0)+1);
  }
  for(const cell of bins.values()){
    cell.rank=[...cell.counts].sort((a,b)=>b[1]-a[1]);
    const [first,second]=cell.rank;
    const clear = first && (!rows.strict || (first[1]>=3 && first[1]-(second?.[1]||0)>=2));
    cell.winner=cell.n>=5 && clear && first[1]!==second?.[1] ? first[0] : null;
    cell.status=cell.n<5?'Sparse':!first?'Unmatched':!cell.winner?(first[1]===second?.[1]?'Tied':'Weak lead'):cell.winner.name;
    cell.score=first?first[1]**2/cell.n:0;
  }
  return {bins,r,groups:rows.groups,at:(x,y)=>bins.get(keyAt(x,y,r).join(',')),
    ranked:[...bins.values()].filter(b=>b.winner).sort((a,b)=>b.score-a.score)};
}
export function drawHex(ctx,grid,t,w,h,labels,hover) {
  ctx.save();
  ctx.translate(t.x,t.y);ctx.scale(t.k,t.k);
  const path=new Path2D();
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    path.lineTo(grid.r*Math.sin(a),grid.r*Math.cos(a));
  }
  path.closePath();
  for(const cell of grid.bins.values()){
    const x=t.applyX(cell.x),y=t.applyY(cell.y),pad=grid.r*t.k;
    if(x < -pad||x>w+pad||y < -pad||y>h+pad)continue;
    ctx.save();ctx.translate(cell.x,cell.y);
    ctx.fillStyle=cell.winner?grid.groups.get(cell.winner.group):'#a2adb6';
    ctx.globalAlpha=cell.winner?0.45+0.55*cell.rank[0][1]/cell.n:cell.n<5?0.23:0.62;
    ctx.fill(path);
    ctx.globalAlpha=1;ctx.strokeStyle=hover===cell?'#182633':'white';
    ctx.lineWidth=(hover===cell?2:0.7)/t.k;ctx.stroke(path);ctx.restore();
  }
  ctx.restore();
  if(!labels)return;
  ctx.save();ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.font='bold 13px system-ui';ctx.lineJoin='round';ctx.strokeStyle='white';ctx.lineWidth=4;ctx.fillStyle='#152a3a';
  const boxes=[[0,0,60,135],[w-250,0,w,54],[0,h-48,w,h]],used=new Set();
  for(const b of grid.ranked){
    const name=b.winner.name;
    if(used.has(name)||b.rank[0][1]<3)continue;
    const x=t.applyX(b.x),y=t.applyY(b.y),half=ctx.measureText(name).width/2+5;
    if(x-half<0||x+half>w||y<12||y>h-12)continue;
    if(boxes.some(([l,u,r,d])=>x+half>l&&x-half<r&&y+13>u&&y-13<d))continue;
    boxes.push([x-half,y-13,x+half,y+13]);used.add(name);
    ctx.strokeText(name,x,y);ctx.fillText(name,x,y);
  }
  ctx.restore();
}
