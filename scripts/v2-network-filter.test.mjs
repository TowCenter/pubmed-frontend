import test from 'node:test';
import assert from 'node:assert/strict';
import {networkFor,institutionalView,buildCatalog,filterCatalog} from '../src/v2/network.js';
import {prepare,restrict,edges} from '../src/v2/explore.js';

const papers=['1','2','3','4'].map(pmid=>({pmid,title:'Paper '+pmid}));
const data={points:{},teams:{
  1:[['Alex',['Labs']],['A.',['Labs Inc']],['Sam',[]]],
  2:[['Alex',[]],['Sam',[]]],3:[['A.',['Labs Inc']]],4:[]
},affiliations:{1:[['Alex','Uni']],2:[['Alex','Uni']],3:[['A.','School']]},citations:{1:['2','3'],2:['3']}};
const options={funding:{papers:new Map([['Funder',new Set(['1','2'])]])}};
const groups=[{id:'merged-a',name:'Alex',label:'Author',members:['a:Alex','a:A.']},
  {id:'merged-o',name:'Labs',label:'Org',members:['o:Labs','o:Labs Inc']}];
const types=new Map([['labs',new Set(['company'])]]);
const catalog=buildCatalog(papers,data,groups,options);
const prepared=prepare(catalog.graph,types);
const summary=result=>({
  nodes:result.nodes.map(n=>[n.id,n.degree,n.coi,n.counts]).sort(),
  links:result.links.map(l=>[l.source,l.target,l.rel]).sort()
});
test('paper subsets, relationship toggles, organization types and rankings agree with fresh graphs',()=>{
  for(let mask=0;mask<16;mask++){
    const rows=papers.filter((_,i)=>mask&(1<<i));
    for(const enabled of [new Set(Object.keys(edges)),new Set(['AUTHORED','DISCLOSED_COI','funding','AFFILIATED_WITH']),new Set(['DISCLOSED_COI'])]){
      const graph=institutionalView('all',networkFor(rows,data,groups),options,enabled.has('CITES')?data.citations:null,data.affiliations,groups);
      const projected={...prepared,...filterCatalog(catalog,rows,enabled.has('CITES'))};
      for(const type of ['','company']){
        const isolated=!type && enabled.size===5;
        assert.deepEqual(summary(restrict(projected,enabled,type,isolated)),summary(restrict(prepare(graph,types),enabled,type,isolated)));
      }
    }
  }
});
test('returning to a paper reuses its edges and leaves the catalog intact',()=>{
  const first=filterCatalog(catalog,[papers[0]],false);
  const second=filterCatalog(catalog,[papers[1]],false);
  assert(!second.links.some(e=>e.rel==='DISCLOSED_COI'));
  assert.equal(second.coi.size,0);
  assert.equal(first.links.find(e=>e.rel==='AFFILIATED_WITH'),second.links.find(e=>e.rel==='AFFILIATED_WITH'));
  assert.equal(filterCatalog(catalog,papers,false).links,catalog.graph.links);
});

