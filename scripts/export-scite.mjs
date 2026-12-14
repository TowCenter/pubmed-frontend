import {writeFileSync, readFileSync} from 'node:fs';
import {sciteForCollection} from '../db-export.mjs';
import {slugify} from '../src/lib/collectionSlug.js';
for (const name of JSON.parse(readFileSync('public/collections.json','utf8'))) {
  const data = await sciteForCollection(name);
  writeFileSync('public/scite-'+slugify(name)+'.json',JSON.stringify(data));
  console.log(name,Object.keys(data).length,'PMIDs with Scite tallies');
}
