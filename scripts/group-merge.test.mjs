import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeDraft} from '../src/v2/groupMerge.js';

const a={id:'merge:er-a',label:'Org',name:'A',members:['o:A','o:shared'],priorIds:['merge:er-old']};
const b={id:'merge:b',label:'Org',name:'B',members:['o:B','o:shared'],absorbedSuggestions:['merge:er-b']};
test('group merge retains unique source names and inherited exclusions',()=>{
  const draft=mergeDraft([a,b]);
  assert.deepEqual(draft.members,['o:A','o:shared','o:B']);
  assert.deepEqual(draft.absorbedSuggestions,['merge:er-a','merge:er-old','merge:er-b']);
  assert.deepEqual(draft.replacedGroups,['merge:b']);
  assert.equal(a.members.length,2);
});
test('group merge rejects mixed types and duplicate selections',()=>{
  assert.throws(()=>mergeDraft([a,{...b,label:'Author'}]));
  assert.throws(()=>mergeDraft([b,b]));
});

import {combinedEntries,matchesEntry} from '../src/v2/entityCatalog.js';
test('Combined Nodes includes ungrouped dropdown items and searches email and registry aliases',()=>{
  const authors={items:['A'],aliases:new Map()};
  const orgs={items:['A','B'],aliases:new Map([['A',['registry alias']],['B',['contact@juul.example']]])};
  const entries=combinedEntries([{...a,memberNames:['A','shared']}],authors,orgs,
    new Set(['a:A','o:A','o:B','o:shared']));
  assert.equal(entries.length,3);
  assert.deepEqual(entries.filter(e=>matchesEntry(e,'juul',authors,orgs)).map(e=>e.name),['B']);
  assert.ok(matchesEntry(entries[0],'registry',authors,orgs));
  const merged=mergeDraft(entries.slice(0,2));
  assert.deepEqual(merged.members,['o:A','o:shared','o:B']);
  assert.deepEqual(merged.replacedGroups,[]);
});