import {createEngine,createSnapshot} from '../src/v2/networkEngine.js';
import {latestRequests} from '../src/v2/networkClient.js';
const snapshot=createSnapshot(catalog,prepared.types,papers.map((p,i)=>({...p,year:i===3?'':2019+i})));
const engine=createEngine(snapshot.data);
const allEnabled=new Set(Object.keys(edges));
const defaults={range:null,match:null,groups:[],type:'',enabled:allEnabled};
const selection={people:[],orgs:[],pmids:[],depth:1};
const ranking={tab:'Author',metric:'AUTHORED',term:'',page:0,size:8};
test('worker output matches synchronous nodes, edges, COI and rank counts',()=>{
  for(let mask=0;mask<16;mask++){
    const rows=papers.filter((_,i)=>mask&(1<<i));
    const match=new Set(rows.map(p=>p.pmid));
    for(const type of ['','company'])for(const enabled of [allEnabled,new Set(['DISCLOSED_COI','AUTHORED','funding']),new Set(['AFFILIATED_WITH'])]){
      const previous=restrict({...prepared,...filterCatalog(catalog,rows,enabled.has('CITES'))},enabled,type,!type && enabled.size===5);
      engine.filter({...defaults,match,enabled,type});
      const output=engine.select(selection);
      assert.deepEqual(new Set(Array.from(output.nodes,i=>catalog.graph.nodes[i].id)),new Set(previous.lookup.keys()));
      assert.deepEqual(new Set(Array.from(output.links,i=>snapshot.all[i])),new Set(previous.links));
      output.nodes.forEach((i,k)=>{
        const n=previous.lookup.get(catalog.graph.nodes[i].id);
        assert.equal(output.degrees[k],n.degree);
        if(k)assert.ok(output.degrees[k-1]>=output.degrees[k]);
        const peers=output.peers.subarray(output.starts[i],output.starts[i+1]);
        const expectedPeers=previous.links.filter(l=>l.source===n.id || l.target===n.id)
          .map(l=>l.source===n.id?l.target:l.source);
        assert.deepEqual(Array.from(peers,j=>snapshot.data.ids[j]).sort(),expectedPeers.sort());
        if(n.label!=='Org')assert.equal(!!output.flags[k],!!n.coi);
      });
      for(const [tab,metric] of [['Author','AUTHORED'],['Paper','incoming'],['Org','DISCLOSED_COI'],['Org','funding']]){
        const actual=engine.rank({...ranking,tab,metric});
        const expected=previous.nodes.filter(n=>n.label===tab).map(n=>[n.name,n.counts[metric]||0]).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
        assert.deepEqual(actual.rows.map(r=>[snapshot.data.names[r.i],r.count]),expected);
      }
    }
  }
});
test('worker combines date, institution, query, shared connections and search',()=>{
  const result=engine.filter({...defaults,range:[2019,2020],groups:[[new Set(['1','2','3'])]],match:new Set(['1','2','4'])});
  assert.deepEqual(Array.from(result.papers,i=>snapshot.data.names[i]),['1','2']);
  const scope=engine.select({...selection,people:['Sam'],orgs:['Labs']});
  assert.deepEqual(scope.shared.map(i=>snapshot.data.names[i]),['Alex']);
  assert.equal(engine.rank({...ranking,term:'A.'}).total,1);
  const page=engine.rank({...ranking,page:1,size:1});
  assert.equal(page.total,2);
  assert.equal(page.offset,1);
  assert.equal(engine.rank({...ranking,focus:scope.shared[0]}).total,3);
  engine.filter({...defaults,range:[2020,2020]});
  assert.equal(engine.select({...selection,people:['Sam'],orgs:['Labs']}).hasMatch,false);
});
test('a new filter invalidates pending rankings and superseded selections',()=>{
  const sent=[],worker={postMessage({id}){sent.push(id)}},received=[];
  const send=latestRequests(worker,assert.fail);
  for(const op of ['filter','select','rank','filter','select','select','rank','rank'])send(op,{},v=>received.push(v));
  assert.deepEqual(sent,[1]);
  for(const id of [1,4,6,8])worker.onmessage({data:{id,result:id}});
  assert.deepEqual(sent,[1,4,6,8]);
  assert.deepEqual(received,[4,6,8]);
});

import {organizationFocus} from '../src/v2/organizationFocus.js';
test('organization labels count distinct filtered papers and shared disclosers',()=>{
  const nodes=['Root','Alpha','Beta','Other'].map(id=>({id,name:id,label:'Org'}));
  for(const [name,orgs] of [['Ada',['Root','Beta']],['Zoe',['Root','Alpha','Beta']],['Sam',['Other']]]){
    nodes.push({id:name,name,label:'Author',disclosed:new Set(orgs)});
  }
  const graph={nodes,lookup:new Map(nodes.map(n=>[n.id,n])),roots:new Set(['Root'])};
  const rows=[['Ada','1'],['Ada','1'],['Ada','4'],['Zoe','2'],['Zoe','3']].map(([author,pmid])=>({author,pmid}));
  const focus=organizationFocus(graph,{byOrg:new Map([['Root',rows]])},new Set(['1','2','3']));
  assert.deepEqual([...focus.direct],['Ada','Zoe']);
  assert.deepEqual(focus.labels,['Zoe','Beta','Ada','Alpha']);
  graph.roots.add('Sam');
  assert.equal(organizationFocus(graph,null,null),null);
});

