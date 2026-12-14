import test from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,paperDisclosureEdges} from '../src/v2/networkEngine.js';
import {edges} from '../src/v2/explore.js';
import {organizationRings} from '../src/v2/organizationRings.js';
const names=['Abbott','Alex','Sam','Other','1','2','3','Jo'];
const labels=['Org','Author','Author','Org','Paper','Paper','Paper','Author'];
const links=[[1,0,'DISCLOSED_COI'],[2,0,'AFFILIATED_WITH'],[4,1,'AUTHORED'],[4,2,'AUTHORED'],
  [0,4,'funding'],[2,3,'DISCLOSED_COI'],[5,2,'AUTHORED'],[5,7,'AUTHORED'],[4,6,'CITES']];
const display=paperDisclosureEdges({ids:names,names,labels,aliases:new Map(),titles:new Map(),classes:new Map(),
  source:links.map(l=>l[0]),target:links.map(l=>l[1]),rel:links.map(l=>Object.keys(edges).indexOf(l[2])),
  paper:[4,5,6],years:[2021,2022,2020],offsets:[0,5,8,8],refs:[0,1,2,3,4,5,6,7],coi:[],baseLength:8});
const engine=createEngine(display);
const filter=range=>engine.filter({range,enabled:new Set(Object.keys(edges)),groups:[]});
const select=paths=>engine.select({people:[],orgs:['Abbott'],pmids:[],paths});
test('independent branches retain shared papers and only selected links',()=>{
  filter(null);
  const both=select({coi:true,papers:true,fund:true});
  assert.deepEqual([...both.nodes],[0,1,4]);
  assert.deepEqual([...both.steps],[0,1,1]);
  assert.deepEqual([...select({fund:true}).links],[4]);
  assert.deepEqual([...select({coi:true,papers:true}).links],[0,2]);
  assert.deepEqual([...select({aff:true}).links],[1]);
  assert.deepEqual([...select({fund:true,fundCites:true}).links],[4,8]);
  assert.deepEqual([...select({coauthors:true}).nodes],[0]);
});
test('co-author relationships require the full selected path and respect dates',()=>{
  filter(null);
  const paths={coi:true,papers:true,coauthors:true,coiPeers:true,peerPapers:true,next:true};
  const v=select(paths);
  assert.deepEqual([...v.nodes],[0,1,4,2,3,5,7]);
  assert.deepEqual([...v.steps],[0,1,2,3,4,4,5]);
  const byId=new Map(Array.from(v.nodes,(id,k)=>[id,{id:String(id),step:v.steps[k],label:labels[id]}]));
  const graph=new Map([...byId.values()].map(n=>[n.id,n]));
  const rings=organizationRings(byId.get(0),graph,new Map(),true);
  assert.equal(rings.names.length,5);
  assert.equal(byId.get(0).x,0);
  assert.equal(engine.rank({tab:'Author',metric:'AUTHORED',term:'',page:0,size:8}).total,3);
  filter([2021,2021]);
  assert.deepEqual([...select(paths).nodes],[0,1,4,2]);
  assert.deepEqual([...select({...paths,papers:false}).nodes],[0,1]);
});
test('author connections follow the selected branches and count distinct neighbors',()=>{
  filter(null);
  const rank=()=>engine.rank({tab:'Author',metric:'connections',term:'',page:0,size:8}).rows;
  select({coi:true,aff:true,papers:true,other:true});
  assert.deepEqual(rank(),[{i:2,count:4},{i:1,count:2}]);
  select({coi:true,papers:true,coauthors:true});
  assert.deepEqual(rank(),[{i:1,count:2},{i:2,count:1}]);
});
import {initialBranches,toggleBranch,toggleRelation} from '../src/v2/branches.js';
test('author stays centered when co-authors, conflicts and funders expand',()=>{
  filter(null);
  let paths=initialBranches(new Set(['AUTHORED','DISCLOSED_COI']),true);
  const view=()=>engine.select({people:['Alex'],orgs:[],pmids:[],paths});
  paths=toggleBranch(paths,'coiPeers');
  paths=toggleBranch(paths,'fund');
  const v=view();
  assert.deepEqual([...v.nodes],[1,0,4,2,3,5]);
  assert.deepEqual([...v.steps],[0,1,1,2,3,3]);
  const graph=new Map([...v.nodes].map((id,k)=>[id,{id:String(id),step:v.steps[k],label:labels[id]}]));
  organizationRings(graph.get(1),graph,new Map(),true);
  assert.deepEqual([graph.get(1).x,graph.get(1).y],[0,0]);
  paths=toggleRelation(paths,'AUTHORED');
  assert.deepEqual([...view().nodes],[1,0]);
  paths=toggleBranch(paths,'coauthors');
  assert.ok(view().nodes.includes(2));
});
test('degree limits trim authored paths and rankings while preserving branch choices',()=>{
  filter(null);
  for(const authorRoot of [false,true]){
    const paths={authorRoot,coi:true,papers:true,coauthors:true,coiPeers:true};
    const at=depth=>engine.select({people:authorRoot?['Alex']:[],orgs:authorRoot?[]:['Abbott'],pmids:[],paths,depth});
    const full=at(5);
    for(const depth of [1,2,3,1,4]){
      const v=at(depth);
      assert.deepEqual([...v.nodes],[...full.nodes].filter((_,i)=>full.steps[i]<=depth));
      assert.ok([...v.steps].every(step=>step<=depth));
      const ranking=engine.rank({tab:'Author',metric:'connections',term:'',page:0,size:8});
      assert.equal(ranking.total,depth>=(authorRoot?2:3)?2:1);
    }
  }
});
test('changing degrees preserves layout, scale and coordinates after worker transfers',()=>{
  filter(null);
  for(const query of [
    {orgs:['Abbott'],paths:{coi:true,papers:true,coauthors:true,peerPapers:true}},
    {people:['Alex'],paths:{authorRoot:true,papers:true,coauthors:true,peerPapers:true}},
    {pmids:['1']}
  ]){
    const at=depth=>engine.select({people:[],orgs:[],pmids:[],...query,depth});
    const first=at(1),seen=new Map();
    for(const depth of [1,3,2,1,3]){
      const v=at(depth);
      assert.equal(v.layoutId,first.layoutId);
      assert.equal(v.rings.extent,first.rings.extent);
      assert.ok(v.nodes.length>=first.nodes.length);
      for(const [k,id] of v.nodes.entries()){
        const xy=[v.positions[k*2],v.positions[k*2+1]];
        assert.ok(xy.every(Number.isFinite));
        if(seen.has(id))assert.deepEqual(xy,seen.get(id));
        seen.set(id,xy);
      }
      structuredClone(v,{transfer:[v.positions.buffer,v.nodes.buffer,v.links.buffer]});
    }
    assert.ok(seen.size>first.nodes.length);
  }
});
test('default author degrees reveal papers, co-authors, then their other papers',()=>{
  filter(null);
  const paths=initialBranches(new Set(['AUTHORED']),true);
  const at=depth=>engine.select({people:['Alex'],orgs:[],pmids:[],paths,depth});
  const first=at(1),second=at(2),third=at(3);
  assert.deepEqual([...first.nodes],[1,4]);
  assert.deepEqual([...second.nodes],[1,4,2]);
  assert.deepEqual([...third.nodes],[1,4,2,5]);
  assert.deepEqual([...third.positions.slice(0,second.positions.length)],[...second.positions]);
  assert.deepEqual([...at(1).positions],[...first.positions]);
  paths.peerPapers=false;
  assert.deepEqual([...at(3).nodes],[...second.nodes]);
});

