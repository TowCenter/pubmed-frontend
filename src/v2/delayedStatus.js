// Treat filtering and selection as a single busy interval.
export function delayedStatus(set, clock=globalThis){
  let busy=false,timer;
  return active=>{
    if(active===busy)return;
    busy=active;
    if(active)timer=clock.setTimeout(()=>set(true),300);
    else{clock.clearTimeout(timer);set(false);}
  };
}
