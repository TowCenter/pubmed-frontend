import {parseCitedByPmids} from '../lib/columnValues.js';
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
self.onmessage = async ({data:{id,url,query,fields,pmid,citationIndex}}) => {
  if (import.meta.env.PROD) {
    const endpoint = new URL(url + (citationIndex ? 'citations' : pmid ? 'paper' : 'search'), self.location.origin);
    if (pmid) endpoint.searchParams.set('pmid', pmid);
    if (query) endpoint.searchParams.set('q', query);
    for (const field of fields || []) endpoint.searchParams.append('field', field);
    try {
      const response = await fetch(endpoint);
      if (!response.ok) throw Error('Request failed');
      const value = await response.json();
      if (citationIndex) self.postMessage({citationIndex, citing:new Map(value)});
      else if (pmid) self.postMessage({pmid, record:value});
      else self.postMessage({id, ids:value});
    } catch {
      self.postMessage({id,pmid,citationIndex,error:true});
    }
    return;
  }
  if (citationIndex) {
    try {
      const rows = await (records ??= load(url));
      const citing = new Map();
      for (const [id, {data}] of rows) {
        const ids = parseCitedByPmids(data.cited_by_pmids).filter(other => rows.has(other));
        if (ids.length) citing.set(id, ids);
      }
      self.postMessage({citationIndex:true, citing});
    } catch {
      records=null;
      self.postMessage({citationIndex:true, error:true});
    }
    return;
  }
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
