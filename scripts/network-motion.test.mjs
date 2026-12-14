import test from 'node:test';
import assert from 'node:assert/strict';
import {networkMotion} from '../src/v2/networkMotion.js';
import {connectionRadius} from '../src/v2/overview.js';

function frame(x,k,size){
  const n={slot:0,id:'a',label:'Author',x,y:10,degree:4};
  return {view:{focus:true,nodes:[n],byId:new Map([[n.id,n]])},k,x:3*k,y:5*k,
    show:{Author:true},sizes:{Author:size},radiusScale:k};
}
test('interrupted motion preserves screen position and radius across camera changes',()=>{
  const a=frame(8,1,1),b=frame(20,2,2),c=frame(4,3,1);
  b.motion=networkMotion(a,b);
  b.motion.left=.5;
  const {delta}=networkMotion(b,c);
  assert.ok(Math.abs((4+delta[0])*3+9-(11+46)/2)<.001);
  assert.ok(Math.abs((10+delta[1])*3+15-(15+30)/2)<.001);
  const r=connectionRadius(c.view.nodes[0]);
  assert.ok(Math.abs((r+delta[2])*3-r*2.5)<.001);
});
test('unchanged layouts stay still and reappearing nodes grow in place',()=>{
  const a=frame(5,1,1),b=frame(5,1,1);
  assert.equal(networkMotion(a,b),null);
  a.show.Author=false;
  const {delta}=networkMotion(a,b);
  assert.equal(delta[0],0);
  assert.ok(Math.abs(delta[2]+connectionRadius(b.view.nodes[0]))<.001);
});
