import {unpack} from '../src/v2/compact.js';
const slug=process.argv[2]||'e-cigs';
if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error('Invalid collection slug');
const suffix=slug==='e-cigs'?'':'-'+slug;

import fs from 'node:fs'
import {networkFor,institutionalView} from '../src/v2/network.js'
import {buildInstitutionOptions} from '../src/lib/institutionSearch.js'
import {resolveOrganizations,organizationOptions} from '../src/v2/organizations.js'
const read=n=>unpack(JSON.parse(fs.readFileSync('public/'+n+'.json')))
const p=read('v2-'+slug),s=read('v2-network'+suffix),a=read('v2-affiliations'+suffix),o=buildInstitutionOptions(p,read('institutions-'+slug))
const groups=[],taken=new Set(),names=new Set()
const local=fs.existsSync('public/coi-groups-'+slug+'.json')?read('coi-groups-'+slug):[]
for(const g of [...local,...read('entity-groups')]){
  const name=g.label+':'+g.name
  if(names.has(name)||g.members.some(m=>taken.has(m)))continue
  groups.push(g);names.add(name);g.members.forEach(m=>taken.add(m))
}
const r=resolveOrganizations(read('v2-types'+suffix),groups,new Set(),p.flatMap(row=>row.orgs),a,o.funding)
const opts=organizationOptions(o,r.canonical)
const v=institutionalView('all',networkFor(p,s,r.groups),opts,null,a,r.groups)
const ids=v.nodes.map(n=>n.id)
const index=new Map(ids.map((id,i)=>[id,i]))
const edges=v.links.filter(l=>l.rel!=='CITES').map(l=>[index.get(l.source),index.get(l.target)])
console.log(JSON.stringify({ids,edges}))
