// One overview and a bounded set of focus layouts per dataset. A changed
// node order, edge list or seed layout invalidates both kinds of positions.
export async function layoutCache(slug,snapshot,layout){
  try{
    const encode=new TextEncoder();
    const digest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.');
    const signature=(await Promise.all([
      encode.encode(typeof layout==='string'?layout:JSON.stringify(layout)),
      encode.encode(JSON.stringify(snapshot.ids)),snapshot.source,snapshot.target,snapshot.rel
    ].map(digest))).join('/');
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('pubmed-v2-layouts',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('positions');
      req.onsuccess=()=>resolve(req.result);
      req.onerror=req.onblocked=()=>reject(req.error);
    });
    db.onversionchange=()=>db.close();
    const key=kind=>'packed-v4:'+slug+':'+kind;
    function read(kind){
      return new Promise(resolve=>{
        const req=db.transaction('positions').objectStore('positions').get(key(kind));
        req.onsuccess=()=>resolve(req.result?.signature===signature?req.result.value:null);
        req.onerror=()=>resolve(null);
      });
    }
    function save(kind,value){
      try{
        const tx=db.transaction('positions','readwrite');
        tx.onerror=e=>e.preventDefault();
        tx.objectStore('positions').put({signature,value},key(kind));
      }catch{/* Storage disabled or full. Keep the in-memory layout. */}
    }
    const [overview,recent]=await Promise.all([read('overview'),read('focus')]);
    return {overview,recent,save};
  }catch{return null;}
}
