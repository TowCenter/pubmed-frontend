import {connectionRadius,overviewRadius} from './overview.js';

// Express the last painted screen positions in the new camera's layout units.
// A second filter can interrupt an animation at its current visible frame.
export function networkMotion(old,next) {
  const delta=new Float32Array(next.view.nodes.length*3);
  const before=old.view.focus?connectionRadius:overviewRadius;
  const after=next.view.focus?connectionRadius:overviewRadius;
  const prior=old.motion;
  let moved=false;
  for(const n of next.view.nodes){
    if(!next.show[n.label])continue;
    const i=n.slot*3, prev=old.view.byId.get(n.id);
    const radius=after(n)*next.sizes[n.label];
    if(!prev || !old.show[n.label]){
      delta[i+2]=-radius;
    }else{
      const j=prev.slot*3;
      const x=prev.x+(prior?prior.delta[j]*prior.left:0);
      const y=prev.y+(prior?prior.delta[j+1]*prior.left:0);
      const r=before(prev)*old.sizes[n.label]+(prior?prior.delta[j+2]*prior.left:0);
      delta[i]=(x*old.k+old.x-next.x)/next.k-n.x;
      delta[i+1]=(y*old.k+old.y-next.y)/next.k-n.y;
      delta[i+2]=r*old.radiusScale/next.radiusScale-radius;
    }
    if(Math.abs(delta[i])+Math.abs(delta[i+1])+Math.abs(delta[i+2])>.001)moved=true;
  }
  return moved?{delta,left:1,start:null}:null;
}
