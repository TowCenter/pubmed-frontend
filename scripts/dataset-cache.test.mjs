import test from 'node:test';
import assert from 'node:assert/strict';
import {datasetResponse, rememberArticles} from '../src/lib/datasetCache.js';

test('reuses unchanged files, replaces changed versions and bypasses on refresh',async t=>{
 const url='/api/articles.csv?collection=creatine';
 const saved=new Map();
 const originals={location:globalThis.location,caches:globalThis.caches,fetch:globalThis.fetch};
 t.after(()=>Object.assign(globalThis,originals));
 globalThis.location=new URL('http://localhost:5173/pubmed-frontend/creatine');
 globalThis.caches={open:async()=>({match:async k=>saved.get(k)?.clone(),put:async(k,v)=>saved.set(k,v)})};
 let version='"v1"', request;
 globalThis.fetch=async (path,opts)=>{
   request=opts.headers;
   return request['If-None-Match']===version?new Response(null,{status:304}):new Response(version,{headers:{etag:version}});
 };
 const initial=await datasetResponse(url,{articles:true});
 assert.equal(await initial.response.text(),version);
 assert.equal(await (await datasetResponse(url,{articles:true})).response.text(),version);
 assert.equal(request['If-None-Match'],version);
 const rows=[{pmid:'1'}];
 rememberArticles(url,version,rows,['pmid']);
 assert.equal((await datasetResponse(url,{articles:true})).memory.rows,rows);
 version='"v2"';
 assert.equal(await (await datasetResponse(url,{articles:true})).response.text(),version);
 await datasetResponse(url,{articles:true,refresh:true});
 assert.equal(request['X-Refresh-Articles'],'1');
 assert.equal(request['If-None-Match'],undefined);
 globalThis.caches.open=async()=>{throw Error('disabled')};
 assert.equal(await (await datasetResponse('/network.json')).response.text(),version);
});
