// Require an explicit relationship phrase followed by the named organization.
// The source record supplies the author. These are candidates, not verified facts.
const rules = [
  ['Consulting', /\b(?:consulting (?:fees|services|work)|consultancy (?:fees|payments)|consultants?|consulting|consultancy|consulted|consults) (?:fees )?(?:for|to|from|with|of)\s*$/i],
  ['Employment', /\b(?:employees? (?:of|at)|employed (?:full[- ]time )?(?:by|at)|works? (?:for|at)|salary from)\s*$/i],
  ['Grants', /\b(?:grants?|grant (?:support|funding)|grant[s]? paid to (?:his|her|their) institution) (?:from|by|through)\s*$/i],
  ['Research support', /(?:\b(?:research (?:support|funding|contracts?|funds)|financial support|funding|research sponsorship) (?:from|by)|\b(?:funded|supported|sponsored) by)\s*$/i],
  ['Advisory role', /\b(?:advisory (?:boards?|committees?|panels?)|advis[eo]rs?|board member) (?:of|for|to|with|at)\s*$/i],
  ['Honoraria', /\bhonorari(?:a|um) (?:from|by)\s*$/i],
  ['Speaking', /\b(?:lecture fees?|speaking fees?|speaker['’s]* fees?|speaker['’s]* bureaus?|paid lectures?) (?:from|for|of)\s*$/i],
  ['Equity', /\b(?:stock|shares?|equity|stock options?|shareholders?|stockholders?|ownership interest) (?:in|of|at)\s*$/i],
  ['Royalties', /\broyalties from\s*$/i],
  ['Travel', /\btravel (?:expenses|support|costs|reimbursement|grants?) (?:paid )?(?:from|by)\s*$/i],
  ['Personal fees', /\bpersonal fees? from\s*$/i],
  ['Expert testimony', /\b(?:expert witness|expert testimony|testified) (?:for|on behalf of)\s*$/i],
  ['Nonfinancial support', /\bnon[- ]?financial support from\s*$/i],
  ['Hospitality', /\b(?:hospitality|meals) from\s*$/i]
];
const escape = name => name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const denied = /\b(?:no|not|never|neither|without|denies|denied|unpaid|declined|no longer|didn['’]t|or)\b/i;
export function extractReasons(organizations, proof) {
  const names = [...new Set(organizations.split(';').map(n=>n.trim()).filter(Boolean))];
  const out = new Map(names.map(n=>[n,[]]));
  if (!names.length || !proof) return out;
  const pattern = names.slice().sort((a,b)=>b.length-a.length).map(escape).join('|');
  const matcher = new RegExp('(?<![\\p{L}\\p{N}])(?:'+pattern+')(?![\\p{L}\\p{N}])','giu');
  for (const clause of proof.split(/(?<=[;\n!?])|(?<=\.)(?=\s+[A-Z])/)) {
    let end=0, prior=[];
    for (const hit of clause.matchAll(matcher)) {
      const org = names.find(n=>n===hit[0]) || names.find(n=>n.toLowerCase()===hit[0].toLowerCase());
      const before=clause.slice(end,hit.index);
      end=hit.index+hit[0].length;
      const prefix=before.replace(/\s+/g,' ').replace(/\bthe $/i,'').trimEnd();
      const list=/^\s*(?:,\s*(?:and\s+)?|and\s+|&\s+)$/i.test(before);
      let labels=[];
      if (list) labels=prior;
      else if (!denied.test(prefix)) {
        for(const [label,rule] of rules) {
          if (rule.test(prefix)) labels.push(label);
        }
        if (labels.includes('Nonfinancial support')) labels=labels.filter(l=>l!=='Research support');
        if (labels.includes('Travel')) labels=labels.filter(l=>l!=='Grants');
      }
      prior=labels;
      for (const reason of labels) {
        const rows=out.get(org);
        if (!rows.some(r=>r.reason===reason)) rows.push({reason,evidence:clause.trim()});
      }
    }
  }
  return out;
}
