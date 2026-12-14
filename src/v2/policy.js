import { industryFunders, policyDOIs } from "./policySample.js";
import {
  forceSimulation,
  forceManyBody,
  forceCollide,
  forceLink,
  forceCenter,
  forceX,
  forceY,
} from "d3-force";

export const metrics = {
  paper: "Papers",
  author: "Authors",
  funder: "Industry funders",
  coi: "Organizations in disclosures",
  source: "Policy publishers",
  document: "Policy documents",
};
export const colors = {
  paper: "#9652b6",
  document: "#148266",
  author: "#254c6f",
  funder: "#de5a35",
  coi: "#de5a35",
  source: "#de5a35",
};
const unique = (items) => [...new Set(items)];
export function preparePilot(rows, authors, orgs) {
  return rows
    .filter((p) => Object.hasOwn(policyDOIs, p.pmid))
    .map((p) => ({
      ...p,
      author: unique(p.authors.map((a) => authors.get(a) || a)),
      coi: unique(p.orgs.map((o) => orgs.get(o) || o)),
      funder: unique((industryFunders[p.pmid] || []).map((o) => orgs.get(o) || o)),
    }));
}

export function policyGraph(sample, papers, metric) {
  const nodes = new Map(),
    edges = new Map();
  function add(kind, name, title, extra = {}) {
    const id = kind + ":" + name;
    if (!nodes.has(id))
      nodes.set(id, {
        id,
        kind,
        title,
        docs: new Set(),
        papers: new Set(),
        peers: new Set(),
        ...extra,
      });
    return nodes.get(id);
  }
  function link(a, b) {
    a.peers.add(b.id);
    b.peers.add(a.id);
    edges.set(JSON.stringify([a.id, b.id]), { source: a.id, target: b.id });
  }
  for (const p of papers) {
    const n = add("paper", p.pmid, p.title, { pmid: p.pmid, record: p });
    n.papers.add(p.pmid);
  }
  for (const doc of sample.documents) {
    const cited = doc.pmids.map((id) => nodes.get("paper:" + id)).filter(Boolean);
    if (!cited.length) continue;
    const d = add("document", doc.id, doc.title, { record: doc });
    d.docs.add(doc.id);
    for (const p of cited) {
      p.docs.add(doc.id);
      d.papers.add(p.pmid);
      link(p, d);
    }
    if (metric === "source") {
      const s = add("source", JSON.stringify([doc.source, doc.country]), doc.source, {
        country: doc.country,
      });
      s.docs.add(doc.id);
      for (const p of cited) s.papers.add(p.pmid);
      link(d, s);
    }
  }
  if (["author", "coi", "funder"].includes(metric)) {
    for (const p of papers) {
      const paper = nodes.get("paper:" + p.pmid);
      for (const name of p[metric]) {
        const n = add(metric, name, name);
        n.papers.add(p.pmid);
        for (const id of paper.docs) n.docs.add(id);
        link(paper, n);
      }
    }
  }
  const list = [...nodes.values()];
  for (const n of list) {
    n.count = n.kind === "document" ? n.papers.size : n.docs.size;
    n.r =
      n.kind === "document"
        ? 3 + Math.sqrt(n.count - 1) * 1.3
        : n.kind === "paper"
          ? 8 + Math.sqrt(n.count) * 0.8
          : 5 + Math.sqrt(n.count) * 0.5;
  }
  const rows = list
    .filter((n) => n.kind === metric)
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title));
  return {
    nodes: list,
    byId: nodes,
    edges: [...edges.values()],
    rows,
    total: list.filter((n) => n.kind === "document").length,
  };
}

// The force simulation mutates only the small pilot's node and link objects.
export function layout(graph) {
  const sim = forceSimulation(graph.nodes)
    .stop()
    .force(
      "link",
      forceLink(graph.edges)
        .id((n) => n.id)
        .distance((e) => (e.source.kind === "paper" && e.target.kind === "document" ? 65 : 92))
        .strength(0.32),
    )
    .force("charge", forceManyBody().strength(-18).distanceMax(190))
    .force("x", forceX(0).strength(0.035))
    .force("y", forceY(0).strength(0.035))
    .force("collide", forceCollide((n) => n.r + 2).iterations(2))
    .force("center", forceCenter(0, 0));
  sim.tick(100);
  const xs = graph.nodes.map((n) => n.x),
    ys = graph.nodes.map((n) => n.y);
  const x = Math.min(-96, ...xs) - 36,
    y = Math.min(-96, ...ys) - 36;
  return {
    ...graph,
    box: [x, y, Math.max(96, ...xs) - x + 36, Math.max(96, ...ys) - y + 36].join(" "),
  };
}
