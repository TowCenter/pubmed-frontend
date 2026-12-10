import test from "node:test";
import assert from "node:assert/strict";
import { extendCollectionGroups } from "./collection-variants.mjs";

function group(names, papers = new Map(), methods = []) {
  const records = names.map((raw_name, i) => ({
    raw_name, source_id: String(i), entity_id: String(i), role: "author", method: methods[i] || "source"
  }));
  return extendCollectionGroups("Sample", records, papers, []);
}

test("a single initial joins a unique compatible full name", () => {
  assert.deepEqual(group(["C Alford", "Chris Alford", "Kevin Alford"])[0].memberNames,
    ["C Alford", "Chris Alford"]);
});

test("an initial cannot bridge competing full names or conflicting middle initials", () => {
  assert.equal(group(["C Alford", "Chris Alford", "Carol Alford"]).length, 0);
  assert.equal(group(["Chris B Alford", "Chris Alford", "Chris J Alford"]).length, 0);
});

test("different ORCIDs or simultaneous bylines prevent an inferred match", () => {
  const names = ["C Alford", "Chris Alford"];
  assert.equal(group(names, new Map(), ["orcid", "orcid"]).length, 0);
  assert.equal(group(names, new Map([["0", [42]], ["1", [42]]])).length, 0);
});
