import { copyFileSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { slugify } from "../src/lib/collectionSlug.js";
import { publishedCollections } from "./published-collections.mjs";
import Papa from "papaparse";
const paperIds = new Set(), graphIds = new Set();
for (const collection of publishedCollections) {
  const csv = readFileSync("dist/data-with-xy-"+slugify(collection)+".csv","utf8");
  const rows = Papa.parse(csv,{header:true,skipEmptyLines:true});
  if (rows.meta.fields.some(k => /policy|overton/i.test(k))) throw Error("Unexpected policy data column");
  for (const row of rows.data) {
    if (!row.collections.split("; ").every(c => publishedCollections.includes(c))) throw Error("Unexpected CSV membership");
    paperIds.add(row.pmid);
  }
}
for (const section of ["core","extended"]) {
  const {nodes} = JSON.parse(readFileSync("dist/coi-graph-"+section+".json","utf8"));
  for (const node of nodes) if (node.label === "Paper") {
    if (!node.collections.length || !node.collections.every(c => publishedCollections.includes(c))) throw Error("Unexpected graph membership");
    graphIds.add(node.name);
  }
}
if (graphIds.size !== paperIds.size || [...graphIds].some(id => !paperIds.has(id))) throw Error("Graph/CSV PMID mismatch");
console.log("Verified",paperIds.size,"published PMIDs across the CSVs and graph.");
const catalog = JSON.parse(readFileSync("dist/collections.json","utf8"));
if (JSON.stringify([...catalog].sort()) !== JSON.stringify([...publishedCollections].sort()) ||
    readdirSync("dist").some(file => /creatine|overton|policy/i.test(file) || (file.startsWith("v2") && !/^v2(?:$|-(?:energy-drinks|e-cigs|(?:types|affiliations|network|layout)(?:-energy-drinks)?)\.json$)/.test(file)))) {
  throw Error("Unexpected collection or artifact in V1 release.");
}
copyFileSync("dist/index.html","dist/404.html");
for (const name of catalog) {
  const dir = "dist/"+slugify(name);
  mkdirSync(dir,{recursive:true});
  copyFileSync("dist/index.html",dir+"/index.html");
}
