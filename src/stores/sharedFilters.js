import {buildInstitutionOptions} from "../lib/institutionSearch.js";
import { writable, derived } from "svelte/store";

// Selection state shared across the Semantic map and COI network views.
// Selecting an author / organization / PMID in either view highlights the same
// articles on the map and focuses the same nodes in the network. Values are the
// exact name/PMID strings used by both data sources (the CSV's author/coi_org
// fields and the graph's Author/Org/Paper node names match exactly).
export const selAuthors = writable([]);
export const selOrgs = writable([]);
export const selPmids = writable([]);

// PMIDs currently passing the map's date range / "Highlight by value" /
// search filters (collection + search-in-filter-mode are already reflected
// in this set too, since they narrow the map's data before these run). The
// COI network filters its nodes down to just these papers, so it reacts to
// the same filtering the map's dots do. Deliberately excludes the linked
// Author/Org/PMID selection above (selAuthors/selOrgs/selPmids) — that's
// already shared and drives the graph's own focus/expand-depth view instead
// of a hard filter, so folding it in here would double-apply it and break
// that feature. null = not computed yet (e.g. before the CSV loads) = no
// restriction.
const activePapers = writable(null);
let lastPapers = null;
export const mapActivePmids = {
  subscribe:activePapers.subscribe,
  set(next){
    if(lastPapers && next && lastPapers.size===next.size){
      let equal=true;
      for(const id of next)if(!lastPapers.has(id)){equal=false;break;}
      if(equal)return;
    }
    lastPapers=next;
    activePapers.set(next);
  }
};

/** Clear every shared selection (used by both views' "clear/reset" actions). */
export function clearSharedFilters() {
  selAuthors.set([]);
  selOrgs.set([]);
  selPmids.set([]);
}

// Paper-level provenance for the relationship projections.
export const networkArticles = writable([]);

// Paper-level metadata filters persist while switching map/network tabs.
export const institutionSearch = writable({funding:[], affiliations:[]});

import {selectedCollection, ALL_COLLECTIONS, slugify} from "./collectionFilter.js";
const groups = derived(selectedCollection, (name,set)=>{
  set(null);
  if (!name || name===ALL_COLLECTIONS) return;
  const controller=new AbortController();
  fetch(import.meta.env.BASE_URL+'institutions-'+slugify(name)+'.json',{signal:controller.signal,cache:'no-cache'})
    .then(r=>r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : null)
    .then(data=>{if(!controller.signal.aborted && Array.isArray(data)) set(data);})
    .catch(e=>{if(!controller.signal.aborted) console.warn('Using original institution names',e);});
  return ()=>controller.abort();
},null);
const emptyOptions=buildInstitutionOptions([]);
export const institutionOptions = derived([networkArticles,groups], ([rows,data],set)=>{
  if(data?.length || rows.length<10000 || typeof Worker==='undefined'){
    set(buildInstitutionOptions(rows,data));
    return;
  }
  // Only send the three fields needed for indexing. A dataset switch or a
  // resolved index arriving cancels any outstanding fallback computation.
  set({...emptyOptions,loading:true});
  let worker;
  try {
    worker=new Worker(new URL('../lib/institutionWorker.js',import.meta.url),{type:'module'});
    worker.onmessage=event=>{worker.terminate();set(event.data);};
    worker.onerror=()=>{worker.terminate();set(buildInstitutionOptions(rows));};
    worker.postMessage(rows.map(({pmid,funding,affiliations})=>({pmid,funding,affiliations})));
    return ()=>worker.terminate();
  } catch {
    worker?.terminate();
    set(buildInstitutionOptions(rows));
  }
},emptyOptions);

// A null selection leaves unclassified papers visible.
export const rankingFilter = writable(null);