import {questions} from '../src/v2/questions.js';
function ask(question,inputs={}){
  const query={people:[],orgs:[],pmids:[],groups:[],question,enabled:new Set(questions[question][1]),...inputs};
  const {papers}=engine.filter(query);
  const result=engine.select(query);
  return {papers:[...papers],links:[...result.links],nodes:[...result.nodes]};
}
test('questions restrict evidence and keep co-authorship through papers',()=>{
  assert.deepEqual(ask('conflicts',{logic:'OR'}).links,[2,6,9,10]);
  assert.deepEqual(ask('affiliations').links,[1]);
  assert.deepEqual(ask('funding').links,[4]);
  assert.deepEqual(ask('coauthors').links,[2,3,6,7]);
  assert.deepEqual(ask('collaborators',{orgs:['Abbott']}).links,[2,3,9]);
  assert.deepEqual(ask('conflicts',{people:['Sam'],orgs:['Abbott']}).links,[]);
});
test('match all and any apply to selections on a single paper, inside the year range',()=>{
  const selections={people:['Alex','Jo']};
  assert.deepEqual(ask('all',selections).papers,[]);
  assert.deepEqual(ask('all',{...selections,logic:'OR'}).papers,[4,5]);
  assert.deepEqual(ask('all',{...selections,logic:'OR',range:[2022,2022]}).papers,[5]);
  assert.deepEqual(ask('all',{people:['Sam','Alex']}).papers,[4]);
  const mixed={people:['Jo'],groups:[[new Set(['1'])]]};
  assert.deepEqual(ask('all',mixed).papers,[]);
  assert.deepEqual(ask('all',{...mixed,logic:'OR'}).papers,[4,5]);
});
test('question filters remove unrelated nodes and retain the reporting author and source PMID',()=>{
  const query={people:[],orgs:['Abbott'],pmids:[],groups:[]};
  function render(question){
    engine.filter({...query,question,enabled:new Set(questions[question][1])});
    return engine.select(query);
  }
  const full=render('all'),focused=render('conflicts');
  assert.ok(focused.nodes.length<full.nodes.length);
  assert.deepEqual([...focused.nodes].sort(),[0,1,4]);
  assert.deepEqual([...focused.links],[2,9]);
  const center=focused.nodes.indexOf(0)*2;
  assert.deepEqual([...focused.positions.slice(center,center+2)],[0,0]);
  assert.ok(focused.positions.every(Number.isFinite));
  assert.ok(focused.positions.some(x=>Math.abs(x)>10));

});
import {materialize} from '../src/v2/networkClient.js';
test('COI links the source PMID to the organization and preserves the reporter',()=>{
  const query={people:[],orgs:[],pmids:[],groups:[],question:'conflicts',enabled:new Set(questions.conflicts[1])};
  engine.filter(query);
  const graph=materialize(engine.select(query),{...display,xy:[],types:new Map()});
  assert.deepEqual(graph.links.filter(l=>!l.muted && l.rel==='DISCLOSED_COI').map(l=>[l.source,l.target]),[['1','Abbott'],['2','Other']]);
  assert.ok(graph.lookup.get('Alex').disclosed.has('Abbott'));
  assert.ok(!graph.lookup.get('Sam').disclosed.has('Abbott'));
  assert.deepEqual(graph.disclosures.map(t=>[t.author.name,t.org.name,...Array.from(t.papers,p=>p.name)]),[['Alex','Abbott','1'],['Sam','Other','2']]);
  assert.equal(graph.edgeIndices().coiCount,2);
  assert.ok(graph.neighbors.get('Abbott').has('1'));
  assert.ok(!graph.neighbors.get('Abbott').has('Alex'));
  assert.deepEqual([...graph.lookup.get('1').reporters.get('Abbott')],['Alex']);
});
test('node size counts a distinct neighbor once across COI and affiliation',()=>{
  const graph=createEngine({ids:names,names,labels,aliases:new Map(),titles:new Map(),classes:new Map(),
    source:[1,1,4],target:[0,0,1],rel:['DISCLOSED_COI','AFFILIATED_WITH','AUTHORED'].map(k=>Object.keys(edges).indexOf(k)),
    paper:[4],years:[2021],offsets:[0,3],refs:[0,1,2],coi:[],baseLength:3});
  const q={people:[],orgs:[],pmids:[],groups:[],question:'all',enabled:new Set(questions.all[1])};
  graph.filter(q);
  const view=graph.select(q);
  assert.equal(view.degrees[view.nodes.indexOf(1)],2);
  assert.equal(view.degrees[view.nodes.indexOf(0)],1);
});
import {packNodes} from '../src/v2/packNodes.js';
import {connectionRadius,overviewRadius} from '../src/v2/overview.js';
test('circle area follows degree and crowded layouts fit at maximum legend size',()=>{
  for(const focus of [false,true]){
    const radius=focus?connectionRadius:overviewRadius;
    const dots=Array.from({length:350},(_,i)=>({degree:i===1?1800:1+i%49,x:i%4,y:i%6}));
    const root=dots[0];
    packNodes(dots,focus,root);
    assert.equal(root.x,0);assert.equal(root.y,0);
    for(const a of dots){
      assert.ok(Math.abs((radius(a)/radius(root))**2-a.degree)<1e-9);
      for(const b of dots)if(a!==b)assert.ok(Math.hypot(a.x-b.x,a.y-b.y)>2*(radius(a)+radius(b)));
    }
  }
});

