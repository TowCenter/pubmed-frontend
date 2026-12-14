// Research name groups, not a corporate ownership tree. Match complete
// organization components, never an email domain or a parent-name substring.
const rules = [
  // Research-level company family. Product labels qualify only with an explicit company name.
  ['AlzChem', /^(?:(?:creapure|creavitalis) )?alzchem(?: group| tr?ostberg)?(?: ag| inc| llc| gmbh)?(?: germany| trostberg germany| creapure creavitalis)?$/],
  ['Red Bull GmbH', /^red bull(?: gmbh?)?$/],
  ['Altria Client Services', /^altria client services(?: inc| llc)?$/],
  ['British American Tobacco (Investments) Limited', /^british american tobacco investments(?: limited| ltd)?$/],
  ['Philip Morris Products S.A.', /^philip morris products(?: sa)?$/],
  ['Japan Tobacco Inc.', /^japan tobacco(?: inc(?: tobacco science research center)?)?$/],
  ['JUUL Labs, Inc.', /^juul(?: labs?(?: inc)?| laboratories(?: inc)?| e cigarette company)?$/],
  ['Imperial Brands', /^imperial brands(?: plc| group)?$/],
  ['Fontem US LLC', /^fontem us(?: llc)?$/],
  ['Bidi Vapor LLC', /^bidi vapor(?: llc)?$/],
  ['Kenvue Inc.', /^kenvue(?: inc)?$/],
];
const candidates=/alzchem|red bull|altria client|british american tobacco|philip morris products|japan tobacco|juul|imperial brands|fontem us|bidi vapor|kenvue/i;
function company(raw, affiliation) {
  if (!candidates.test(raw)) return;
  // Addresses also appear in funding and disclosure strings.
  if (/^alzchem(?: tr?ostberg)? (?:ag|gmbh),\s*(?:83308\b|trostberg\b|germany\b|dr\.-albert-frank-)/i.test(raw)
      && !raw.includes(';')) return 'AlzChem';
  const parts = affiliation ? raw.split(/[,;]/) : [raw];
  const hits = new Set();
  for (const part of parts) {
    const key = part.toLowerCase().replaceAll('.', '').replace(/[^a-z0-9]+/g,' ').trim();
    for (const [name, pattern] of rules) if (pattern.test(key)) hits.add(name);
  }
  if (hits.size===1) return [...hits][0];
}

export function companyGroups(groups, excluded, coiNames, affiliations, funding) {
  const observed = new Map(), occupied = new Set(), owners = new Map();
  for (const group of groups) if (group.label==='Org' && !group.id.startsWith('merge:er-')) {
    // An existing manual group can receive address variants. Never choose
    // between multiple manually separated groups for the same company.
    const families = new Set(group.memberNames.map(n=>company(n,false)).filter(Boolean));
    for (const family of families) {
      const matches = company(group.name,false) === family;
      owners.set(family, matches && !owners.has(family) ? group : null);
    }
    occupied.add(group.name);
    for (const id of group.members) occupied.add(id.slice(2));
  }
  function add(raw, affiliation=false) {
    if (!raw || occupied.has(raw)) return;
    const name = company(raw, affiliation);
    if (!name) return;
    const owner = owners.get(name);
    if (owner === null || (!owner && occupied.has(name)) || owner?.droppedMembers?.includes('o:'+raw)) return;
    if (!observed.has(name)) observed.set(name,new Set());
    observed.get(name).add(raw);
  }
  for (const n of coiNames) add(n);
  for (const n of funding.papers.keys()) {
    const variants=funding.aliases?.get(n);
    for(const raw of variants?.length ? variants : [n]) add(raw);
  }
  const seen = new Set();
  for (const rows of Object.values(affiliations)) for (const [,n] of rows) {
    if (!seen.has(n)) add(n,true);
    seen.add(n);
  }
  const overrides=[], replaced=new Set(), claimed=new Set();
  for(const [name,names] of observed){
    const id='merge:er-company-'+name.toLowerCase().replace(/[^a-z0-9]+/g,'-');
    const owner=owners.get(name);
    if(owner)for(const raw of owner.memberNames)names.add(raw);
    const prior=groups.filter(g=>g.label==='Org' && g.id.startsWith('merge:er-') &&
      (g.name===name || g.memberNames?.some(n=>names.has(n))));
    if((excluded.has(id) && !owner?.absorbedSuggestions?.includes(id)) || prior.some(g=>excluded.has(g.id)))continue;
    // Never overwrite a broader existing group or a manually reviewed split.
    if(prior.some(g=>!g.memberNames?.every(n=>company(n,false)===name)))continue;
    for(const g of prior)replaced.add(g.id);
    for(const n of names)claimed.add(n);
    const memberNames=[...names].sort();
    if(owner){
      replaced.add(owner.id);
      overrides.push({...owner,memberNames,members:memberNames.map(n=>'o:'+n),
        absorbedSuggestions:[...new Set([...(owner.absorbedSuggestions||[]),id,...prior.map(g=>g.id)])]});
      continue;
    }
    overrides.push({id,name,label:'Org',memberNames,members:memberNames.map(n=>'o:'+n),
      priorIds:prior.filter(g=>replaced.has(g.id)).map(g=>g.id),provisional:true,
      reason:'Industry name match across funding, affiliations and disclosures. Review the source names before reporting.'});
  }
  return {claimed,overrides,groups:groups.filter(g=>!replaced.has(g.id))};
}
