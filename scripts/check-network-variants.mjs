import {readFileSync,readdirSync} from 'node:fs';
import {slugify} from '../src/lib/collectionSlug.js';
const dir=new URL('../public/',import.meta.url);
const load=name=>JSON.parse(readFileSync(new URL(name,dir)));
const core=load('coi-graph-core.json'),extended=load('coi-graph-extended.json');
const papers=new Map(),authors=new Set();
for(const graph of [core,extended])for(const node of graph.nodes){
 if(node.label==='Paper')papers.set(node.id,node.collections.map(slugify));
 if(node.label==='Author')authors.add(node.id);
}
for(const file of readdirSync(dir).filter(n=>/^coi-groups-.+\.json$/.test(n))){
 const slug=file.slice('coi-groups-'.length,-5);
 const expected=new Set(load(file).filter(g=>g.label==='Author').flatMap(g=>g.members));
 const linked=new Set();
 for(const graph of [core,extended])for(const l of graph.links){
  if(l.rel==='AUTHORED'&&expected.has(l.target)&&papers.get(l.source)?.includes(slug))linked.add(l.target);
 }
 const missing=[...expected].filter(id=>!authors.has(id)||!linked.has(id));
 console.log(slug,expected.size,'author variants,',missing.length,'missing a node or authorship in this collection',missing.slice(0,6));
 if(missing.length)process.exitCode=1;
}