import {focusForce} from '../src/v2/focusForce.js';
test('packed focus layouts survive transfers, author switches and worker recreation',()=>{
  let saved,writes=0;
  function worker(){
    return focusForce({recent:saved,save(kind,value){
      assert.equal(kind,'focus');
      saved=structuredClone(value);
      writes++;
    }});
  }
  const layout=worker(),ids=[0,1,2],edges=[0,1],source=[0,1],target=[1,2];
  const xy=layout(ids,edges,0,source,target);
  const first=structuredClone(xy,{transfer:[xy.buffer]});
  layout(ids,edges,1,source,target);
  assert.deepEqual(layout(ids,edges,0,source,target),first);
  assert.deepEqual(worker()(ids,edges,0,source,target),first);
  assert.equal(writes,2);
  for(let a=0;a<3;a++)for(let b=a+1;b<3;b++){
    const radius=i=>2*connectionRadius({degree:i===1?2:1});
    assert.ok(Math.hypot(first[2*a]-first[2*b],first[2*a+1]-first[2*b+1])>radius(a)+radius(b));
  }
  worker()([0,1],[0],0,source,target);
  assert.equal(writes,3);
});

import {reflow} from '../src/v2/reflow.js';
test('legend reflow closes gaps, recounts visible neighbors and respects different sizes',()=>{
  const data={labels:['Author','Paper','Org','Paper'],source:[0,0,0],target:[1,2,3]};
  const result={nodes:[0,1,2,3],links:[0,1,2],degrees:[3,1,1,1],roots:[]};
  const sizes={Author:2,Paper:.6,Org:1};
  reflow(result,data,[0,0,10000,0,0,20000,10000,0],{sizes,show:{Author:true,Paper:true,Org:false}});
  assert.deepEqual(result.degrees,[2,1,0,1]);
  const xy=result.positions;
  const r=i=>overviewRadius({degree:result.degrees[i]})*sizes[data.labels[i]];
  for(const i of [0,1,3])for(const j of [0,1,3])if(i!==j){
    const distance=Math.hypot(xy[2*i]-xy[2*j],xy[2*i+1]-xy[2*j+1]);
    assert.ok(distance>r(i)+r(j) && distance<100);
  }
});

