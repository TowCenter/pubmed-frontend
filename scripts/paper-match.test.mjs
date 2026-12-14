import test from "node:test";
import assert from "node:assert/strict";
import { paperMatch } from "./paper-match.mjs";
import { key } from "./entity-matching.mjs";
const orgs = new Map([
  ["A", { aliases: ["aa"] }],
  ["B", { aliases: ["bb"] }],
]);
const work = {
  affiliations: [
    [key("school of medicine boston"), "A"],
    [key("school of medicine london"), "B"],
  ],
  funders: [
    ["agency a", "A"],
    ["agency b", "B"],
  ],
};
test("paper evidence stays bound to the original address", () => {
  assert.deepEqual(paperMatch("School of Medicine, Boston", "affiliation", work, orgs, []), ["A"]);
  assert.deepEqual(paperMatch("School of Medicine", "affiliation", work, orgs, []), []);
});
test("requires a funder match on the PMID and never transfers funding to disclosures", () => {
  assert.deepEqual(paperMatch("AA", "funding", work, orgs, []), ["A"]);
  assert.deepEqual(paperMatch("Other", "funding", work, orgs, []), []);
  assert.deepEqual(paperMatch("Agency A", "disclosure", work, orgs, [{ id: "A" }]), []);
});
