import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "./entity-matching.mjs";
const author = (author_id, article_id, full_name, orcid) => ({
  author_id,
  article_id,
  full_name,
  orcid,
});
test("compatible names require a shared collaborator and cannot share a paper", () => {
  const rows = [
    author(1, 1, "Jane Doe"),
    author(2, 2, "J Doe"),
    author(3, 1, "Bob Lee"),
    author(3, 2, "Bob Lee"),
    author(4, 1, "John Doe"),
    author(5, 3, "J Doe"),
  ];
  assert.deepEqual(resolve(rows, [], []).candidates, [
    { a: "a:1", b: "a:2", count: 1 },
    { a: "a:2", b: "a:4", count: 1 },
  ]);
  assert.equal(resolve([...rows, author(2, 1, "J Doe")], [], []).candidates.length, 0);
});
test("ORCID validates checksum and rejects same-paper conflicts", () => {
  const id = "0000-0002-1825-0097";
  const ids = (rows) => new Set(resolve(rows, [], []).records.map((r) => r.entity_id)).size;
  const a = author(1, 1, "Jane Doe", id);
  assert.equal(ids([a, author(2, 2, "J Doe", "https://orcid.org/" + id)]), 1);
  assert.equal(ids([a, author(2, 1, "J Doe", id)]), 2);
  assert.equal(ids([a, author(2, 2, "J Doe", id.slice(0, -1) + "8")]), 2);
});
test("organization suggestions preserve distinct sources and roles", () => {
  const { records } = resolve(
    [],
    [
      { institution_id: 1, role: "funding", name: "3M Co" },
      { institution_id: 2, role: "affiliation", name: "Example University, Boston" },
    ],
    [{ name: "3M Company; 3M" }],
  );
  const group = records.filter((r) => r.block === "org:3m");
  assert.equal(group.length, 3);
  assert.equal(new Set(group.map((r) => r.entity_id)).size, 3);
  assert.equal(records.find((r) => r.source === "2").name, "Example University");
});
