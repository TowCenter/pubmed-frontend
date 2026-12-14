import test from 'node:test';
import assert from 'node:assert/strict';
import {statementParts,disclosureExcerpt} from '../src/v2/disclosureStatement.js';
const proof='She consulted for X and was an employee of JUUL Labs.';
const text='Disclosure. '+proof+' Another author received grants from Y.';
const entry={org:'JUUL',raw:'JUUL Labs',proof,reasons:['Employment']};
test('preserves original statement and scopes the highlights to the matching organization',()=>{
  const parts=statementParts(text,[entry],new Map());
  assert.equal(parts.map(p=>p.text).join(''),text);
  assert.deepEqual(parts.filter(p=>p.kind).map(p=>p.text),['JUUL Labs']);
});
test('does not infer a reason from a different statement or an unconfirmed record',()=>{
  for(const change of [{proof:'Another statement'},{reasons:[]}]){
    assert(!statementParts(text,[{...entry,...change}],new Map()).some(p=>p.kind==='reason'));
  }
});

import {indexDisclosures,matchingDisclosures} from '../src/v2/authorEvidence.js';
test('outlines the graph paper before proof loads and highlights only the organization',()=>{
  const teams={'39558006':[['Arielle Selya',['Juul Labs, Inc.','PinneyAssociates']]]};
  const orgs=new Map([['Juul Labs, Inc.','JUUL']]);
  const proof='AS provides consulting services on tobacco harm reduction to Juul Labs, Inc. (JLI) through PinneyAssociates.';
  const row={author:'Arielle Selya',pmid:'39558006',organizations:'Juul Labs, Inc.; PinneyAssociates',proof};
  for(const records of [[],[row]]){
    const index=indexDisclosures(records,new Map(),orgs,teams);
    const hits=matchingDisclosures(index,row.author,['JUUL'],new Set([row.pmid]));
    assert.deepEqual(hits.map(r=>r.pmid),[row.pmid]);
    if(records.length){
      assert.deepEqual(statementParts(proof,hits,new Map()).filter(p=>p.kind).map(p=>p.text),['Juul Labs, Inc.']);
      assert.equal(disclosureExcerpt(hits,new Map([[row.pmid,{disclosure:proof}]]),new Map()).name,'Juul Labs, Inc.');
    }
  }
});

test('Polosa and JUUL include disclosures by co-authors only on shared papers',()=>{
  const teams={a:[['Polosa',[]],['Selya',['Juul Labs']]],b:[['Selya',['Juul Labs']]],c:[['Polosa',[]],['Selya',[]]]};
  const index=indexDisclosures([],new Map(),new Map([['Juul Labs','JUUL']]),teams);
  const allowed=new Set(Object.keys(teams));
  for(const name of ['Polosa','Selya']){
    const rows=matchingDisclosures(index,name,['JUUL'],allowed,['Polosa']);
    assert.deepEqual(rows.map(r=>[r.pmid,r.author]),[['a','Selya']]);
  }
  assert.deepEqual(matchingDisclosures(index,'Polosa',[],allowed),[]);
});
