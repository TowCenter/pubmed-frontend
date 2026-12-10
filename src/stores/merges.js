import { writable, derived } from "svelte/store";
import {selectedCollection,ALL_COLLECTIONS,slugify} from "./collectionFilter.js";
import { selAuthors, selOrgs } from "./sharedFilters.js";

// Node merges (variant org/author names combined into one canonical node) are
// created in the COI network view but shared with the Semantic map, so a
// combined node resolves the same way in both: the map's author/org matching
// and pickers collapse every variant into the canonical name.
//
// Each group: { id, name, label:'Org'|'Author', members:[rawNodeId,...],
//               memberNames:[name,...] }
// memberNames lets the map resolve variants → canonical WITHOUT loading the
// graph. Legacy groups saved before memberNames existed are backfilled by the
// network view once the graph loads.
const KEY = "coi-merges-v1";

function load() {
  try {
    const s = typeof localStorage !== "undefined" && localStorage.getItem(KEY);
    if (s) return JSON.parse(s) || [];
  } catch {
    /* unreadable / blocked storage */
  }
  return [];
}

export const mergeGroups = writable(load());

if (typeof localStorage !== "undefined") {
  mergeGroups.subscribe((groups) => {
    try {
      const value = JSON.stringify(groups);
      if (localStorage.getItem(KEY) !== value) localStorage.setItem(KEY, value);
    } catch {
      /* quota / blocked */
    }
  });
}

/** Build a variant-name → canonical-name map for one node label. */
function buildNameMap(groups, label) {
  const m = new Map();
  for (const g of groups) {
    if (g.label !== label) continue;
    for (const n of variants(g)) m.set(n, g.name);
  }
  return m;
}


function variants(group) {
  return group.memberNames?.length ? group.memberNames : group.members.map(id => id.slice(2));
}
// Start each visit with combined filters. A temporary raw-name comparison
// must not disable groups on later visits. Explicit splits stay persisted.
export const resolutionPreview = typeof location !== "undefined" &&
  new URLSearchParams(location.search).get("resolved") === "1";
export const combinedEnabled = writable(true);
const suggestions = writable([]);
const excludedKey = "coi-split-suggestions-v1";
function exclusions() {
  try { return new Set(JSON.parse(localStorage.getItem(excludedKey) || "[]")); }
  catch { return new Set(); }
}
export const splitSuggestions = writable(exclusions());
splitSuggestions.subscribe(ids => {
  try { localStorage.setItem(excludedKey, JSON.stringify([...ids])); } catch { /* session only */ }
});
let requested = false;
combinedEnabled.subscribe(enabled => {
  if (typeof window === "undefined" || !enabled || requested) return;
  requested = true;
  fetch((import.meta.env?.BASE_URL || "/") + "entity-groups.json", {cache:"no-cache"})
    .then(r => {
      if (!r.ok) throw new Error(r.statusText);
      return r.json();
    })
    .then(groups => suggestions.set(groups))
    .catch(error => { requested = false; console.warn("Combined nodes unavailable",error); });
});
const coiRequests=new Map();
function loadCoiGroups(collection){
  if(!coiRequests.has(collection)){
    const url=(import.meta.env?.BASE_URL||"/")+"coi-groups-"+slugify(collection)+".json";
    const request=fetch(url,{cache:"no-cache"})
      .then(r=>r.ok && r.headers.get("content-type")?.includes("json")?r.json():[])
      .catch(error=>{coiRequests.delete(collection);console.warn("COI groups unavailable",error);return [];});
    coiRequests.set(collection,request);
  }
  return coiRequests.get(collection);
}
export function groupsFor(collectionStore){
  const coiGroups=derived(collectionStore,(collection,set)=>{
    set([]);
    if(typeof window==="undefined" || !collection || collection===ALL_COLLECTIONS)return;
    let active=true;
    loadCoiGroups(collection).then(groups=>{if(active)set(groups);});
    return ()=>{active=false;};
  },[]);
  return derived([mergeGroups,suggestions,combinedEnabled,splitSuggestions,coiGroups,collectionStore],
 ([allManual,auto,enabled,excluded,coi,collection])=>{
  const manual=allManual.filter(g=>!g.collection||g.collection===collection);
  if(!enabled)return manual;
  const result=[...manual];
  const taken=new Set(manual.flatMap(g=>g.members));
  const names=new Set(manual.map(g=>g.label+":"+g.name));
  const blocked=g=>excluded.has(g.id)||g.priorIds?.some(id=>excluded.has(id));
  const legacySplits=new Set(auto.filter(blocked).flatMap(g=>g.members));
  // A split must not cause smaller legacy groups to reappear underneath it.
  for(const g of coi)if(blocked(g))for(const id of g.members)taken.add(id);
  for(const g of [...coi,...auto]){
    const name=g.label+":"+g.name;
    if(blocked(g)||names.has(name)||g.members.some(id=>taken.has(id)||legacySplits.has(id)))continue;
    names.add(name);
    g.members.forEach(id=>taken.add(id));
    result.push(g);
  }
  return result;
});
}
export const effectiveGroups=groupsFor(selectedCollection);
export function authorStores(groups){
  return {
    authorCanonical:derived(groups,g=>buildNameMap(g,"Author")),
    authorAliases:aliases("Author",groups)
  };
}
export const authorCanonical = derived(effectiveGroups, ($g) => buildNameMap($g, "Author"));
export const orgCanonical = derived(effectiveGroups, ($g) => buildNameMap($g, "Org"));

function aliases(label,store=effectiveGroups) {
  return derived(store, groups => new Map(groups.filter(g => g.label === label)
    .map(g => [g.name, variants(g)])));
}
export const authorAliases = aliases("Author");
export const orgAliases = aliases("Org");

// Remap already-selected names when suggestions arrive or a group is changed.
for (const [mapping,selection] of [[authorCanonical,selAuthors],[orgCanonical,selOrgs]]) {
  mapping.subscribe(names => selection.update(values => {
    if (!values.some(v => names.has(v) && names.get(v) !== v)) return values;
    return [...new Set(values.map(v => names.get(v) || v))];
  }));
}
if (typeof window !== "undefined") {
  window.addEventListener("storage", event => {
    if (event.key === KEY) mergeGroups.set(load());
    if (event.key === excludedKey) splitSuggestions.set(exclusions());
  });
}
