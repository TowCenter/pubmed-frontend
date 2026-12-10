// Match against the original text without rewriting punctuation or whitespace.
export function statementParts(text,entries,aliases){
  const spans=[];
  const lower=text.toLowerCase();
  const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  for(const entry of entries){
    const variants=[...new Set([entry.raw,entry.org,...(aliases.get(entry.org)||[])])]
      .filter(n=>n && lower.includes(n.toLowerCase())).sort((a,b)=>b.length-a.length);
    if(!variants.length)continue;
    const pattern=new RegExp('(?<![\\p{L}\\p{N}])(?:'+variants.map(escape).join('|')+')(?![\\p{L}\\p{N}])','giu');
    const hits=[...text.matchAll(pattern)];
    for(const hit of hits)spans.push({start:hit.index,end:hit.index+hit[0].length,kind:'org'});
  }
  const parts=[];
  let cursor=0;
  for(const span of spans.sort((a,b)=>a.start-b.start || b.end-a.end)){
    if(span.start<cursor)continue;
    if(span.start>cursor)parts.push({text:text.slice(cursor,span.start)});
    parts.push({kind:span.kind,text:text.slice(span.start,span.end)});
    cursor=span.end;
  }
  if(cursor<text.length)parts.push({text:text.slice(cursor)});
  return parts;
}

// Keep the organization visible even in long, multi-author statements.
export function disclosureExcerpt(rows,papers,aliases){
  for(const row of rows){
    const text=papers.get(row.pmid)?.disclosure;
    if(!text)continue;
    const source=row.proof && text.includes(row.proof)?row.proof:text;
    const parts=statementParts(source,[row],aliases);
    const hit=parts.findIndex(p=>p.kind==='org');
    if(hit<0)continue;
    const before=parts.slice(0,hit).map(p=>p.text).join('');
    const after=parts.slice(hit+1).map(p=>p.text).join('');
    return {pmid:row.pmid,org:row.org,name:parts[hit].text,
      before:(before.length>82?'…':'')+before.slice(-82),
      after:after.slice(0,65)+(after.length>65?'…':'')};
  }
  return null;
}
