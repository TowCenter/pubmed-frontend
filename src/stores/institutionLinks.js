import { derived } from "svelte/store";
import { selectedCollection } from "./collectionFilter.js";
import { institutionLinks } from "../lib/institutionLinks.js";
import { unpack } from "../lib/compact.js";

const empty = new Map();
let energyRequest;
async function load(file) {
  const response = await fetch(import.meta.env.BASE_URL + file);
  if (!response.ok) throw new Error("Could not load " + file);
  return response.json();
}
export const institutionsByPaper = derived(selectedCollection, (collection, set) => {
  set(empty);
  if (collection !== "Energy Drinks") return;
  let active = true;
  energyRequest ??= Promise.all([load("institutions-energy-drinks.json"), load("author-affiliations-energy-drinks.json")])
    .then(([groups, packed]) => institutionLinks(groups, unpack(packed)))
    .catch(error => { energyRequest = null; throw error; });
  energyRequest.then(result => { if (active) set(result); }).catch(error => console.error(error));
  return () => { active = false; };
}, empty);
