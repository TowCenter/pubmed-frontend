// These are text cues, never an attribution to a specific author or organization.
const terms = [
  ['Consulting', /\bconsult(?:ant(?:s|ships?)?|ing|ancy|ancies|ation fees?)\b/i],
  ['Employment', /\b(?:employ(?:ee|ees|ment|ed)|works? for)\b/i],
  ['Grants', /\bgrants?\b/i],
  ['Research support', /\b(?:research (?:funding|support|contracts?)|funded by|funding from|financial support)\b/i],
  ['Advisory role', /\b(?:advisory (?:boards?|panels?|committees?)|advis[eo]rs?|board member)\b/i],
  ['Honoraria', /\bhonorari(?:a|um)\b/i],
  ['Speaking', /\b(?:speaker[s’']* (?:bureaus?|fees?)|speaking fees?|lecture fees?|paid lectures?)\b/i],
  ['Equity', /\b(?:stocks?|stockholders?|shareholders?|shares|equity)\b/i],
  ['Patents', /\bpatents?\b/i],
  ['Royalties', /\broyalt(?:y|ies)\b/i],
  ['Travel', /\btravel (?:expenses|support|costs|reimbursement|grants?)\b/i],
  ['Personal fees', /\bpersonal fees?\b/i],
  ['Expert testimony', /\b(?:expert (?:witness|testimony)|testified)\b/i],
  ['Nonfinancial support', /\bnon[- ]?financial support\b/i]
];
const matcher = new RegExp(terms.map(([,pattern])=>pattern.source).join('|'),'gi');
export function disclosureTerms(text = '') {
  const labels = new Set(), parts = [];
  let start = 0;
  for (const match of text.matchAll(matcher)) {
    const [label] = terms.find(([,pattern])=>pattern.test(match[0]));
    labels.add(label);
    parts.push({text:text.slice(start,match.index)}, {text:match[0],label});
    start = match.index + match[0].length;
  }
  parts.push({text:text.slice(start)});
  return {labels:[...labels],parts};
}

// Match names as whole phrases. Preserve all original characters and offsets.
export function selectedTerms(row, selected, canonical, aliases) {
  const text = row.proof || '';
  if (!selected.length) return disclosureTerms(text);
  const names = row.names.filter(name => selected.includes(name));
  const variants = new Map();
  for (const name of row.names) {
    for (const raw of [name,...(aliases.get(name)||[])]) variants.set(raw.toLowerCase(),name);
  }
  for (const raw of row.organizations.split(';').map(s=>s.trim()).filter(Boolean))
    variants.set(raw.toLowerCase(),canonical.get(raw)||raw);
  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const pattern = [...variants.keys()].filter(Boolean).sort((a,b)=>b.length-a.length).map(escape).join('|');
  const regex = new RegExp('(?<![\\p{L}\\p{N}])(?:'+pattern+')(?![\\p{L}\\p{N}])','giu');
  const parts = [], labels = new Set();
  for (const clause of text.split(/(?<=[;\n!?])|(?<=\.)(?=\s+[A-Z])/).filter(Boolean)) {
    const hits = [...clause.matchAll(regex)];
    const organizations = new Set(hits.map(hit=>variants.get(hit[0].toLowerCase())));
    const matches = hits.filter(hit=>names.includes(variants.get(hit[0].toLowerCase())));
    if (!matches.length) { parts.push({text:clause}); continue; }
    const spans = matches.map(hit=>({index:hit.index,text:hit[0],org:true}));
    if (organizations.size===1 && !/\b(?:no|not|never|neither|without|denies|unpaid)\b/i.test(clause)) {
      const name = variants.get(matches[0][0].toLowerCase());
      for (const hit of clause.matchAll(matcher)) {
        if (spans.some(s=>hit.index<s.index+s.text.length && hit.index+hit[0].length>s.index)) continue;
        const label = terms.find(([,pattern])=>pattern.test(hit[0]))[0];
        labels.add(name+' · '+label);
        spans.push({index:hit.index,text:hit[0],label});
      }
    }
    let pos=0;
    for(const span of spans.sort((a,b)=>a.index-b.index)){
      parts.push({text:clause.slice(pos,span.index)},span);
      pos=span.index+span.text.length;
    }
    parts.push({text:clause.slice(pos)});
  }
  return {labels:[...labels],parts};
}
