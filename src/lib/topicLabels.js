// Keep the labels attached to the original article coordinates, even when the
// chart rescales after a filter. A removed anchor cannot label an empty area.
export function anchorTopics(topics, papers) {
  const points = new Map(papers.map(d => [String(d.pmid), d]));
  return topics.filter(d => points.has(d.pmid))
    .map(d => ({...d, point: points.get(d.pmid)}))
    .sort((a,b) => a.level - b.level || b.score - a.score);
}

export function drawTopics(ctx, topics, transform, projectX, projectY, w, h) {
  const thresholds = [0.5, 1.65, 3.3, 6.5];
  const boxes = [[0,0,62,136],[0,h-58,245,h],[w-180,0,w,54]];
  const used = new Set();
  ctx.save();
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(255,255,255,.97)";
  for (const {level, label, point} of topics) {
    if (transform.k < thresholds[level] || used.has(label)) continue;
    const x = transform.applyX(projectX(point.x));
    const y = transform.applyY(projectY(point.y));
    if (x < 0 || x > w || y < 14 || y > h-14) continue;
    const size = [16,14,13,12][level];
    ctx.font = (level < 2 ? '700 ' : '600 ') + size + 'px system-ui';
    const title = label[0].toUpperCase() + label.slice(1);
    const half = ctx.measureText(title).width/2 + 6;
    if (x-half < 0 || x+half > w) continue;
    const pad = transform.k < 1.65 ? 24 : 12;
    if (boxes.some(([l,t,r,b]) => x+half+pad>l && x-half-pad<r && y+pad>t && y-pad<b)) continue;
    boxes.push([x-half,y-size/2-3,x+half,y+size/2+3]);
    used.add(label);
    ctx.globalAlpha = level ? Math.min(1,(transform.k/thresholds[level]-1)*5) : 1;
    ctx.lineWidth = 4;
    ctx.fillStyle = ['#112f48','#115450','#75431c','#653961'][level];
    ctx.strokeText(title,x,y);
    ctx.fillText(title,x,y);
  }
  ctx.restore();
}

export function drawSemanticLabels(ctx, labels, transform, width, height, x, y, isVisible){
    const k=transform.k;
    const thresholds=[1,1.55,3,5.8];
    const boxes=[[width-190,height-72,width,height]];
    const used=new Set();
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.lineJoin='round';
    ctx.strokeStyle='#faf9f5';
    ctx.fillStyle='#242322';
    for(const {level,label,point} of labels){
      if(k<thresholds[level])break;
      if(!isVisible(point))continue;
      if(used.has(label))continue;
      const u=transform.applyX(x(point)),v=transform.applyY(y(point));
      if(u<0 || u>width || v<0 || v>height)continue;
      const size=Math.max(11,Math.min(18,Math.round(Math.min(width,height)/50)+1)-2*level);
      ctx.font='700 '+size+'px Arial, sans-serif';
      const title=label[0].toUpperCase()+label.slice(1);
      const half=ctx.measureText(title).width/2+7, high=size*.7;
      const left=u-half,right=u+half,top=v-high,bottom=v+high;
      if(left<4 || right>width-4 || top<4 || bottom>height-4)continue;
      const gap=k<1.55?18:10;
      if(boxes.some(([l,t,r,b])=>left<r+gap && right>l-gap && top<b+gap && bottom>t-gap))continue;
      boxes.push([left,top,right,bottom]);
      used.add(label);
      ctx.globalAlpha=(level?Math.min(1,6*(k/thresholds[level]-1)):1);
      ctx.lineWidth=3.5;
      ctx.strokeText(title,u,v);
      ctx.fillText(title,u,v);
    }
    ctx.globalAlpha=1;
  }
