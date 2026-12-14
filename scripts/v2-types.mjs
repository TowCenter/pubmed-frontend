import {packTypes} from '../src/v2/compact.js';
const slug=process.argv[2]||'e-cigs';
if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error('Invalid collection slug');
const suffix=slug==='e-cigs'?'':'-'+slug;
import {collectionForSlug} from '../src/lib/collectionSlug.js';
import {readFileSync as readCatalog} from 'node:fs';
const collection=collectionForSlug(JSON.parse(readCatalog(new URL('../public/collections.json',import.meta.url),'utf8')),slug);
if(!collection) throw Error('Unknown collection: '+slug);
import {withPool} from '../db-export.mjs';
import {writeFileSync} from 'node:fs';
await withPool(async db=>{
 const {rows}=await db.query(`SELECT DISTINCT raw_name,ror_id,display_name,types
 FROM resolution.organization_papers WHERE collection=$1 AND ror_id<>''`,[collection]);
 const entries=rows.map(r=>[r.raw_name,r.display_name,r.ror_id,r.types]);
 console.log(entries.length);
 writeFileSync(new URL('../public/v2-types'+suffix+'.json',import.meta.url),JSON.stringify(suffix?packTypes(entries):entries));
});
