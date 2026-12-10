// Intern repeated institution strings and registry metadata across the snapshot.
export function packAffiliations(links){
  const index=new Map();
  const rows={};
  for(const [pmid,entries] of Object.entries(links)){
    rows[pmid]=entries.map(([author,name])=>{
      if(!index.has(name))index.set(name,index.size);
      return [author,index.get(name)];
    });
  }
  return {organizations:[...index.keys()],rows};
}
export function packTypes(entries){
  const registry=[],index=new Map();
  const rows=entries.map(([raw,name,id,types])=>{
    const key=JSON.stringify([name,id,types]);
    if(!index.has(key)){
      index.set(key,registry.length);
      registry.push([name,id,types]);
    }
    return [raw,index.get(key)];
  });
  return {registry,rows};
}
export function unpack(data){
  if(!data.rows)return data;
  if(data.registry){
    for(const row of data.rows)row.splice(1,1,...data.registry[row[1]]);
  }else if(data.organizations){
    for(const entries of Object.values(data.rows)){
      for(const row of entries)row[1]=data.organizations[row[1]];
    }
  }else return data;
  return data.rows;
}
