import {packAffiliations} from '../src/v2/compact.js';
const slug=process.argv[2]||'e-cigs';
if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))throw Error('Invalid collection slug');
const suffix=slug==='e-cigs'?'':'-'+slug;
import {collectionForSlug} from '../src/lib/collectionSlug.js';
import {readFileSync as readCatalog} from 'node:fs';
const collection=collectionForSlug(JSON.parse(readCatalog(new URL('../public/collections.json',import.meta.url),'utf8')),slug);
if(!collection) throw Error('Unknown collection: '+slug);
import {withPool} from '../db-export.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
const snapshot = name=>JSON.parse(readFileSync(new URL('../public/'+name+'.json',import.meta.url)));
const {teams}=snapshot('v2-network'+suffix);
const groups=snapshot('institutions-'+slug);
const names=new Map();
for(const [label,variants,,ids] of groups){
  if(!ids.length)continue;
  const base=label || variants.reduce((a,b)=>a.length<=b.length?a:b);
  for(const variant of variants)names.set(variant,base);
}
await withPool(async db=>{
  const {rows}=await db.query(`
    SELECT DISTINCT a.pmid::text AS pmid,btrim(au.full_name) AS author,i.name AS institution
    FROM author_affiliation af JOIN author au USING(author_id)
    JOIN institution i USING(institution_id) JOIN article a USING(article_id)
    JOIN article_collection ac USING(article_id) JOIN collection c USING(collection_id)
    WHERE c.name=$1 AND nullif(btrim(au.full_name),'') IS NOT NULL AND nullif(btrim(i.name),'') IS NOT NULL
    ORDER BY 1,2,3`,[collection]);
  const links={};
  let count=0;
  for(const {pmid,author,institution} of rows){
    if(!teams[pmid]?.some(([name])=>name===author))continue;
    (links[pmid]??=[]).push([author,names.get(institution)||institution]);
    count++;
  }
  console.log(rows.length,count,Object.keys(links).length);
  writeFileSync(new URL('../public/v2-affiliations'+suffix+'.json',import.meta.url),JSON.stringify(suffix?packAffiliations(links):links));
});
