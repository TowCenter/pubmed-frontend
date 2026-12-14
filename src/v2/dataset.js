import {slugify,isCollectionVisible} from '../lib/collectionSlug.js';

export const collections = new Map();
export let inventory = [];

export async function loadCollections() {
  const response = await fetch(import.meta.env.BASE_URL + 'collection-inventory.json', {cache:'no-cache'});
  if (!response.ok) throw Error('Collection list unavailable');
  inventory = (await response.json()).filter(row => isCollectionVisible(row.name)).map(row => ({...row, slug:slugify(row.name)}));
  collections.clear();
  for (const row of inventory) if (row.papers) collections.set(row.slug,row.name);
}

export function currentDataset(){
  const slug=new URLSearchParams(location.search).get('dataset');
  return collections.has(slug)?slug:(collections.has('e-cigs')?'e-cigs':collections.keys().next().value);
}

export function changeDataset(value){
  if(!collections.has(value) || value===currentDataset())return;
  const url=new URL(location.href);
  url.searchParams.set('dataset',value);
  history.pushState(null,'',url);
  window.dispatchEvent(new Event('datasetchange'));
}
