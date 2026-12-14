import test from 'node:test';
import assert from 'node:assert/strict';
import {networkIndex} from '../src/lib/networkIndex.js';

const build = nodes => networkIndex(nodes, n => n.x, n => n.y, n => !n.hidden);
const radius = n => n.r;

test('overlapping nodes preserve input order and skip hidden nodes', () => {
  const nodes = [{x:0,y:0,r:2,hidden:true}, {x:1,y:0,r:2}, {x:1,y:0,r:2}];
  assert.equal(build(nodes).nearest(0,0,0,radius,2), nodes[1]);
  assert.equal(build([]).nearest(0,0,3,radius,2), null);
});

test('larger circles can win when the nearest center misses at higher zoom', () => {
  const nodes = [{x:2,y:0,r:1}, {x:4,y:0,r:5}];
  const index = build(nodes);
  assert.equal(index.nearest(0,0,3,radius,5), nodes[0]);
  assert.equal(index.nearest(0,0,0.3,radius,5), nodes[1]);
  assert.equal(index.nearest(10,0,0.3,radius,5), null);
});