import {organizationRings} from '../src/v2/organizationRings.js';
test('organization bands preserve entity order, separation and stable coordinates',()=>{
  const root={label:'Org',id:'root'};
  const nodes=[root,...Array.from({length:720},(_,i)=>({id:String(i),label:['Author','Paper','Org'][i%3]}))];
  const byId=new Map(nodes.map(n=>[n.id,n]));
  const neighbors=new Map([['0',new Set(['root','1','2'])],['1',new Set(['0'])],['2',new Set(['0'])]]);
  const {extent,names}=organizationRings(root,byId,neighbors);
  assert.deepEqual(names,['Authors','Papers','Other organizations']);
  assert.deepEqual([root.x,root.y],[0,0]);
  const radii=label=>nodes.slice(1).filter(n=>n.label===label).map(n=>Math.hypot(n.x,n.y));
  assert.ok(Math.max(...radii('Author'))<Math.min(...radii('Paper')));
  assert.ok(Math.max(...radii('Paper'))<Math.min(...radii('Org')));
  assert.ok(Math.max(...radii('Org'))<=extent+1e-6);
  for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++)
    assert.ok(Math.hypot(nodes[i].x-nodes[j].x,nodes[i].y-nodes[j].y)>=29.99);
  const coords=nodes.map(n=>[n.x,n.y]);
  organizationRings(root,new Map([...byId].reverse()),neighbors);
  assert.deepEqual(nodes.map(n=>[n.x,n.y]),coords);
  assert.deepEqual(organizationRings(root,new Map([['root',root],['1',nodes[2]]]),new Map()).names,['Papers']);
});

test('organization focus completes shared papers without expanding other organizations',()=>{
  const q={...selection,orgs:['Labs'],depth:2};
  const names=opts=>Array.from(engine.select({...q,...opts}).nodes,i=>snapshot.data.names[i]);
  engine.filter({...defaults,enabled:new Set(['DISCLOSED_COI','AUTHORED'])});
  assert.ok(names({}).includes('Sam'));

  assert.ok(!names({depth:1}).includes('Sam'));
  engine.filter({...defaults,match:new Set(['3'])});
  assert.ok(!names({}).includes('Sam'));
  engine.filter({...defaults,enabled:new Set(['DISCLOSED_COI'])});
  assert.ok(!names({}).includes('Sam'));
});

import {distances,degreeColor} from '../src/v2/degreeColors.js';
test('degrees follow the shortest visible path and lighten each entity family',()=>{
  const adj=new Map([['org',['a','b']],['a',['org','paper']],['paper',['a','b','c']],['b',['org','paper']]]);
  const d=distances(['org'],adj);
  assert.deepEqual(['org','a','paper','c','b'].map(id=>d.get(id)),[0,1,2,3,1]);
  for(const type of ['Author','Org','Paper']){
    const colors=[0,1,2,3].map(i=>parseInt(degreeColor(type,i,{2:36,3:62}).slice(1),16));
    assert.ok(colors.every((n,i)=>!i || n>colors[i-1]));
  }
});

test('organization degrees follow successive author teams, never a shared company',()=>{
  const rows=['10','11','12','13'].map(pmid=>({pmid,year:2020}));
  const teams={10:[['A',['Root','Other']],['B',[]]],11:[['B',[]],['C',[]]],
    12:[['C',[]],['D',[]]],13:[['X',['Other']]]};
  const c=buildCatalog(rows,{teams,points:{},affiliations:{}},[],{funding:{papers:new Map()}});
  const snap=createSnapshot(c,new Map(),rows).data;
  const worker=createEngine(snap);
  worker.filter({...defaults,enabled:new Set(['AUTHORED','DISCLOSED_COI'])});
  for(const depth of [1,2,3]){
    const v=worker.select({...selection,orgs:['Root'],depth});
    const levels=new Map(Array.from(v.nodes,(i,k)=>[snap.names[i],v.steps[k]]));
    assert.equal(levels.get('Root'),0);
    assert.equal(levels.get('A'),1);
    assert.equal(levels.get('B'),depth>=2?2:undefined);
    assert.equal(levels.get('C'),depth>=3?3:undefined);
    assert.equal(levels.get('10'),depth>=2?2:undefined);
    assert.equal(levels.get('11'),depth>=3?3:undefined);
    assert.ok(!levels.has('X')&&!levels.has('D'));
  }
});

