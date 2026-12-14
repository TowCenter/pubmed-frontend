import assert from "node:assert/strict";
import test from "node:test";
import { policyGraph, preparePilot, layout } from "../src/v2/policy.js";
const sample = {
  documents: [
    { id: "a", title: "A", source: "Publisher", country: "UK", pmids: ["35543240", "23826093"] },
    { id: "b", title: "B", source: "Publisher", country: "UK", pmids: ["23826093"] },
  ],
};
const papers = preparePilot(
  ["35543240", "23826093", "34758171", "999"].map((pmid) => ({
    pmid,
    title: pmid,
    authors: ["A", "Alias"],
    orgs: ["X"],
  })),
  new Map([["Alias", "A"]]),
  new Map(),
);
test("unchecked papers are excluded while checked zeros are ranked", () => {
  const g = policyGraph(sample, papers, "paper");
  assert.deepEqual(
    g.rows.map((n) => n.count),
    [2, 1, 0],
  );
  assert.equal(g.edges.length, 3);
  assert.equal(g.total, 2);
});
test("policy reach counts a shared document once per author, publisher and organization", () => {
  for (const metric of ["author", "source", "coi"]) {
    const g = policyGraph(sample, papers, metric);
    assert.deepEqual(
      g.rows.map((n) => n.count),
      [2],
    );
  }
  assert.equal(policyGraph(sample, papers, "funder").rows.length, 3);
});
test("filtering removes policy links and re-counts only visible PMIDs", () => {
  const g = layout(policyGraph(sample, papers.slice(0, 1), "document"));
  assert.deepEqual(
    g.rows.map((n) => n.count),
    [1],
  );
  assert.ok(g.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y)));
  assert.equal(policyGraph(sample, [], "paper").total, 0);
});

import {attachPolicy} from '../src/v2/policyLinks.js';
test('policy nodes extend only visible PMIDs and share distinct links',()=>{
  for(const ids of [['35543240','23826093'],['35543240'],[]]){
    const nodes=ids.map((id,slot)=>({slot,id:'p:'+id,x:0,y:0,degree:1}));
    const lookup=new Map(nodes.map(n=>[n.id,n])), links=[];
    const graph=attachPolicy({...sample,papers},nodes,links,lookup,true);
    assert.equal(graph.documents.length,ids.length);
    assert.equal(links.length,ids.length===2?3:ids.length);
    for(const link of links){
      assert.ok(lookup.has(link.source) && link.source.startsWith('p:'));
      assert.equal(lookup.get(link.target).label,'Policy');
      assert.ok(graph.peers.get(link.target).has(link.source));
      assert.equal(nodes[lookup.get(link.target).slot].id,link.target);
    }
  }
});
