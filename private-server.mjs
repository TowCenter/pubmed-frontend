import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync, createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import pg from 'pg';
import { articleDetail } from './db-export.mjs';
import { slugify } from './src/lib/collectionSlug.js';
import { parseSearchQuery } from './src/lib/searchQuery.js';

const env = process.env;
for (const key of ['DASHBOARD_PASSWORD','DB_HOST','DB_NAME','DB_USER','DB_PASSWORD','PRIVATE_DATA_DIR']) {
  if (!env[key]) throw new Error('Missing ' + key);
}
if (env.DASHBOARD_PASSWORD.length < 20) throw new Error('Use a randomly generated password of at least 20 characters');
const digest = value => createHash('sha256').update(value).digest();
const expected = digest('Basic ' + Buffer.from('research:' + env.DASHBOARD_PASSWORD).toString('base64'));
const db = new pg.Pool({
  host:env.DB_HOST, port:Number(env.DB_PORT || 5432), database:env.DB_NAME,
  user:env.DB_USER, password:env.DB_PASSWORD, max:5, connectionTimeoutMillis:10000,
  ssl:{ca:readFileSync(env.DB_SSL_CA || 'global-bundle.pem'),rejectUnauthorized:true},
  options:'-c default_transaction_read_only=on -c statement_timeout=30000'
});
db.on('error', () => console.error('Database connection lost'));
const data = env.PRIVATE_DATA_DIR;
const files = new Map([['/v2/','private-dist/index.html']]);
for (const file of readdirSync('private-dist/assets')) {
  if (/^[\w.-]+\.(js|css|woff2)$/.test(file)) files.set('/assets/'+file,join('private-dist/assets',file));
}
const available = new Set(readdirSync(data));
const collections = new Map();
for (const row of JSON.parse(readFileSync(join(data,'collection-inventory.json')))) {
  if (!row.papers) continue;
  const slug = slugify(row.name);
  const suffix = slug === 'e-cigs' ? '' : '-'+slug;
  const assets = ['topics-'+slug, 'v2-'+slug, 'institutions-'+slug, 'disclosures-'+slug,
    ...['network','layout','affiliations','types'].map(kind=>'v2-'+kind+suffix)];
  if (!assets.every(key=>available.has(key+'.json'))) continue;
  collections.set(slug,row);
  for (const key of [...assets,'coi-groups-'+slug]) {
    if (available.has(key+'.json')) files.set('/'+key+'.json',join(data,key+'.json'));
  }
}
if (!collections.size) throw new Error('No complete private V2 collections');
files.set('/entity-groups.json',join(data,'entity-groups.json'));

const scope = ' FROM article a JOIN article_collection ac USING(article_id) JOIN collection c USING(collection_id) WHERE c.name=$1';
async function search(collection, query, fields) {
  const columns = {
    title:'a.title', abstract:'a.abstract',
    keywords:"(SELECT string_agg(k.keyword_text, '; ' ORDER BY ak.keyword_id) FROM article_keyword ak JOIN keyword k USING(keyword_id) WHERE ak.article_id=a.article_id)"
  };
  const selected = Object.keys(columns).filter(key=>fields.includes(key)).map(key=>columns[key]);
  if (!selected.length) return [];
  const params = [collection];
  function condition(node) {
    if (!node) return 'true';
    if (node.type === 'term') return 'strpos(body,$'+params.push(node.value)+') > 0';
    return '('+condition(node.left)+(node.type==='and'?' AND ':' OR ')+condition(node.right)+')';
  }
  const where = condition(parseSearchQuery(query));
  const sql = `WITH docs AS MATERIALIZED (SELECT a.pmid::text AS id,
    lower(concat_ws(chr(10),${selected.join(',')})) AS body ${scope})
    SELECT id FROM docs WHERE ${where}`;
  return (await db.query(sql,params)).rows.map(row=>row.id);
}
const mime = {html:'text/html',js:'text/javascript',css:'text/css',json:'application/json',woff2:'font/woff2'};
createServer(async (req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  const status = code => res.writeHead(code).end();
  const json = value => res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(value));
  if (!timingSafeEqual(expected,digest(req.headers.authorization || ''))) {
    res.setHeader('WWW-Authenticate','Basic realm="Research", charset="UTF-8"');
    return status(401);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return status(405);
  if (req.headers['sec-fetch-site']==='cross-site' && req.headers['sec-fetch-mode']!=='navigate') return status(403);
  try {
    const {pathname,searchParams} = new URL(req.url,'http://localhost');
    if (pathname==='/' || pathname==='/v2') return res.writeHead(302,{Location:'/v2/'+(searchParams.size?'?'+searchParams:'')}).end();
    if (pathname==='/collection-inventory.json') return json([...collections.values()]);
    if (files.has(pathname)) {
      const file = files.get(pathname);
      res.setHeader('Content-Type',mime[file.split('.').pop()]);
      return await pipeline(createReadStream(file),res);
    }
    const match = pathname.match(/^\/api\/([a-z0-9-]+)\/(paper|search|citations)$/);
    if (!match || !collections.has(match[1])) return status(404);
    const collection = collections.get(match[1]).name;
    if (match[2]==='paper') {
      const id = searchParams.get('pmid') || '';
      if (!/^\d{1,12}$/.test(id)) return status(400);
      const paper = await articleDetail(db,collection,id);
      return paper ? json(paper) : status(404);
    }
    if (match[2]==='search') {
      const q = searchParams.get('q') || '';
      if (!q.trim() || q.length>500) return status(400);
      return json(await search(collection,q,searchParams.getAll('field')));
    }
    const {rows} = await db.query(`WITH papers AS (SELECT a.article_id,a.pmid::text AS id ${scope})
      SELECT p.id,array_agg(DISTINCT other.id) AS ids FROM papers p JOIN article_citation ac USING(article_id)
      JOIN papers other ON other.id=ac.citing_pmid WHERE p.id<>other.id GROUP BY p.id`,[collection]);
    return json(rows.map(r=>[r.id,r.ids]));
  } catch (error) {
    console.error('Request failed',error.code || error.name);
    if (!res.headersSent) status(500);
  }
}).listen(Number(env.PORT || 4173),env.BIND_HOST || '127.0.0.1');
