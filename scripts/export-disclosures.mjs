import {writeFileSync,readFileSync} from 'node:fs';
import {disclosureReasons} from '../db-export.mjs';
import {slugify} from '../src/lib/collectionSlug.js';
for (const name of JSON.parse(readFileSync('public/collections.json','utf8'))) {
  const rows = await disclosureReasons(name);
  writeFileSync('public/disclosures-'+slugify(name)+'.json',JSON.stringify(rows));
  console.log(name,rows.length,'records',rows.filter(r=>r.proof).length,'with evidence');
}