test('visible links pull distant partners closer while the selected author stays centered',()=>{
  const data={labels:['Author','Paper','Org','Paper'],source:[0,0],target:[1,2]};
  const run=links=>{
    const result={nodes:[0,1,2,3],links,degrees:[2,1,1,1],roots:[0]};
    reflow(result,data,[0,0,100,0,0,100,-100,0],null);
    return result.positions;
  };
  const before=run([]),after=run([0,1]);
  assert.equal(after[0],0);
  assert.equal(after[1],0);
  assert.ok(after[2]<before[2] && after[5]<before[5]);
  assert.equal(after[6],before[6]);
});

test('AND requires the selected author to disclose the selected company on that PMID',()=>{
  for(const question of ['conflicts']){
    assert.deepEqual(ask(question,{people:['Sam'],orgs:['Abbott']}).papers,[]);
    assert.deepEqual(ask(question,{people:['Alex'],orgs:['Abbott']}).papers,[4]);
    assert.deepEqual(ask(question,{people:['Sam'],orgs:['Other']}).papers,[5]);
  }
});

test('co-author disclosure can match a shared paper without attributing it to the selected author',()=>{
  const pair={people:['Sam'],orgs:['Abbott']};
  assert.deepEqual(ask('all',pair).papers,[4]);
  assert.deepEqual(ask('collaborators',pair).papers,[4]);
  assert.deepEqual(ask('collaborators',{people:['Alex'],orgs:['Abbott']}).papers,[]);
  assert.deepEqual(ask('collaborators',{...pair,orgs:['Other']}).papers,[]);
});

