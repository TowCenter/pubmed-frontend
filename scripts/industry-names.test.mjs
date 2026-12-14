import test from "node:test";
import assert from "node:assert/strict";
import { industryName, inProof } from "./industry-names.mjs";
test("groups variants without absorbing unrelated names", () => {
  assert.equal(industryName("AlzChem GmbH"), "AlzChem");
  assert.equal(industryName("Alzchem Group AG"), "AlzChem");
  assert.equal(industryName("AlzChem advisory board"), undefined);
  assert.equal(industryName("Bristol-Myers Squibb"), industryName("BMS"));
  assert.notEqual(industryName("Merck"), industryName("MSD"));
  assert.notEqual(industryName("Merck"), industryName("Merck Serono"));
});
test("uses whole words in the attached passage", () => {
  assert(inProof("GSK", "Fees from GSK, Pfizer and others."));
  assert(!inProof("GSK", "ABGSK"));
  assert(!inProof("Pfizer", null));
});
