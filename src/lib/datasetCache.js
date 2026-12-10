// Cache Storage handles large responses that may exceed the HTTP cache's
// per-file limit. Revalidate on each visit before using any stored bytes.
const CACHE = 'pubmed-datasets-v1';
const parsed = new Map();

export function rememberArticles(url,etag,rows,columns) {
  if(!etag || !rows.length)return;
  parsed.delete(url);
  parsed.set(url,{etag,rows,columns});
  while(parsed.size>2)parsed.delete(parsed.keys().next().value);
}

export async function datasetResponse(url,{signal,refresh=false,articles=false}={}) {
  const target=new URL(url,location.href);
  if(target.origin!==location.origin || !['https:','http:'].includes(target.protocol))
    return {response:await fetch(url,{signal,cache:refresh?'reload':'default'})};
  const memory=articles&&!refresh&&parsed.get(url);
  let cache,stored;
  try {
    cache=await caches.open(CACHE);
    if(!memory&&!refresh)stored=await cache.match(target.href);
  }catch{ /* Private browsing or storage disabled. */ }
  const tag=memory?.etag || stored?.headers.get('etag');
  const headers={};
  if(tag)headers['If-None-Match']=tag;
  if(refresh && target.pathname==='/api/articles.csv')headers['X-Refresh-Articles']='1';
  const response=await fetch(url,{signal,headers,cache:'no-store'});
  if(response.status===304){
    if(memory)return {memory};
    if(stored)return {response:stored};
  }
  if(response.status===200 && response.headers.get('etag') && cache){
    try {cache.put(target.href,response.clone()).catch(()=>{});}catch{/* Storage quota. */}
  }
  return {response};
}
