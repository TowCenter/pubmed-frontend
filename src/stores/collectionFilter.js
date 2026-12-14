import { writable } from "svelte/store";

export { slugify, collectionForSlug } from "../lib/collectionSlug.js";

// Which collection (e.g. "E-Cigs", "Creatine") the whole app is scoped to.
// "All" is the sentinel for "nothing chosen yet" — the app requires a real
// selection before showing any data (see App.svelte's gate), it's never a
// legitimate "show everything" end-state.
export const ALL_COLLECTIONS = "All";
export const selectedCollection = writable(ALL_COLLECTIONS);
