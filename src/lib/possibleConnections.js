// Candidate edges stay separate from the identity map. Only direct evidence
// counts. A connection to B and B to C does not imply A and C are related.
export function indexConnections(rows, type, canonical = new Map()) {
  const index = new Map();
  for (const [kind, left, right, reason, count, evidence] of rows) {
    if (kind !== type) continue;
    const a = canonical.get(left) || left, b = canonical.get(right) || right;
    if (a === b) continue;
    for (const [source,target] of [[a,b],[b,a]]) {
      if (!index.has(source)) index.set(source,new Map());
      const links = index.get(source);
      if (!links.has(target) || links.get(target).count < count) {
        links.set(target,{name:target, count, reason:count ? count+' shared coauthor'+(count===1?'':'s') : reason,
          detail:[left,right,reason,...evidence].join(' · ')});
      }
    }
  }
  return index;
}

export function candidates(index,selected,available) {
  const found = new Map();
  for (const source of selected) {
    for (const [target,link] of index?.get(source) || []) {
      if (selected.includes(target) || !available.has(target)) continue;
      if (!found.has(target) || found.get(target).count < link.count)
        found.set(target,{...link,source});
    }
  }
  return [...found.values()].sort((a,b)=>b.count-a.count || a.name.localeCompare(b.name));
}

// Collapse a complete set of mutual alternatives into one review card.
// Overlapping neighborhoods remain separate pairs, never transitive merges.
export function reviewCards(index, available, label, aliases) {
  const neighbors = new Map();
  for (const [name,links] of index) {
    if (!available.has(name)) continue;
    const names = [...links.keys()].filter(n => available.has(n));
    if (names.length) neighbors.set(name,[name,...names].sort());
  }
  const cards = [];
  for (const [name,names] of neighbors) {
    const complete = names.every(n => {
      const others = neighbors.get(n);
      return others?.length === names.length && others.every((v,i)=>v===names[i]);
    });
    if (complete && names[0] !== name) continue;
    for (const other of names) {
      if (other <= name) continue;
      const members = complete ? names : [name,other];
      const links = members.flatMap((a,i)=>members.slice(i+1).map(b=>index.get(a).get(b)));
      const reason = [...new Set(links.map(l=>l.reason))].join(' · ');
      cards.push({label,members,reason,detail:links.map(l=>l.detail).join('\n'),
        search:members.flatMap(n=>[n,...(aliases.get(n)||[])]).join('\n').toLowerCase()});
      if (complete) break;
    }
  }
  return cards.sort((a,b)=>b.members.length-a.members.length || a.members[0].localeCompare(b.members[0]));
}
