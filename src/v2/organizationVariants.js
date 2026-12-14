import {normalizeInstitution} from '../lib/institutionSearch.js';

function signature(name) {
  const key = normalizeInstitution(name.replaceAll('.', '').replaceAll('&', ' and '))
    .replace(/^the /, '').replace(/(?: (?:inc|incorporated|llc|ltd|limited|gmbh|corp|corporation))+$/, '');
  return key.length >= 5 ? key : null;
}

function universities(address) {
  if (!/university/i.test(address) || /hospital|health system|medical center|\b(?:university of california|university of texas|state university of new york)\s*,/i.test(address)) return;
  const names = address.replace(/\.\s+\S+@\S+/g, '').split(/[,;]/).map(s => s.trim().replace(/^\d+\s*/, '').replace(/\.$/, ''))
    .filter(s => /^(?:university of .+|.+ university)$/i.test(s) && !/department|school of|faculty of|@|https?:/i.test(s));
  return [...new Set(names)];
}

// Use one editable group across disclosure, funding and affiliation records.
// Distinct registry identities and manually edited groups stay separate.
export function groupVariants(result, excluded, disclosures, affiliations, funding) {
  const owners = new Map(), buckets = new Map();
  for (const group of result.groups) {
    if (group.label !== 'Org') continue;
    for (const name of [group.name, ...group.memberNames]) {
      const key = signature(name);
      if (owners.has(key) && owners.get(key) !== group) owners.set(key, null);
      else owners.set(key, group);
    }
  }
  const seen = new Set();
  function collect(raw, address = false) {
    if (!raw || seen.has(raw)) return;
    seen.add(raw);
    const labels = address ? universities(raw) : null;
    if (result.canonical.has(raw) && !(labels?.length > 1)) return;
    if (labels?.length) {
      for (const label of labels) add(raw, label);
    } else add(raw, raw);
  }
  function add(raw, label) {
    const key = signature(label);
    if (!key || owners.get(key) === null || owners.get(key)?.memberNames.includes(raw)) return;
    if (!buckets.has(key)) buckets.set(key, {name:label, variants:[]});
    const bucket = buckets.get(key);
    if (label.length < bucket.name.length) bucket.name = label;
    if (bucket.variants.at(-1) !== raw) bucket.variants.push(raw);
  }
  for (const name of disclosures) collect(name);
  for (const name of funding.papers.keys()) collect(name);
  for (const rows of Object.values(affiliations)) for (const [,name] of rows) collect(name, true);
  for (const [key, {name, variants}] of buckets) {
    const owner = owners.get(key);
    if (owner && !owner.id.startsWith('merge:er-')) continue;
    if (!owner && variants.length < 2 && name === variants[0]) continue;
    const id = owner?.id || 'merge:er-spelling-' + key;
    if (excluded.has(id)) continue;
    const group = owner || {id, name, label:'Org', provisional:true,
      reason:'Matching organization spelling or university in affiliation addresses.'};
    group.memberNames = [...(owner?.memberNames || []), ...variants];
    group.members = group.memberNames.map(n => 'o:' + n);
    if (!owner) result.groups.push(group);
    result.aliases.set(group.name, [...new Set([...(result.aliases.get(group.name) || []), ...variants])]);
    for (const raw of variants) result.canonical.set(raw, group.name);
  }
}

// Keep overlapping memberships explicit. Only organizations can have multiple owners.
export function sharedOrganizations(groups) {
  const first = new Map(), shared = new Map();
  for (const group of groups) {
    if (group.label !== 'Org') continue;
    for (const raw of group.memberNames) {
      if (!first.has(raw)) first.set(raw, group.name);
      else if (first.get(raw) !== group.name) {
        if (!shared.has(raw)) shared.set(raw, [first.get(raw)]);
        shared.get(raw).push(group.name);
      }
    }
  }
  return shared;
}

// Expand only shared rows before the graph's one-to-one merge step.
export function expandShared(source, groups, shared) {
  if (!shared.size) return {source, groups};
  const expand = raw => shared.get(raw) || [raw];
  const teams = {};
  for (const [pmid, team] of Object.entries(source.teams)) {
    teams[pmid] = team.map(([author, orgs]) => [author, [...new Set(orgs.flatMap(expand))]]);
  }
  const affiliations = {};
  for (const [pmid, rows] of Object.entries(source.affiliations)) {
    affiliations[pmid] = rows.flatMap(([author, raw]) => expand(raw).map(org => [author, org]));
  }
  const graphGroups = groups.map(group => {
    if (group.label !== 'Org' || !group.memberNames.some(n => shared.has(n))) return group;
    const members = group.members.filter(id => !shared.has(id.slice(2)));
    return {...group, members:[...new Set([...members, 'o:' + group.name])]};
  });
  return {source:{...source, teams, affiliations}, groups:graphGroups};
}
