<script>
  import { onMount, onDestroy, createEventDispatcher } from "svelte";
  import {
    forceSimulation, forceManyBody, forceLink, forceCenter, forceCollide,
  } from "d3-force";
  import { zoom as d3zoom, zoomIdentity } from "d3-zoom";
  import { select } from "d3-selection";

  export let nodes = [];
  export let links = [];
  export let highlightIds = null; // Set<string> of directly-selected node ids
  export let hoverId = null;      // node id to highlight from outside (e.g. scatter hover)
  export let expandDepth = 1;     // how many hops out to reveal around a single selected node

  const dispatch = createEventDispatcher();
  const COLORS = { Paper: "#5a7a52", Author: "#254c6f", Org: "#DE5A35" };
  // Lighter shades for nodes with no COI disclosure (plain co-authors and the
  // papers they wrote without disclosing), so the COI signal stays prominent.
  const COLORS_MUTED = { Paper: "#aac6a2", Author: "#9aafc6" };
  // n.coi === false only after the expanded graph is rebuilt; older data (no
  // `coi` field) falls back to the full color, so this stays backward-compatible.
  function nodeColor(n) {
    if (n.coi === false && COLORS_MUTED[n.label]) return COLORS_MUTED[n.label];
    return COLORS[n.label] || "#999";
  }
  // Area represents distinct neighbors in the displayed network.
  function connectionRadius(id, neighbors) {
    return Math.sqrt(Math.max(1, neighbors.get(id)?.size || 0));
  }

  function nodeRadiusLocal(n) {
    const units = connectionRadius(n.id, paintedNeighbors);
    return view.focus ? 4 * units / Math.sqrt(t.k) : 2.6 * units * baseScale;
  }

  let containerEl, canvas, ctx;
  let width = 800, height = 600, dpr = 1;
  let t = zoomIdentity, zoomBehavior;
  let hovered = null;   // node under the cursor
  let pinned = null;    // node clicked to keep its highlight "stuck"
  let baseScale = 1, cx = 0, cy = 0;

  // The node whose highlight is shown: live hover wins, then a pinned (clicked)
  // node, then an external hover (e.g. a dot in the author scatter). Each is only
  // honored if it exists in the current view. Computed at draw time (not a
  // reactive var) so imperative draw() calls always see fresh values.
  function activeHoverNode() {
    if (hovered) return hovered;
    if (pinned && view.byId.has(pinned.id)) return pinned;
    if (hoverId != null && view.byId.has(hoverId)) return view.byId.get(hoverId);
    return null;
  }
  // Redraw when the external hover changes.
  $: if (ctx) { hoverId; draw(); }

  // node-type visibility (toggled from the legend)
  let show = { Paper: true, Author: true, Org: true };
  const relationshipStyles = {
    DISCLOSED_COI: {label: "COI", color: "#b23b58"},
    FUNDED_BY: {label: "Funding", color: "#aa6818"},
    AFFILIATED_WITH: {label: "Affiliation", color: "#1a807f"}
  };
  let hiddenRelationships = new Set();
  let paintedLinks = [], paintedNeighbors = new Map();
  function toggleRelationship(rel) {
    const next = new Set(hiddenRelationships);
    if (next.has(rel)) next.delete(rel);
    else next.add(rel);
    hiddenRelationships = next;
  }
  $: {
    paintedLinks = hiddenRelationships.size ? view.links.filter(l => !hiddenRelationships.has(l.rel)) : view.links;
    paintedNeighbors = hiddenRelationships.size ? buildNeighbors(paintedLinks) : view.neighbors;
    draw();
  }
  function toggle(label) { show = { ...show, [label]: !show[label] }; }

  // Hide low-connection nodes in the overview to clear the periphery of
  // singletons (fixed threshold; nodes with fewer connections aren't shown).
  const minDegree = 4;

  // Directly-selected node ids (from the Author/Org/PMID filters). These stay
  // visible even when their type is hidden via the legend, so e.g. hiding Org
  // leaves only the selected org(s) on screen.
  $: selSet = highlightIds || new Set();

  // Reference show + selSet directly in each reactive block so Svelte re-runs
  // them when either changes (selected nodes survive a hidden type).
  $: fNodes = nodes.filter((n) => show[n.label] || selSet.has(n.id));
  $: visibleIds = new Set(fNodes.map((n) => n.id));
  $: fLinks = links.filter((l) => visibleIds.has(l.source) && visibleIds.has(l.target));

  function buildNeighbors(ls) {
    const m = new Map();
    for (const l of ls) {
      if (!m.has(l.source)) m.set(l.source, new Set());
      if (!m.has(l.target)) m.set(l.target, new Set());
      m.get(l.source).add(l.target);
      m.get(l.target).add(l.source);
    }
    return m;
  }

  // --- the current view: full overview, or a freshly-laid-out focus subgraph ---
  let view = { nodes: [], links: [], byId: new Map(), neighbors: new Map(), focus: false, shared: new Set() };

  $: buildView(highlightIds, fNodes, fLinks, minDegree, expandDepth);

  // Highest-degree node ids — overview labels these (de-overlap trims to fit).
  function topByDegree(nodesArr, k) {
    return [...nodesArr].sort((a, b) => (b.degree || 0) - (a.degree || 0)).slice(0, k).map((n) => n.id);
  }

  function buildView(hi, allNodes, allLinks, minDeg, depth) {
    if (!allNodes.length) {
      view = { nodes: [], links: [], byId: new Map(), neighbors: new Map(), focus: false, shared: new Set(), labelIds: [] };
      draw();
      return;
    }
    const byIdAll = new Map(allNodes.map((n) => [n.id, n]));
    const neighborsAll = buildNeighbors(allLinks);
    const focus = hi && hi.size > 0;

    if (!focus) {
      // Overview = the entire universe (every paper/author/org currently in
      // scope, not just the ones with a COI disclosure — nodeColor() still
      // shades non-disclosing Paper/Author nodes lighter so the COI signal
      // stays visible). Low-degree nodes are dropped to clear the periphery of
      // singletons; that full picture (including singletons) is only revealed
      // when you select a node (the focus branch below).
      const ov = allNodes.filter((n) => (n.degree || 0) >= minDeg);
      const ovById = new Map(ov.map((n) => [n.id, n]));
      const ovLinks = allLinks.filter((l) => ovById.has(l.source) && ovById.has(l.target));
      view = {
        nodes: ov, links: ovLinks, byId: ovById, neighbors: buildNeighbors(ovLinks),
        focus: false, shared: new Set(), labelIds: topByDegree(ov, 200),
      };
      frameAndDraw();
      return;
    }

    // Show only what's relevant to the selection (not every neighbor).
    const selected = [...hi].filter((id) => byIdAll.has(id));
    const labelOf = (id) => byIdAll.get(id)?.label;
    const authorsOf = (id) =>
      [...(neighborsAll.get(id) || [])].filter((nb) => labelOf(nb) === "Author");
    const visible = new Set(selected);
    let shared = new Set();

    if (selected.length >= 2) {
      // Each selected node constrains which AUTHORS are relevant:
      //   selected Author → authors who co-authored with them (+ themselves)
      //   selected Org    → authors who disclosed that org
      //   selected Paper  → authors on that paper
      // Relevant authors must satisfy EVERY selected constraint (intersection),
      // e.g. "authors who disclosed Juul AND co-authored a paper with Polosa".
      const constraintSets = selected.map((id) => {
        if (labelOf(id) === "Author") {
          const co = new Set([id]);
          for (const p of neighborsAll.get(id) || []) {
            if (labelOf(p) === "Paper") for (const a of authorsOf(p)) co.add(a);
          }
          return co;
        }
        const authors = new Set(authorsOf(id));
        if (labelOf(id) === "Org") for (const paper of neighborsAll.get(id) || []) {
          if (labelOf(paper) === "Paper") for (const author of authorsOf(paper)) authors.add(author);
        }
        return authors;
      });
      let relevant = new Set(constraintSets[0]);
      for (let i = 1; i < constraintSets.length; i++)
        relevant = new Set([...relevant].filter((x) => constraintSets[i].has(x)));

      // Author set = selected authors + relevant authors.
      const authorSet = new Set(relevant);
      for (const id of selected) if (labelOf(id) === "Author") authorSet.add(id);
      for (const a of authorSet) visible.add(a);

      // Bridge papers: those co-authored by 2+ of these authors, so the
      // co-authorship links between them are actually drawn.
      const paperCount = new Map();
      for (const a of authorSet) {
        for (const nb of neighborsAll.get(a) || []) {
          if (labelOf(nb) === "Paper") paperCount.set(nb, (paperCount.get(nb) || 0) + 1);
        }
      }
      for (const [pid, c] of paperCount) if (c >= 2) visible.add(pid);

      for (const id of selected) if (labelOf(id) === "Org") {
        for (const paper of neighborsAll.get(id) || []) {
          if (labelOf(paper) === "Paper" && authorsOf(paper).some(a => relevant.has(a))) visible.add(paper);
        }
      }

      // Emphasize the relevant authors (the answer to the cross-filter query).
      shared = new Set([...relevant].filter((id) => !hi.has(id)));
    } else {
      // Single selection: that node + everything within `depth` hops of it
      // (breadth-first). depth=1 is the original direct-neighbor view; higher
      // depths reveal the wider neighborhood a step at a time.
      const hops = Math.max(1, depth || 1);
      let frontier = new Set(selected);
      for (let d = 0; d < hops; d++) {
        const next = new Set();
        for (const id of frontier) {
          for (const nb of neighborsAll.get(id) || []) {
            if (!visible.has(nb)) { visible.add(nb); next.add(nb); }
          }
        }
        if (!next.size) break;
        frontier = next;
      }
    }

    const sub = [...visible].map((id) => ({ ...byIdAll.get(id) })).filter(Boolean);
    const byId = new Map(sub.map((n) => [n.id, n]));
    const subLinks = allLinks.filter((l) => byId.has(l.source) && byId.has(l.target));
    const neighbors = buildNeighbors(subLinks);

    // fresh local layout with strong collision so nodes never overlap
    const simLinks = subLinks.map((l) => ({ source: l.source, target: l.target }));
    const sim = forceSimulation(sub)
      .force("charge", forceManyBody().strength(-260))
      .force("link", forceLink(simLinks).id((d) => d.id).distance(60).strength(0.6))
      .force("center", forceCenter(0, 0))
      .force("collide", forceCollide().radius((d) => 4 * connectionRadius(d.id, neighbors) + 6).iterations(4))
      .stop();
    const ticks = sub.length > 600 ? 120 : 300;
    for (let i = 0; i < ticks; i++) sim.tick();

    view = {
      nodes: sub, links: subLinks, byId, neighbors, focus: true, shared,
      labelIds: sub.filter((n) => n.label !== "Paper").map((n) => n.id),
    };
    frameAndDraw();
  }

  // --- fit current view to the canvas and reset zoom ---
  function fit() {
    if (!view.nodes.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const n of view.nodes) {
      if (n.x < minX) minX = n.x; if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y; if (n.y > maxY) maxY = n.y;
    }
    cx = (minX + maxX) / 2; cy = (minY + maxY) / 2;
    const dx = maxX - minX || 1, dy = maxY - minY || 1;
    baseScale = Math.min(width / dx, height / dy) * 0.88;
  }
  function frameAndDraw() {
    fit();
    if (canvas && zoomBehavior) {
      t = zoomIdentity;
      select(canvas).call(zoomBehavior.transform, zoomIdentity);
    }
    draw();
  }

  const px = (n) => (n.x - cx) * baseScale + width / 2;
  const py = (n) => (n.y - cy) * baseScale + height / 2;

  function resize() {
    if (!containerEl || !canvas) return;
    width = containerEl.clientWidth;
    height = containerEl.clientHeight;
    dpr = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx = canvas.getContext("2d");
    fit();
    draw();
  }

  function draw() {
    if (!ctx) return;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(dpr, dpr);
    ctx.translate(t.x, t.y);
    ctx.scale(t.k, t.k);

    const hov = activeHoverNode();
    const dimByHover = Boolean(hov);
    const onHover = (id) =>
      !dimByHover || id === hov.id || paintedNeighbors.get(hov.id)?.has(id);

    // edges
    ctx.lineWidth = 0.7 / t.k;
    for (const l of paintedLinks) {
      const s = view.byId.get(l.source), d = view.byId.get(l.target);
      if (!s || !d) continue;
      const on = onHover(l.source) && onHover(l.target);
      if (dimByHover && !on) continue;
      const style = relationshipStyles[l.rel];
      ctx.strokeStyle = style?.color || "#718174";
      ctx.globalAlpha = style ? 0.55 : 0.30;
      ctx.beginPath();
      ctx.moveTo(px(s), py(s));
      ctx.lineTo(px(d), py(d));
      ctx.stroke();
    }

    // nodes
    for (const n of view.nodes) {
      ctx.globalAlpha = onHover(n.id) ? 1 : 0.1;
      ctx.fillStyle = nodeColor(n);
      const r = nodeRadiusLocal(n);
      ctx.beginPath();
      ctx.arc(px(n), py(n), r, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Labels are drawn in screen space (after the zoom transform) with greedy
    // de-overlap so text never piles up: higher-degree nodes (and the hovered
    // one) claim space first, and any label that would collide is skipped.
    // Zooming in spreads nodes apart, so more labels appear as you go deeper.
    drawLabels(onHover, hov);
  }

  function drawLabels(onHover, hov) {
    const FONT_PX = 11;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.font = `${FONT_PX}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Candidates: selected + shared (always), then the per-view label set
    // (authors/orgs in focus; top hubs by degree in the overview), plus hovered.
    const ids = [];
    for (const id of selSet) if (view.byId.has(id)) ids.push(id);
    for (const id of view.shared) if (!ids.includes(id)) ids.push(id);
    for (const id of view.labelIds) if (!ids.includes(id)) ids.push(id);
    if (hov && !ids.includes(hov.id)) ids.push(hov.id);

    // Priority order: hovered, then selected, then shared, then by degree
    // (most-connected win the remaining space).
    const rank = (id) =>
      (hov && id === hov.id ? 4 : 0) + (selSet.has(id) ? 2 : 0) + (view.shared.has(id) ? 1 : 0);
    ids.sort((a, b) => {
      const dr = rank(b) - rank(a);
      if (dr) return dr;
      const na = view.byId.get(a), nb = view.byId.get(b);
      return (nb?.degree || 0) - (na?.degree || 0);
    });

    const placed = [];
    const pad = 2;
    const overlaps = (b) =>
      placed.some((p) =>
        b.x1 < p.x2 + pad && b.x2 > p.x1 - pad && b.y1 < p.y2 + pad && b.y2 > p.y1 - pad);

    for (const id of ids) {
      const n = view.byId.get(id);
      if (!n || !onHover(id)) continue;
      const screenR = nodeRadiusLocal(n) * t.k;
      const sx = t.x + t.k * px(n);
      const sy = t.y + t.k * py(n) - screenR - 4;
      if (sx < -80 || sx > width + 80 || sy < -10 || sy > height + 10) continue; // cull off-screen
      const w = ctx.measureText(n.name).width;
      const box = { x1: sx - w / 2, x2: sx + w / 2, y1: sy - FONT_PX, y2: sy };
      // hovered, selected, and shared labels always show
      const forced = (hov && id === hov.id) || selSet.has(id) || view.shared.has(id);
      if (!forced && overlaps(box)) continue;
      placed.push(box);
      ctx.lineWidth = 3; // white halo keeps text legible over dense nodes/edges
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.strokeText(n.name, sx, sy);
      ctx.fillStyle = "#222";
      ctx.fillText(n.name, sx, sy);
    }
    ctx.restore();
  }

  // --- hover / click ---
  function nodeAt(mx, my) {
    const [bx, by] = t.invert([mx, my]);
    let best = null, bestD = Infinity;
    for (const n of view.nodes) {
      const r = nodeRadiusLocal(n) + 3 / t.k;
      const ddx = px(n) - bx, ddy = py(n) - by;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < r * r && d2 < bestD) { bestD = d2; best = n; }
    }
    return best;
  }
  // Report the current highlight (hover, else pinned) so linked views (the
  // author scatter) can highlight the matching dots. Excludes the external
  // hoverId so a scatter→network highlight doesn't echo back.
  function emitHighlight() { dispatch("highlight", hovered || pinned || null); }

  function onMove(e) {
    const rect = canvas.getBoundingClientRect();
    const hit = nodeAt(e.clientX - rect.left, e.clientY - rect.top);
    if (hit !== hovered) { hovered = hit; emitHighlight(); draw(); }
    canvas.style.cursor = hit ? "pointer" : "grab";
  }
  function onLeave() {
    if (hovered) { hovered = null; emitHighlight(); draw(); }
  }
  function onClick(e) {
    const rect = canvas.getBoundingClientRect();
    const hit = nodeAt(e.clientX - rect.left, e.clientY - rect.top);
    if (!hit) { pinned = null; emitHighlight(); dispatch("focuschange", null); draw(); return; } // click empty space clears the pin
    // Ctrl/Cmd+click toggles the node in the shared selection (multi-select).
    if (e.ctrlKey || e.metaKey) { dispatch("nodetoggle", hit); return; }
    // Plain click "sticks" the highlight (node + its neighbours stay lit so you
    // can interact with them) and opens the detail card. Clicking it again unpins.
    pinned = pinned && pinned.id === hit.id ? null : hit;
    emitHighlight();
    draw();
    dispatch("focuschange", pinned); // null when unpinned → card minimizes
    dispatch("nodeclick", hit);
  }

  let ro;
  onMount(() => {
    resize();
    zoomBehavior = d3zoom().scaleExtent([0.1, 14]).on("zoom", (e) => { t = e.transform; draw(); });
    select(canvas).call(zoomBehavior);
    ro = new ResizeObserver(resize);
    ro.observe(containerEl);
  });
  onDestroy(() => ro && ro.disconnect());
</script>

<div class="net" bind:this={containerEl}>
  <canvas bind:this={canvas} on:pointermove={onMove} on:pointerleave={onLeave} on:click={onClick}></canvas>
  <div class="legend">
    <button class:off={!show.Paper} on:click={() => toggle("Paper")} title="Show/hide PMID nodes">
      <i style="background:{COLORS.Paper}"></i>PMID</button>
    <button class:off={!show.Author} on:click={() => toggle("Author")} title="Show/hide Author nodes">
      <i style="background:{COLORS.Author}"></i>Author</button>
    <button class:off={!show.Org} on:click={() => toggle("Org")} title="Show/hide Org nodes (selected orgs stay)">
      <i style="background:{COLORS.Org}"></i>Org</button>
    {#each Object.entries(relationshipStyles) as [rel, style]}
      <button class="edge-key" class:off={hiddenRelationships.has(rel)}
        aria-pressed={!hiddenRelationships.has(rel)} style:--edge-color={style.color}
        on:click={() => toggleRelationship(rel)}>{style.label}</button>
    {/each}
  </div>
</div>

<style>
  .edge-key::before { content:""; width:16px; border-top:3px solid var(--edge-color); border-radius:2px }
  .net { position: relative; width: 100%; height: 100%; min-height: 0; background: var(--cjr-white); overflow: hidden; }
  canvas { display: block; }
  .legend {
    position: absolute; top: 10px; left: 10px; right: 10px; width: fit-content; display: flex; flex-wrap: wrap; gap: 4px 10px;
    background: rgba(255,255,255,0.9); padding: 5px 10px; border-radius: 6px;
    border: 1px solid var(--cjr-border); font-size: 12px;
  }
  .legend button {
    display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
    border: none; background: none; font: inherit; font-size: 12px; color: var(--cjr-text);
    padding: 1px 2px; border-radius: 4px;
  }
  .legend button:hover { background: var(--cjr-bg); }
  .legend button.off { opacity: 0.4; text-decoration: line-through; }
  .legend i { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }

</style>