test('AND trims unrelated edges on the same PMID while preserving disclosure witnesses',()=>{
  assert.deepEqual(ask('all',{people:['Alex','Sam']}).links,[2,3]);
  assert.deepEqual(ask('all',{people:['Alex'],orgs:['Abbott']}).links,[2,4,9]);
  assert.deepEqual(ask('all',{people:['Sam'],orgs:['Abbott']}).links,[1,2,3,4,9]);
  assert.deepEqual(ask('all',{people:['Alex'],pmids:['1']}).links,[2]);
  assert.deepEqual(ask('collaborators',{people:['Sam'],orgs:['Abbott']}).links,[2,3,9]);
  assert.deepEqual(ask('all',{people:['Alex','Sam'],logic:'OR'}).papers,[4,5]);
});

test('picker cache survives worker transfers and follows the date range',()=>{
  const q={people:[],orgs:[],pmids:[],groups:[],question:'all',enabled:new Set(questions.all[1])};
  const first=engine.filter(q).items;
  const copy=structuredClone(first,{transfer:Object.values(first).map(a=>a.buffer)});
  assert.deepEqual(engine.filter({...q,people:['Alex']}).items,copy);
  assert.ok(!engine.filter({...q,range:[2022,2022]}).items.Author.includes(1));
});

import {incrementalReflow} from '../src/v2/reflow.js';
import {delayedStatus} from '../src/v2/delayedStatus.js';
test('short updates stay silent and a continuous update shows once at 300 ms',()=>{
  let elapsed=0,task;
  const seen=[];
  const status=delayedStatus(v=>seen.push(v),{
    setTimeout(fn,ms){task={fn,at:elapsed+ms};return task},
    clearTimeout(){task=null}
  });
  status(true);elapsed=299;status(false);
  assert.equal(task,null);assert.ok(!seen.includes(true));
  status(true);elapsed+=100;status(true);
  assert.equal(task.at,599);
  elapsed=599;task.fn();status(false);
  assert.deepEqual(seen.slice(-2),[true,false]);
});
test('narrowing and removing a selection restores exact positions after buffer transfer',()=>{
  const layout=incrementalReflow(display,new Float64Array(names.length*2));
  function render(people,orgs){
    const q={question:'all',enabled:new Set(questions.all[1]),groups:[],people,orgs,pmids:[]};
    engine.filter(q);
    const result=engine.select(q);
    layout(result,null);
    return structuredClone(result,{transfer:[result.positions.buffer,result.links.buffer,result.nodes.buffer,result.degrees.buffer]});
  }
  const first=render(['Sam'],[]);
  const pair=render(['Sam'],['Other']);
  assert.ok(pair.nodes.length<first.nodes.length);
  assert.deepEqual([...pair.links],[6,10]);
  const restored=render(['Sam'],[]);
  assert.deepEqual(restored.positions,first.positions);
  assert.deepEqual(restored.degrees,first.degrees);
  assert.deepEqual(restored.links,first.links);
});
test('picker responses omit unchanged lists only when the client has the same options',()=>{
  const q={people:[],orgs:[],pmids:[],groups:[],question:'all',enabled:new Set(questions.all[1])};
  const {choiceKey}=engine.filter(q);
  assert.equal(engine.filter({...q,people:['Sam'],pickerKey:choiceKey}).items,null);
  assert.ok(engine.filter({...q,range:[2021,2021],pickerKey:choiceKey}).items.Author.length);
});

test('diagram node filters retain the disclosure path and exclude unrelated relationships',()=>{
  assert.deepEqual(ask('authorship').links,[2,3,6,7]);
  assert.deepEqual(ask('authorLinks').links,[1,2,3,6,7,9,10]);
  assert.deepEqual(ask('paperLinks').links,[2,3,4,6,7,9,10]);
  assert.deepEqual(ask('orgLinks').links,[1,2,4,6,9,10]);
});

