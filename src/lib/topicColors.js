export const colors = ['#226caf','#bc4780','#8259b3','#078477','#cf6528'];
export const neutral = '#a2adb6';
const normalize = term => term.trim().toLowerCase().replace(/ﬂ/g,'fl').replace(/\s+/g,' ');

// Count each distinct keyword once per group, even when several of that
// group's topics accept it. Classify before filtering to keep colors stable.
export function paperColors(papers,dictionary) {
  const groups=new Map(), lookup=new Map(), byId=new Map();
  for(const topic of dictionary.topics){
    if(!groups.has(topic.group)) groups.set(topic.group,colors[groups.size]);
    for(const {term} of topic.accepted){
      const key=normalize(term);
      if(!lookup.has(key))lookup.set(key,new Set());
      lookup.get(key).add(topic.group);
    }
  }
  for(const paper of papers){
    const votes=new Map();
    for(const term of new Set((paper.keywords||'').split(';').map(normalize))){
      for(const group of lookup.get(term)||[]) votes.set(group,(votes.get(group)||0)+1);
    }
    let high=0,winner=null;
    for(const [group,count] of votes){
      if(count>high){winner=group;high=count;}
      else if(count===high)winner=null;
    }
    byId.set(paper.id,groups.get(winner)||neutral);
  }
  return {groups,byId};
}
