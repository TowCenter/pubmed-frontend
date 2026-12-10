import Papa from 'papaparse';
import {parseSearchQuery, evalSearchQuery} from '../lib/searchQuery.js';

let records;
async function load(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Search data unavailable');
  const rows = new Map();
  Papa.parse(await response.text(), {
    header: true, skipEmptyLines: true,
    step({data}) {
      const row = {pmid:data.pmid};
      for (const field of ['title','abstract','keywords'])
        row[field] = (data[field] || '').toLowerCase();
      rows.set(data.pmid,{row,data});
    }
  });
  return rows;
}

let latest;
self.onmessage = async ({data:{id,url,query,fields,pmid}}) => {
  if (pmid) {
    try {
      const rows=await (records ??= load(url));
      self.postMessage({pmid,record:rows.get(pmid)?.data});
    } catch {
      records=null;
      self.postMessage({pmid,error:true});
    }
    return;
  }
  latest = id;
  try {
    const rows = await (records ??= load(url));
    if (latest !== id) return;
    const ast = parseSearchQuery(query);
    const ids = [];
    for (const {row} of rows.values()) {
      if (evalSearchQuery(ast,fields.map(key=>row[key]).join('\n'))) ids.push(row.pmid);
    }
    self.postMessage({id,ids});
  } catch {
    records = null;
    self.postMessage({id,error:true});
  }
};