test('branch selection keeps the anchor and follows only selected evidence paths',()=>{
  engine.filter(defaults);
  const select=paths=>{
    const result=engine.select({...selection,orgs:['Labs'],paths,depth:3});
    return {names:Array.from(result.nodes,i=>snapshot.data.names[i]),edges:Array.from(result.links,i=>snapshot.all[i].rel),
      levels:new Map(Array.from(result.nodes,(i,k)=>[snapshot.data.names[i],result.steps[k]]))};
  };
  assert.deepEqual(select({}).names,['Labs']);
  assert.deepEqual(select({coi:true,coauthors:true}).names,['Labs','Alex']);
  const paths={coi:true,papers:true,coauthors:true};
  const v=select(paths);
  assert.equal(v.levels.get('Alex'),1);
  assert.equal(v.levels.get('2'),2);
  assert.equal(v.levels.get('Sam'),3);
  assert.ok(!v.names.includes('Uni')&&!v.edges.includes('CITES'));
  assert.ok(select({...paths,institutions:true}).names.includes('Uni'));
  assert.ok(!select({...paths,papers:false}).names.includes('Sam'));
  const f=engine.select({...selection,orgs:['Funder'],depth:2,paths:{fund:true,fundAuthors:true}});
  assert.deepEqual(new Set(Array.from(f.nodes,i=>snapshot.data.names[i])),new Set(['Funder','1','2','Alex','Sam']));
  assert.ok(!Array.from(f.links,i=>snapshot.all[i].rel).includes('DISCLOSED_COI'));
});

test('journal ranking deduplicates industry funding and COI by PMID and follows the view',()=>{
  const companies=new Map([...types,['funder',new Set(['company'])]]);
  const typed=prepare(catalog.graph,companies);
  const snapshot=createSnapshot(catalog,typed.types,papers.map((p,i)=>({...p,journal:['J','j','K','K'][i]})));
  const worker=createEngine(snapshot.data);
  const run=(match=null,enabled=allEnabled)=>{
    worker.filter({...defaults,question:'orgLinks',match,enabled});
    worker.select(selection);
  };
  const rank=(metric='either',params={})=>worker.rank({...ranking,tab:'Journal',metric,...params}).rows;
  run();
  assert.deepEqual(rank(),[{journal:'J',funded:2,disclosed:1,count:2},{journal:'K',funded:0,disclosed:1,count:1}]);
  assert.deepEqual(rank('funded').map(r=>r.count),[2]);
  assert.deepEqual(rank('disclosed',{term:'k'}).map(r=>r.journal),['K']);
  assert.deepEqual(rank('either',{journal:'J'}).map(r=>r.bits).sort(),[1,3]);
  run(new Set(['2']));
  assert.equal(rank()[0].count,1);
  assert.equal(rank('disclosed').length,0);
  run(null,new Set(['DISCLOSED_COI']));
  assert.equal(rank('funded').length,0);
  const noCompany=createEngine(createSnapshot(catalog,new Map(),papers.map(p=>({...p,journal:'J'}))).data);
  noCompany.filter({...defaults,question:'orgLinks'});
  noCompany.select(selection);
  assert.equal(noCompany.rank({...ranking,tab:'Journal',metric:'either'}).total,0);
});

test('total paper rankings include non-industry papers and deduplicate each entity',()=>{
  const snap=createSnapshot(catalog,new Map(),papers.map(p=>({...p,journal:'Journal'})));
  const worker=createEngine(snap.data);
  worker.filter({...defaults,question:'orgLinks'});
  worker.select(selection);
  const rank=tab=>worker.rank({...ranking,tab,metric:'papers'}).rows;
  assert.equal(rank('Journal')[0].count,3);
  assert.equal(rank('Paper').length,3);
  assert.equal(rank('Org').find(r=>snap.data.names[r.i]==='Labs').count,2);
  assert.equal(rank('Author').find(r=>snap.data.names[r.i]==='Alex').count,3);
  assert.equal(worker.rank({...ranking,tab:'Journal',metric:'papers',journal:'Journal'}).rows.length,3);
});

test('most cited counts dataset citations when citing papers and citation lines are filtered out',()=>{
  engine.filter({...defaults,match:new Set(['1','2']),enabled:new Set(['AUTHORED'])});
  engine.select(selection);
  const {rows}=engine.rank({...ranking,tab:'Paper',metric:'mostCited'});
  assert.deepEqual(rows.map(({i,count})=>[snapshot.data.names[i],count]),[['1',2],['2',1]]);
});

test('most cited sums each linked PMID once for organizations, authors and journals',()=>{
  const fixture=createSnapshot(catalog,prepared.types,papers.map(p=>({...p,journal:'Test Journal'})));
  const local=createEngine(fixture.data);
  local.filter({...defaults,question:'all',enabled:new Set(['AUTHORED','DISCLOSED_COI','funding','AFFILIATED_WITH'])});
  local.select(selection);
  for(const [tab,name] of [['Org','Funder'],['Author','Alex'],['Journal','Test Journal']]){
    const {rows}=local.rank({...ranking,tab,metric:'mostCited',term:name});
    assert.equal(rows.find(r=>(r.journal || fixture.data.names[r.i])===name)?.count,3);
  }
});
