import { writable, derived } from "svelte/store";
import { authorCanonical, orgCanonical } from "./merges.js";
import { indexConnections } from "../lib/possibleConnections.js";
const rows = writable([]);
fetch(import.meta.env.BASE_URL + "entity-resolution.json")
  .then(r => { if (!r.ok) throw Error(r.statusText); return r.json(); })
  .then(d => rows.set(d.review))
  .catch(error => console.warn("Possible connections unavailable",error));
export const possibleAuthors = derived([rows,authorCanonical],([r,m])=>indexConnections(r,"Author",m));
export const possibleOrgs = derived([rows,orgCanonical],([r,m])=>indexConnections(r,"Org",m));
export const rawConnections = derived(rows,r=>({
  Author:indexConnections(r,"Author"),Org:indexConnections(r,"Org")
}));
