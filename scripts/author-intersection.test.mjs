import test from 'node:test';
import assert from 'node:assert/strict';
import {authorIntersection} from '../src/lib/relationshipViews.js';

const nodes=new Map(),neighbors=new Map();
for(const [paper,authors] of [['paper1',['A','B','C']],['paper2',['A','D']],['paper3',['E','B'] ],['org1',['B','E']],['org2',['B','D']]]){
  nodes.set(paper,{label:paper.startsWith('org')?'Org':'Paper'});
  neighbors.set(paper,new Set(authors));
  for(const id of authors){
    nodes.set(id,{label:'Author'});
    if(!neighbors.has(id))neighbors.set(id,new Set());
    neighbors.get(id).add(paper);
  }
}
const select=(...ids)=>authorIntersection(ids,neighbors,nodes);
test('author and organization retain only the matching coauthor and bridge paper',()=>{
  assert.deepEqual(select('A','org1').visible,new Set(['A','B','org1','paper1']));
});
test('two organizations require the same author',()=>{
  assert.deepEqual(select('org1','org2').visible,new Set(['org1','org2','B']));
});
test('three constraints exclude one-sided matches',()=>{
  assert.deepEqual(select('A','org1','org2').shared,new Set(['B']));
});
test('two authors retain their shared coauthor and both papers',()=>{
  assert.deepEqual(select('A','E').visible,new Set(['A','E','B','paper1','paper3']));
});
test('a partial match between selected nodes is not an intersection',()=>{
  assert.equal(select('A','D','org1').hasMatch,false);
});
test('exclude papers written solely by two matching collaborators',()=>{
  const links=new Map([...neighbors].map(([id,ids])=>[id,new Set(ids)]));
  links.get('org1').add('D');
  links.get('D').add('org1');
  links.set('otherPaper',new Set(['B','D']));
  for(const author of ['B','D'])links.get(author).add('otherPaper');
  const lookup=new Map(nodes).set('otherPaper',{label:'Paper'});
  const {visible}=authorIntersection(['A','org1'],links,lookup);
  assert.deepEqual(visible,new Set(['A','org1','B','D','paper1','paper2']));
});
