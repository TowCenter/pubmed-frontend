import assert from 'node:assert/strict';
import test from 'node:test';
import {resolveOrganizations,organizationOptions} from '../src/v2/organizations.js';
import {typeIndex,prepare} from '../src/v2/explore.js';
import {buildCatalog} from '../src/v2/network.js';
import {createSnapshot,createEngine} from '../src/v2/networkEngine.js';

test('industry source names converge across roles without counting a PMID twice',()=>{
  const raw='Department A, Altria Client Services LLC, Richmond, VA.';
  const funding={papers:new Map([['Altria Client Services Inc',new Set(['1'])],['Altria Client Services LLC',new Set(['1'])]])};
  const data={affiliations:{1:[['A',raw]]},points:{},teams:{1:[['A',['Altria Client Services','Altria']]]}};
  const resolve=excluded=>resolveOrganizations([],[],excluded,['Altria Client Services','Altria'],data.affiliations,funding);
  const r=resolve(new Set());
  const group=r.groups.find(g=>g.name==='Altria Client Services');
  assert.equal(group.members.length,4);
  assert.ok(!r.canonical.has('Altria'));
  assert.ok(!resolve(new Set([group.id])).canonical.has(raw));
  const options=organizationOptions({funding},r.canonical);
  const papers=[{pmid:'1',journal:'J'}];
  const c=buildCatalog(papers,data,r.groups,options);
  const {types}=prepare(c.graph,typeIndex([],options,r.companies));
  const snap=createSnapshot(c,types,papers).data;
  const engine=createEngine(snap);
  engine.filter({groups:[],enabled:new Set(['DISCLOSED_COI','AFFILIATED_WITH','funding']),question:'orgLinks'});
  engine.select({people:[],orgs:[],pmids:[]});
  const result=engine.rank({tab:'Org',metric:'funding',term:'',size:8,page:0});
  assert.equal(result.total,1);
  assert.equal(result.rows[0].count,1);
  assert.equal(snap.aliases.get(result.rows[0].i).length,4);
  assert.deepEqual(types.get(group.id),['company']);
});
test('registry extension skips ambiguous aliases and email-only mentions',()=>{
  const r=resolveOrganizations([['North Inc.','North','1',[]],['East Inc.','East','2',[]],['East Inc','East','3',[]]],[],new Set(),['NORTH INC','EAST INC'],{1:[['A','Other Co, email@juul.com']]},{papers:new Map()});
  assert.equal(r.canonical.get('NORTH INC'),'North');
  assert.equal(r.canonical.has('EAST INC'),false);
  assert.equal(r.companies.size,0);
});

test('AlzChem family replaces overlapping suggestions without absorbing boards or unrelated email matches',()=>{
  const names=['AlzChem','AlzChem LLC','AlzChem (Tostberg, GmbH)','AlzChem Trostberg GmbH',
    'Alzchem Group AG','Alzchem GmbH, 83308 Trostberg, Germany','Creapure®—Alzchem Group AG',
    'Creavitalis®–Alzchem Group AG','AlzChem (Germany)'];
  const separate=['AlzChem Scientific Advisory Board','SKW Trostberg/Degussa AG (now Alzchem)','Other company, info@alzchem.com'];
  const groups=[names.slice(0,2), names.slice(0,4)].map((memberNames,i)=>({
    id:'merge:er-'+i,name:names[i],label:'Org',memberNames,members:memberNames.map(n=>'o:'+n)
  }));
  const result=resolveOrganizations([],groups,new Set(),names,{1:separate.map(n=>['A',n])},{papers:new Map()});
  assert.equal(result.groups.length,1);
  for(const n of names)assert.equal(result.canonical.get(n),'AlzChem');
  for(const n of separate)assert.ok(!result.canonical.has(n));
  assert.equal(result.shared.size,0);
});

test('saved Alzchem group receives address variants and respects removed names',()=>{
  const address='AlzChem AG, Germany.';
  const street='AlzChem Trostberg GmbH, Dr.-Albert-Frank-Str. 32, 83308 Trostberg, Germany.';
  const saved={id:'merge:custom',label:'Org',name:'Alzchem',memberNames:['AlzChem','AlzChem LLC'],members:['o:AlzChem','o:AlzChem LLC']};
  const resolve=groups=>resolveOrganizations([[street,'AlzChem (Germany)','ror',[]]],groups,new Set(),
    ['AlzChem',address],{1:[['A',street]]},{papers:new Map()});
  const result=resolve([saved]);
  assert.equal(result.groups.length,1);
  assert.equal(result.groups[0].id,saved.id);
  assert.equal(result.groups[0].members.length,4);
  assert.equal(result.canonical.get(address),'Alzchem');
  assert.equal(result.canonical.get(street),'Alzchem');
  assert.equal(saved.members.length,2);
  assert.notEqual(resolve([{...saved,droppedMembers:['o:'+street]}]).canonical.get(street),'Alzchem');
  const separate={...saved,id:'merge:other',name:'AlzChem AG',members:['o:AlzChem AG'],memberNames:['AlzChem AG']};
  assert.notEqual(resolve([saved,separate]).canonical.get(address),'Alzchem');
});
