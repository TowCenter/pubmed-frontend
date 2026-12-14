import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveOrganizations, organizationCatalog, organizationOptions} from '../src/v2/organizations.js';
import {expandShared} from '../src/v2/organizationVariants.js';
import {buildCatalog} from '../src/v2/network.js';
import {indexDisclosures} from '../src/v2/authorEvidence.js';

test('a shared source belongs to both resolved organizations across the map, graph and disclosures',()=>{
  const raw='Alpha University, Beta University';
  const papers=[{pmid:'1',orgs:[raw]}];
  const source={teams:{1:[['A',[raw]]]},affiliations:{1:[['A',raw]]},points:{},citations:{}};
  const funding={papers:new Map([[raw,new Set(['1'])]])};
  const groups=['Alpha University','Beta University'].map(name=>({
    id:'merge:'+name,name,label:'Org',memberNames:[name,raw],members:['o:'+name,'o:'+raw]
  }));
  const result=resolveOrganizations([],groups,new Set(),[raw],source.affiliations,funding);
  const expected=groups.map(g=>g.name);
  assert.deepEqual(result.shared.get(raw),expected);
  const options=organizationOptions({funding},result.canonical,result.shared);
  const picker=organizationCatalog(papers,source.affiliations,options.funding,result);
  assert.deepEqual(picker.items,expected);
  for(const name of expected) assert.deepEqual([...picker.papers.get(name)],['1']);
  const expanded=expandShared(source,result.groups,result.shared);
  const {graph}=buildCatalog(papers,expanded.source,expanded.groups,options);
  assert.deepEqual(graph.nodes.filter(n=>n.label==='Org').map(n=>n.name).sort(),expected);
  for(const rel of ['DISCLOSED_COI','funding','AFFILIATED_WITH'])assert.equal(graph.links.filter(l=>l.rel===rel).length,2);
  const evidence=indexDisclosures([{author:'A',pmid:'1',organizations:raw}],new Map(),result.canonical,source.teams,result.shared);
  assert.deepEqual([...evidence.byOrg.keys()],expected);
});

test('university addresses resolve to each named institution and preserve splits',()=>{
  const address='Department of Science, Alpha University, Beta University, USA';
  const affiliations={1:[['A',address]],2:[['B','Alpha University, USA']]};
  const resolve=excluded=>resolveOrganizations([],[],excluded,[],affiliations,{papers:new Map()});
  const result=resolve(new Set());
  assert.deepEqual(result.shared.get(address),['Alpha University','Beta University']);
  assert.equal(resolve(new Set(result.groups.map(group=>group.id))).groups.length,0);
});