test('degree controls expose only reachable options and preserve the exact disclosure path',()=>{
  const q={people:['Alex'],orgs:[],pmids:[],groups:[],question:'all',enabled:new Set(questions.all[1])};
  engine.filter(q);
  const at=(depth,disabled=[])=>engine.select({...q,expansion:{depth,disabled}});
  const direct=at(1);
  assert.deepEqual([...direct.nodes],[1,4]);
  assert.ok(direct.levels[1].some(o=>o.title==='Co-authors'));
  assert.deepEqual([...at(2).disclosureRefs],[0,4]);
  assert.deepEqual([...at(2,['2-AUTHORED-Author']).nodes].sort(),[0,1,4]);
  assert.deepEqual([...at(3,['1-AUTHORED-Paper']).nodes],[1]);
  const pair={...q,orgs:['Abbott']};
  engine.filter(pair);
  assert.deepEqual([...engine.select({...pair,expansion:{depth:1,disabled:[]}}).links],[2,4,9]);
});

test('organization edges toggle independently without dropping the COI paper path',()=>{
  const q={people:[],orgs:[],pmids:[],groups:[],question:'orgLinks'};
  for(const [off,expected] of [['funding',[1,2,6,9,10]],['AFFILIATED_WITH',[2,4,6,9,10]],['DISCLOSED_COI',[1,4]]]){
    engine.filter({...q,enabled:new Set(questions.orgLinks[1].filter(k=>k!==off))});
    assert.deepEqual([...engine.select(q).links],expected);
  }
});

test('diagram branches point to the options that reached their source',()=>{
  const q={people:['Alex'],orgs:[],pmids:[],groups:[],question:'all',enabled:new Set(questions.all[1])};
  engine.filter(q);
  const levels=disabled=>engine.select({...q,expansion:{depth:3,disabled}}).levels;
  const first=levels([]);
  assert.deepEqual(first[0][0].parents,['root']);
  for(const option of first[1])assert.deepEqual(option.parents,['1-AUTHORED-Paper']);
  assert.equal(levels(['1-AUTHORED-Paper']).length,1);
  assert.deepEqual(levels([]),first);
});

test('COI authors via PMID includes only the reporting author at one degree',()=>{
  const q={people:[],orgs:['Abbott'],pmids:[],groups:[],question:'orgLinks',enabled:new Set(questions.orgLinks[1])};
  engine.filter(q);
  const at=disabled=>engine.select({...q,expansion:{depth:1,disabled}});
  const only=at(['1-funding-Paper','1-AFFILIATED_WITH-Author']);
  assert.deepEqual([...only.nodes].sort(),[0,1,4]);
  assert.deepEqual([...only.links].sort(),[2,9]);
  assert.deepEqual([...only.disclosureRefs],[0,4]);
  assert.equal(only.levels[0].find(o=>o.kind==='DISCLOSED_COI').label,'Author');
  const off=at(['1-DISCLOSED_COI-Author']);
  assert.deepEqual([...off.nodes].sort(),[0,2,4]);
  assert.equal(off.disclosureRefs.length,0);
});

test('author and PMID roots retain both legs of a disclosure in Organizations',()=>{
  for(const root of [{people:['Alex']},{pmids:['1']}]){
    const q={people:[],orgs:[],pmids:[],...root,groups:[],question:'conflicts',enabled:new Set(['DISCLOSED_COI'])};
    engine.filter(q);
    const view=engine.select({...q,expansion:{depth:1,disabled:[]}});
    assert.deepEqual([...view.links].sort(),[2,9]);
    assert.deepEqual([...view.disclosureRefs],[0,4]);
  }
});

test('organization details show disclosing authors with PMIDs, even at one degree in Full network',()=>{
  for(const question of ['all','orgLinks']){
    const q={people:[],orgs:['Abbott'],pmids:[],groups:[],question,enabled:new Set(questions[question][1])};
    engine.filter(q);
    const view=engine.select({...q,expansion:{depth:1,disabled:[]}});
    assert.deepEqual([...view.disclosureRefs],[0,4]);
    const rank=()=>engine.rank({focus:0,page:0,size:10}).rows;
    assert.deepEqual(rank()[0],{i:1,label:'Disclosed COI',pmids:['1']});
    assert.ok(rank().some(r=>r.i===4 && r.label==='Funded'));
    assert.ok(rank().some(r=>r.i===2 && r.label==='Affiliation'));
    assert.equal(rank().length,3);
    engine.select({...q,expansion:{depth:1,disabled:['1-DISCLOSED_COI-Author']}});
    assert.ok(!rank().some(r=>r.pmids));
  }
});
