<script>
  import {degreeColor,distances,baseColors} from '../v2/degreeColors.js';
  export let shades=null;
  $: palette=shades && [0,1,2,3].map(d=>Object.fromEntries(Object.keys(baseColors).map(k=>[k,degreeColor(k,d,shades)])));
  $: if(canvas){palette;draw();}

  import {networkMotion} from '../v2/networkMotion.js';
  import {createNetworkGL} from '../v2/networkGL.js';
  let gpuCanvas,gpu,gpuFailed=false;
  function loseGPU(event){
    event.preventDefault();
    gpu=null;gpuFailed=true;invalidate();
  }
  function restoreGPU(){gpuFailed=false;invalidate();}
  function renderGPU(dim){
    if(!workerScope || !view.nodes.length || gpuFailed){
      gpu?.reset();
      return false;
    }
    try{
      gpu ??= createNetworkGL(gpuCanvas);
      if(!gpu){gpuFailed=true;return false;}
      return gpu.render(view,{motion,edgeIndices:workerScope.edgeIndices,palette,sizes,width,height,dpr,t,cx,cy,baseScale,searchPmids,matchedNodes,show,dim});
    }catch(error){
      console.warn('Using Canvas for the network',error);
      gpu?.destroy();gpu=null;gpuFailed=true;
      return false;
    }
  }
  import {packNodes} from '../v2/packNodes.js';
  import {overview,overviewRadius,connectionRadius} from '../v2/overview.js';
  import { networkIndex } from "../lib/networkIndex.js";
  import { searchNetwork } from "../lib/networkSearch.js";
  import { onMount, onDestroy, createEventDispatcher } from "svelte";
  import {
    forceSimulation, forceManyBody, forceLink, forceCenter, forceCollide, forceX, forceY,
  } from "d3-force";
  import { zoom as d3zoom, zoomIdentity } from "d3-zoom";
  import { select } from "d3-selection";

  import { spaceFocus, focusRadius } from "../lib/focusSpacing.js";
  import { authorIntersection, modes, withTeams, organizationView, neighborhood } from "../lib/relationshipViews.js";
  import { networkContext } from "../lib/networkContext.js";
  export let evidenceIndex;
  export let sizeBy = "connections";
  export let showContext = true;
  import { metrics, rankedPapers } from "../lib/scite.js";
  export let scite = {}, sciteMetric = "total", sciteState = "";
  import DisclosureReasons from "./DisclosureReasons.svelte";
  import { mapActivePmids } from "../stores/sharedFilters.js";
  import CitationKey from "./CitationKey.svelte";
  import {intentColors, pairKey} from "../lib/citationIntent.js";
  export let intents = new Map();
  export let mode = "all";
  export let viewKind = null;
  export let disclosurePmids = null;
  // Canvas style writes dirty ctx in Svelte. Watching ctx here would reset
  // the progressive dot layer on every frame, even when filters are idle.
  $: if (canvas) { intents; draw(); }
  let collapsed = false;

  $: if (canvas) { sizeBy; peerCounts; invalidate(); }
  $: peerCounts = sizeBy === "disclosers" && !teams ? countPeers(evidenceIndex) : null;
  function countPeers(index) {
    const counts = new Map();
    const direct = new Set();
    for (const node of index.byId.values()) if (node.label === "Org")
      for (const id of index.neighbors.get(node.id) || []) direct.add(id);
    for (const node of index.byId.values()) if (node.label === "Author") {
      const peers = new Set();
      for (const id of index.neighbors.get(node.id) || []) if (index.byId.get(id)?.label === "Paper")
        for (const peer of index.neighbors.get(id) || []) if (peer !== node.id && direct.has(peer)) peers.add(peer);
      counts.set(node.id, peers.size);
    }
    return counts;
  }
  function metric(n) {
    if (sizeBy === "disclosers") return n.discloserCount ?? n.disclosingPeers ?? peerCounts?.get(n.id) ?? 0;
    return n[sizeBy] || 0;
  }
  export let teams = null;
  export let nodes = [];
  export let nodeLookup = null;
  export let workerScope = null;
  export let spotlight = null;
  $: if(canvas){spotlight;draw();}
  export let links = [];
  export let highlightIds = null; // Set<string> of directly-selected node ids
  export let hoverId = null;      // node id to highlight from outside (e.g. scatter hover)
  export let expandDepth = 1;     // how many hops out to reveal around a single selected node

  const dispatch = createEventDispatcher();
  const COLORS = { Paper: "#939da7", Author: "#80b5df", Policy:"#148266", Org: "#DE5A35" };
  // Lighter shades for nodes with no COI disclosure (plain co-authors and the
  // papers they wrote without disclosing), so the COI signal stays prominent.
  const LIGHT = {Author:"#80b5df",Org:"#f4a477",Paper:"#c19bda"};
  const COLORS_MUTED = { Paper: "#939da7", Author: "#20a58b" };
  // n.coi === false only after the expanded graph is rebuilt; older data (no
  // `coi` field) falls back to the full color, so this stays backward-compatible.
  const roleColors = {organization: COLORS.Org, direct:"#174b87", collaborator:"#20a58b", third:"#9060af"};
  function nodeColor(n) {
    if (mode === "citations") {
      const value = scite[n.name]?.[sciteMetric];
      if (!Number.isFinite(value)) return "#a5abb2";
      return value === 0 ? "#b3dce8" : "#11659b";
    }
    if (n.role) return roleColors[n.role];
    if (viewKind && n.label==="Paper")return LIGHT.Paper;
    if (viewKind && n.label==="Author" && n.coi===false)return LIGHT.Author;
    if (n.coi === false && COLORS_MUTED[n.label]) return COLORS_MUTED[n.label];
    return COLORS[n.label] || "#999";
  }
  // Size multiplier: directly-selected nodes are biggest, then nodes shared by
  // 2+ selections (e.g. co-authored papers), then scaled by degree so the most
  // connected hubs stand out from the crowd.
  function nodeScale(n) {
    if (selSet.has(n.id)) return 2.6;
    if (view.shared.has(n.id)) return 1.9;
    return Math.min(2.2, 1 + Math.sqrt(n.degree || 0) / 8);
  }

  // Drawn node radius in pre-zoom (px) space; screen radius = this × t.k.
  // Overview nodes are sized to their layout collision footprint (× baseScale)
  // so they can NEVER overlap at any zoom — they scale with the view like a map.
  // Focus nodes keep a roughly constant screen size (few nodes, no crowding).
  const OVERVIEW_DOT = 0.9; // fraction of the collision footprint to draw (≤~1.05 stays overlap-free)
  const categories=[['Author','Authors'],['Paper','Papers'],['Org','Organizations']];
  let sizes={Author:1,Paper:1,Org:1};
  let legendTimer;
  function reflowLegend(delay=0){
    if(!workerScope)return;
    clearTimeout(legendTimer);
    legendTimer=setTimeout(()=>{
      const defaults=categories.every(([key])=>requestedShow[key]);
      dispatch('legendchange',defaults?null:{show:requestedShow});
    },delay);
  }
  function nodeRadiusLocal(n) {
    return baseRadius(n)*(workerScope?sizes[n.label]:1)
      +(motion?motion.delta[n.slot*3+2]*motion.left*lastFrame.radiusScale/t.k:0);
  }
  function baseRadius(n) {
    if (mode === "citations") {
      const count = scite[n.name]?.[sciteMetric] ?? 0;
      const weight = Math.log1p(count) / Math.log1p(maxScite);
      if (view.compact) return Math.min(14*baseScale,(4+7*weight)/Math.sqrt(t.k));
      return view.focus ? focusRadius(4 + 6*weight,baseScale,t.k) : (4 + 10*weight)*baseScale;
    }
    const custom = n.label === "Author" && sizeBy !== "connections";
    const weight = custom ? Math.min(1, 0.25 + Math.log2(1+metric(n))/9) : 1;
    if (view.orgFocus) {
      const size = custom ? 13 * weight : n.role==="organization" ? 12 : n.role==="direct" ? 7 : Math.min(13, 4.5 + 2 * Math.log2(n.discloserCount || 1));
      return Math.min(size / Math.sqrt(t.k), baseScale * size);
    }
    if(workerScope && view.focus){
      const size=connectionRadius(n);
      return Math.min(size/Math.sqrt(t.k),size*baseScale);
    }
    if(view.rings)return Math.min(12*baseScale,Math.max(1.8/t.k,focusRadius(radius(n)*nodeScale(n),baseScale,t.k)));
    if (view.focus) return focusRadius(custom ? 10*weight : radius(n)*nodeScale(n),baseScale,t.k) * (viewKind ? .72 : 1);
    if(viewKind){
      const density=Math.min(1,Math.sqrt(width*height/Math.max(1,view.nodes.length))/24);
      return overviewRadius(n)*Math.min(baseScale,Math.max(.07,density)*2/Math.sqrt(t.k));
    }
    return (6 + 2.2 * Math.sqrt(n.degree || 0)) * OVERVIEW_DOT * baseScale * weight;
  }

  let containerEl, canvas, ctx;
  let width = 800, height = 600, dpr = 1;
  let t = zoomIdentity, zoomBehavior;
  let hoveredTie=null;
  let hovered = null;   // node under the cursor
  let pinned = null;    // node clicked to keep its highlight "stuck"
  let baseScale = 1, cx = 0, cy = 0;

  // The node whose highlight is shown: live hover wins, then a pinned (clicked)
  // node, then an external hover (e.g. a dot in the author scatter). Each is only
  // honored if it exists in the current view. Computed at draw time (not a
  // reactive var) so imperative draw() calls always see fresh values.
  function activeHoverNode() {
    for (const id of [hovered?.id, pinned?.id, hoverId]) {
      const node = view.byId.get(id);
      if (isVisible(node)) return node;
    }
    return null;
  }
  // Redraw when the external hover changes.
  $: if (canvas) { hoverId; draw(); }

  // node-type visibility (toggled from the legend)
  let show = { Paper: true, Author: true, Org: true };
  let requestedShow=show;
  function isVisible(node) {
    return node && (view.orgFocus || show[node.label] || (!workerScope && selSet.has(node.id)));
  }
  function toggle(label) {
    if(workerScope){
      requestedShow={...requestedShow,[label]:!requestedShow[label]};
      reflowLegend();
      return;
    }
    layerTransform=null;edgeTransform=null;stableDots=null;index=null;hoveredTie=null;
    show = { ...show, [label]: !show[label] };
    reflowLegend();
    const clearHover = hovered && !isVisible(hovered);
    const clearPin = pinned && !isVisible(pinned);
    if (clearHover) {hovered=null;if(viewKind)dispatch("authorhover",null);}
    if (clearPin) {
      pinned = null;
      dispatch("focuschange", null);
    }
    if (clearHover || clearPin) emitHighlight();
    draw();
  }

  // Hide low-connection nodes in the overview to clear the periphery of
  // singletons (fixed threshold; nodes with fewer connections aren't shown).
  export let minDegree = 4;
  export let searchPmids = null;
  export let matchedNodes = null;
  $: if(canvas){searchPmids;matchedNodes;invalidate();}

  // Directly-selected node ids (from the Author/Org/PMID filters). These stay
  // visible even when their type is hidden via the legend, so e.g. hiding Org
  // leaves only the selected org(s) on screen.
  $: selSet = highlightIds || new Set();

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

  // Every node renders at the same fixed radius (node type is shown by color).
  const NODE_RADIUS = 4;
  function radius() {
    return NODE_RADIUS;
  }

  // --- the current view: full overview, or a freshly-laid-out focus subgraph ---
  let view = { nodes: [], links: [], byId: new Map(), neighbors: new Map(), focus: false, shared: new Set() };

  $: buildView(highlightIds, nodes, links, mode==="all" ? minDegree : mode==="citations" ? 0 : 1, expandDepth, teams, mode);

  $: outlinedCount = !viewKind && disclosurePmids ? view.nodes.filter(n =>
    n.label === "Paper" && (show.Paper || selSet.has(n.id)) && disclosurePmids.has(String(n.name))).length : 0;
  $: disclosureDots=viewKind && disclosurePmids?.size
    ? view.nodes.filter(n=>n.label==="Paper" && disclosurePmids.has(String(n.name))) : [];
  $: if (canvas) { disclosurePmids; disclosureDots; if(viewKind)draw();else invalidate(); }
  $: ranked = mode === "citations" ? rankedPapers(view.nodes, scite, sciteMetric) : [];
  $: maxScite = Math.max(1, scite[ranked[0]?.name]?.[sciteMetric] || 0);
  $: if (canvas && mode === "citations") { scite; sciteMetric; maxScite; invalidate(); }
  $: sections = showContext ? networkContext(view,selSet,evidenceIndex,mode) : [];

  // Highest-degree node ids — overview labels these (de-overlap trims to fit).
  function topByDegree(nodesArr, k) {
    return [...nodesArr].sort((a, b) => (b.degree || 0) - (a.degree || 0)).slice(0, k).map((n) => n.id);
  }

  function labelOrder(list,k){
    if(!viewKind)return topByDegree(list,k);
    // Overview order is already descending by degree in the worker.
    if(workerScope && !workerScope.roots.size && list===workerScope.nodes){
      const a=[],o=[];
      for(const n of list){
        if(n.muted)continue;
        if(n.label==="Author" && a.length<k)a.push(n.id);
        if(n.label==="Org" && o.length<k)o.push(n.id);
        if(a.length===k && o.length===k)break;
      }
      if(!a.length && !o.length)return list.slice(0,k).map(n=>n.id);
      return alternate(a,o,k);
    }
    list=list.filter(n=>!n.muted);
    const authors=topByDegree(list.filter(n=>n.label==="Author"),k);
    const orgs=topByDegree(list.filter(n=>n.label==="Org"),k);
    if(!authors.length && !orgs.length)return topByDegree(list,k);
    return alternate(authors,orgs,k);
  }
  function alternate(authors,orgs,k){
    const order=[];
    for(let i=0;i<Math.max(authors.length,orgs.length) && order.length<k;i++){
      if(authors[i])order.push(authors[i]);
      if(orgs[i])order.push(orgs[i]);
    }
    return order;
  }

  // Selection and degree changes reuse the unchanged relationship index.
  let graphIndex, overviewCamera, edgeLayer, edgeTransform;
  let previousBuild;
  function sameSelection(a,b){
    return (a?.size||0)===(b?.size||0) && (!a?.size || [...a].every(id=>b.has(id)));
  }
  function graphLookup(allNodes,allLinks,teamIndex){
    if(graphIndex?.nodes!==allNodes || graphIndex.links!==allLinks || graphIndex.teams!==teamIndex){
      const byId=nodeLookup || new Map();
      if(!nodeLookup)for(const n of allNodes)byId.set(n.id,n);
      graphIndex={nodes:allNodes,links:allLinks,teams:teamIndex,byId,
        neighbors:workerScope ? workerScope.neighbors : withTeams(buildNeighbors(allLinks),teamIndex,byId)};
    }
    return graphIndex;
  }
  function buildView(hi, allNodes, allLinks, minDeg, depth, teamIndex, kind) {
    if(viewKind){
      const prev=previousBuild;
      if(prev && prev.nodes===allNodes && prev.links===allLinks && prev.depth===depth &&
        prev.kind===kind && prev.minDeg===minDeg && prev.teams===teamIndex && sameSelection(prev.ids,hi))return;
      previousBuild={nodes:allNodes,links:allLinks,depth,kind,minDeg,teams:teamIndex,ids:new Set(hi||[])};
      if(!view.focus && view.nodes.length && width && height){
        overviewCamera={t,cx,cy,baseScale,width,height};
      }
      edgeTransform=null;
    }
    if(workerScope){
      sizes={Author:1,Paper:1,Org:1,Policy:1,...workerScope.legend?.sizes};
      show={Author:true,Paper:true,Org:true,Policy:true,...workerScope.legend?.show};
    }
    hoveredTie=null;
    hovered = pinned = null;
    if(viewKind && (!hi?.size || !allNodes.length))dispatch("neighborhood",null);
    if(graphIndex?.nodes!==allNodes)graphIndex=null;
    stableDots=null;
    index=null;layerTransform=null;
    if (!allNodes.length) {
      view = { nodes: [], links: [], byId: new Map(), neighbors: new Map(), focus: false, shared: new Set(), labelIds: [], noIntersection:workerScope?.hasMatch===false };
      draw();
      return;
    }


    const focus = hi && hi.size > 0;

    if (!focus) {
      // Overview = the entire universe (every paper/author/org currently in
      // scope, not just the ones with a COI disclosure — nodeColor() still
      // shades non-disclosing Paper/Author nodes lighter so the COI signal
      // stays visible). Low-degree nodes are dropped to clear the periphery of
      // singletons; that full picture (including singletons) is only revealed
      // when you select a node (the focus branch below).
      const ov = workerScope ? allNodes : viewKind ? overview(allNodes,allLinks) : allNodes.filter((n) => (n.degree || 0) >= minDeg);
      if (kind === "citations" && ov.length <= 300 && allLinks.length <= 500) {
        const papers = ov.map(n=>({...n,x:undefined,y:undefined}));
        const linked = papers.filter(n=>n.degree);
        const isolated = papers.filter(n=>!n.degree);
        const sim = forceSimulation(linked).stop()
          .force("edges",forceLink(allLinks.map(e=>({...e}))).id(n=>n.id).distance(68).strength(0.6))
          .force("charge",forceManyBody().strength(-92))
          .force("x",forceX(0).strength(.035)).force("y",forceY(0).strength(.035))
          .force("space",forceCollide(22).iterations(3))
          .force("center",forceCenter(0,0));
        sim.tick(220);
        const y = Math.max(0,...linked.map(n=>n.y))+115;
        const columns = Math.ceil(Math.sqrt(isolated.length*3));
        isolated.forEach((n,i)=>{
          n.x=(i%columns-(columns-1)/2)*36;
          n.y=y+Math.floor(i/columns)*36;
        });
        view = {nodes:papers,links:allLinks,byId:new Map(papers.map(n=>[n.id,n])),
          neighbors:buildNeighbors(allLinks),focus:true,shared:new Set(),compact:true,
          isolated:isolated.length,stripY:y-62,labelIds:topByDegree(linked,8)};
        frameAndDraw();
        return;
      }
      const lookup=ov.length===allNodes.length?graphLookup(allNodes,allLinks,teamIndex):null;
      const ovById = lookup?.byId ?? new Map(ov.map((n) => [n.id, n]));
      const ovLinks = ov.length===allNodes.length || minDeg===1 ? allLinks : allLinks.filter((l) => ovById.has(l.source) && ovById.has(l.target));
      view = {
        // The overview draws only the active node’s immediate connections.
        nodes: ov, links: viewKind ? ovLinks : [], byId: ovById, neighbors: lookup?.neighbors ?? withTeams(buildNeighbors(ovLinks),teamIndex,ovById),
        focus: false, shared: new Set(), labelIds: labelOrder(ov,200),
      };
      frameAndDraw();
      return;
    }

    const {byId:byIdAll,neighbors:neighborsAll}=graphLookup(allNodes,allLinks,teamIndex);
    // Show only what's relevant to the selection (not every neighbor).
    const selected = [...hi].filter((id) => byIdAll.has(id));
    const labelOf = (id) => byIdAll.get(id)?.label;
    if (kind==="combined" && selected.length===1 && labelOf(selected[0])==="Org") {
      view = organizationView(selected[0],byIdAll,neighborsAll,depth);
      frameAndDraw();
      return;
    }
    let visible = new Set(selected);
    let shared = new Set();

    let hasMatch=true;
    const intersect=viewKind && selected.length>1 && selected.some(id=>labelOf(id)!=="Paper");
    if(workerScope){
      visible=byIdAll.keys();
      shared=workerScope.shared;
      hasMatch=workerScope.hasMatch;
    } else if (viewKind && selected.length && !intersect) {
      // V2 can also link papers to funders and citations. Keep each hop literal.
      for (const root of selected) {
        for (const id of neighborhood(root,depth,neighborsAll,byIdAll,"direct")) {
          if (visible.has(id) && !hi.has(id)) shared.add(id);
          visible.add(id);
        }
      }
    } else if (selected.length >= 2 && kind !== "all") {
      const counts = new Map();
      for (const id of selected) for (const other of neighborsAll.get(id)||[])
        counts.set(other,(counts.get(other)||0)+1);
      for (const [id,count] of counts) if(count===selected.length && !visible.has(id)){
        visible.add(id); shared.add(id);
      }
    } else if (selected.length >= 2) {
      ({visible,shared,hasMatch}=authorIntersection(selected,neighborsAll,byIdAll));
    } else if (selected.length === 1) {
      visible = neighborhood(selected[0], depth, neighborsAll, byIdAll, kind);
    }

    const sub = workerScope ? allNodes : [...visible].map((id) => ({ ...byIdAll.get(id) })).filter(Boolean);
    const byId = workerScope ? byIdAll : new Map(sub.map((n) => [n.id, n]));
    const subLinks = workerScope ? allLinks : allLinks.filter((l) => byId.has(l.source) && byId.has(l.target));
    if(intersect && (!hasMatch || !subLinks.length)){
      view={nodes:[],links:[],byId:new Map(),neighbors:new Map(),focus:true,shared:new Set(),labelIds:[],noIntersection:true};
      dispatch("neighborhood",{byId:view.byId,links:[]});
      draw();
      return;
    }
    if(teamIndex) for(const id of visible){
      for(const other of neighborsAll.get(id)||[]){
        if(id<other && visible.has(other) && labelOf(other)==="Author" && labelOf(id)==="Author")
          subLinks.push({source:id,target:other,rel:"COAUTHORED"});
      }
    }
    // Worker results own fresh nodes and links, so layout can reuse them.
    const neighbors=buildNeighbors(subLinks);

    const root=workerScope && selected.length===1 ? byId.get(selected[0]) : null;
    const rings=workerScope?.rings;
    const forceRoot=workerScope?.forceLayout ? root : null;
    const keepCamera=workerScope?.layoutId!=null && view.layoutId===workerScope.layoutId && view.byId.has(root?.id);
    // fresh local layout with strong collision so nodes never overlap
    // Very large neighborhoods keep their precomputed positions.
    if (!workerScope?.packed && !forceRoot && !rings && sub.length <= 650 && subLinks.length <= 6000) {
      const simLinks = subLinks.map((l) => ({ source: l.source, target: l.target }));
      const sim = forceSimulation(sub)
        .force("charge", forceManyBody().strength(-260))
        .force("link", forceLink(simLinks).id((d) => d.id).distance(60).strength(0.6))
        .force("center", forceCenter(0, 0))
        .force("collide", forceCollide().radius((d) => radius(d) + 6).iterations(4))
        .stop();
      const ticks = sub.length > 600 ? 120 : 300;
      for (let i = 0; i < ticks; i++) sim.tick();

    }
    if(viewKind)dispatch("neighborhood",{byId,links:subLinks});
    if(!workerScope?.packed && !forceRoot && !rings){
      spaceFocus(sub,hi);
      if(workerScope)packNodes(sub,true);
    }
    view = {
      nodes: sub, links: subLinks, byId, neighbors, focus: true, shared, rings, forceRoot, layoutId:workerScope?.layoutId, steps:rings && root.step===0 ? new Map(sub.map(n=>[n.id,n.step])) : workerScope?distances(selected,neighbors):null,
      labelIds: labelOrder(kind === "all" && !viewKind ? sub.filter(n=>n.label!=="Paper") : sub, 500),
    };
    if(keepCamera){fit();draw();}
    else frameAndDraw();
  }

  // --- fit current view to the canvas and reset zoom ---
  let index, layer, layerTransform, pendingFrame, zooming=false;
  function invalidate(){layerTransform=null;draw();}
  let maxNodeRadius=14;
  function fit() {
    index=null;
    stableDots=null;
    layerTransform=null;edgeTransform=null;
    if (!view.nodes.length) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    maxNodeRadius=14;
    for (const n of view.nodes) {
      if(workerScope && !show[n.label])continue;
      maxNodeRadius=Math.max(maxNodeRadius,workerScope?2*(view.focus?connectionRadius(n):overviewRadius(n)):6+2.2*Math.sqrt(n.degree||0));
      if(workerScope){
        const r=sizes[n.label]*(view.focus?connectionRadius(n):overviewRadius(n));
        minX=Math.min(minX,n.x-r);maxX=Math.max(maxX,n.x+r);
        minY=Math.min(minY,n.y-r);maxY=Math.max(maxY,n.y+r);
        continue;
      }
      if (n.x < minX) minX = n.x; if (n.x > maxX) maxX = n.x;
      if (n.y < minY) minY = n.y; if (n.y > maxY) maxY = n.y;
    }
    if(!Number.isFinite(minX))return;
    if(view.forceRoot && show[view.forceRoot.label]){
      cx=view.forceRoot.x;cy=view.forceRoot.y;
      const rx=Math.max(cx-minX,maxX-cx,32),ry=Math.max(cy-minY,maxY-cy,32);
      baseScale=Math.max(.001,Math.min(2,(width-48)/(2*rx+32),(height-108)/(2*ry+32)));
      return;
    }
    if(view.rings){
      cx=cy=0;
      baseScale=Math.max(1,Math.min(width-60,height-124))/(2*(view.rings.extent+18));
      return;
    }
    if (view.compact) {
      cx=(minX+maxX)/2; cy=(minY+maxY)/2;
      baseScale=Math.max(.01,Math.min((width-44)/(maxX-minX+24),(height-78)/(maxY-minY+30),2));
      return;
    }
    if (view.orgFocus) {
      const extent = Math.max(64,Math.abs(minX),Math.abs(maxX),Math.abs(minY),Math.abs(maxY));
      cx = cy = 0;
      baseScale = Math.max(1,Math.min(width-36,height-90))/(2*(extent+14));
      return;
    }
    cx = (minX + maxX) / 2; cy = (minY + maxY) / 2;
    const dx = maxX - minX || 1, dy = maxY - minY || 1;
    baseScale = viewKind && !view.focus
      ? Math.min(1.25,width/(dx+50),height/(dy+80))*.94
      : Math.min(width / dx, height / dy) * 0.88;
  }
  function frameAndDraw() {
    fit();
    if (canvas && zoomBehavior) {
      const saved=viewKind && !view.focus && overviewCamera;
      let next=zoomIdentity;
      if(saved && (saved.t.k!==1 || saved.t.x || saved.t.y)){
        const [x,y]=saved.t.invert([saved.width/2,saved.height/2]);
        const center={x:saved.cx+(x-saved.width/2)/saved.baseScale,y:saved.cy+(y-saved.height/2)/saved.baseScale};
        const k=Math.max(.1,Math.min(64,saved.t.k*saved.baseScale/baseScale));
        next=zoomIdentity.translate(width/2,height/2).scale(k).translate(-px(center),-py(center));
      }
      select(canvas).call(zoomBehavior.transform,next);
    }
    draw();
  }

  let motion=null,lastFrame=null;
  function animateLayout(now){
    if(!workerScope || !view.nodes.length){motion=lastFrame=null;return;}
    const k=baseScale*t.k;
    const density=Math.min(1,Math.sqrt(width*height/view.nodes.length)/24);
    const radiusScale=Math.min(k,Math.sqrt(t.k)*(view.focus?1:2*Math.max(.07,density)));
    const frame={view,k,x:t.x+t.k*width/2-cx*k,y:t.y+t.k*height/2-cy*k,show,sizes,radiusScale};
    if(lastFrame?.view!==view){
      motion=lastFrame && gpu && !gpuFailed && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ?networkMotion(lastFrame,frame):null;
    }
    if(motion){
      motion.start??=now;
      const u=Math.min(1,(now-motion.start)/380);
      motion.left=1-u*u*(3-2*u);
      if(u>=1)motion=null;
      else draw();
    }
    lastFrame={...frame,motion};
  }
  const px = (n) => (n.x+(motion && n.slot!=null?motion.delta[n.slot*3]*motion.left:0) - cx) * baseScale + width / 2;
  const py = (n) => (n.y+(motion && n.slot!=null?motion.delta[n.slot*3+1]*motion.left:0) - cy) * baseScale + height / 2;

  function resize() {
    if (!containerEl || !canvas) return;
    if(ctx && width===containerEl.clientWidth && height===containerEl.clientHeight && dpr===(window.devicePixelRatio||1))return;
    const oldWidth=width,oldHeight=height;
    width = containerEl.clientWidth;
    height = containerEl.clientHeight;
    dpr = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    ctx = canvas.getContext("2d");
    fit();
    if(viewKind && zoomBehavior && width && height && oldWidth && oldHeight && (t.k!==1 || t.x || t.y)){
      const dx=(width-oldWidth)/2,dy=(height-oldHeight)/2;
      select(canvas).call(zoomBehavior.transform,zoomIdentity.translate(t.x+dx*(1-t.k),t.y+dy*(1-t.k)).scale(t.k));
    }
    draw();
  }

  function draw() {
    if (!ctx || pendingFrame) return;
    pendingFrame=requestAnimationFrame(paint);
  }
  // Cursors belong to a specific cached layer and transform. A new filter,
  // resize or zoom invalidates the layer and restarts only that work.
  let stableDots=null;
  let announcedPaint=false,edgeCursor=0,dotCursor=0;
  let lastStar=null,starStart=0;
  function paint(now){
    pendingFrame=null;
    if(!ctx || !width || !height)return;
    ctx.save();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.scale(dpr, dpr);
    ctx.translate(t.x, t.y);
    ctx.scale(t.k, t.k);

    animateLayout(now);
    const hov = activeHoverNode();
    const accelerated=renderGPU(!!hov);
    if(!accelerated)motion=null;
    gpuCanvas.hidden=!accelerated;
    const renderer=accelerated?'webgl2':'canvas2d';
    if(canvas.dataset.renderer!==renderer)canvas.dataset.renderer=renderer;
    // Composite opacity once so frame count never darkens dense regions.
    const edgeAlpha=view.links.length>3000 ? .045 : .23;
    // Transform the cached layers together during a gesture. Refresh when the
    // gesture ends, or sooner if the user pans beyond the cached region.
    if(!accelerated && viewKind && !view.focus && zooming && layerTransform && edgeTransform===layerTransform){
      const scale=t.k/layerTransform.k;
      const dx=t.x-scale*layerTransform.x,dy=t.y-scale*layerTransform.y;
      if(scale>=.85 && scale<=2 && dx<width*.12 && dy<height*.12 &&
        dx+width*scale>width*.88 && dy+height*scale>height*.88){
        ctx.resetTransform();
        ctx.globalAlpha=edgeAlpha;
        ctx.drawImage(edgeLayer,dx*dpr,dy*dpr,edgeLayer.width*scale,edgeLayer.height*scale);
        ctx.globalAlpha=1;
        const image=stableDots?.image || layer,from=stableDots?.transform || layerTransform;
        const k=t.k/from.k;
        ctx.drawImage(image,(t.x-k*from.x)*dpr,(t.y-k*from.y)*dpr,image.width*k,image.height*k);
        ctx.restore();
        drawLabels(()=>true,null);
        return;
      }
    }
    const progressive=workerScope && !view.focus && view.nodes.length>10000;
    const dimByHover = Boolean(hov);
    const adjacent = hov ? view.neighbors.get(hov.id) || new Set() : null;
    // Follow only attributed disclosures through each visible paper.
    const trace=new Set(),segments=[];
    if(workerScope && hov && show.Paper && show.Author && show.Org && hov.label!=='Paper'){
      for(const id of adjacent){
        const paper=view.byId.get(id);
        if(!paper?.reporters)continue;
        if(hov.label==='Author'){
          for(const [org,authors] of paper.reporters)if(authors.has(hov.id)){
            trace.add(org);segments.push([paper,view.byId.get(org)]);
          }
        }else for(const author of paper.reporters.get(hov.id)||[]){
          trace.add(author);segments.push([paper,view.byId.get(author)]);
        }
      }
    }
    const anchor=workerScope && hov && pinned && pinned.id!==hov.id && isVisible(pinned)?pinned:null;
    const anchored=anchor && view.neighbors.get(anchor.id);
    const onHover = id => !dimByHover || id === hov.id || adjacent.has(id) || trace.has(id) || id===anchor?.id || anchored?.has(id);
    if(lastStar!==hov){
      lastStar=hov;
      starStart=workerScope && hov && !window.matchMedia('(prefers-reduced-motion: reduce)').matches?now:-Infinity;
    }
    const fade=workerScope && hov?Math.min(1,(now-starStart)/150):1;
    if(fade<1)draw();

    // Draw the active star directly from adjacency, without scanning every edge.
    ctx.lineWidth = (hov ? 1.3 : 0.7) / t.k;
    function drawEdge(s, d) {
      if (!isVisible(s) || !isVisible(d)) return;
      if (mode === "citations" || (viewKind==="all" && s.label==="Paper" && d.label==="Paper")) {
        function arrow(from,to) {
          const type = intents.get(pairKey(from.id,to.id)) || "Unclassified";
          const back = to.cites?.has(from.id);
          const angle = Math.atan2(py(to)-py(from),px(to)-px(from));
          const offset = back ? 2/t.k : 0;
          const x = px(to)-Math.cos(angle)*(nodeRadiusLocal(to)+1/t.k)-Math.sin(angle)*offset;
          const y = py(to)-Math.sin(angle)*(nodeRadiusLocal(to)+1/t.k)+Math.cos(angle)*offset;
          ctx.save();
          ctx.globalAlpha = workerScope && hov ? ctx.globalAlpha : hov || type!=="Unclassified" ? 1 : .72;
          ctx.strokeStyle=ctx.fillStyle=intentColors[type];
          ctx.lineWidth=(workerScope && hov?1.1:hov?2.3:type==="Unclassified"?1.1:1.9)/t.k;
          ctx.beginPath();
          ctx.moveTo(px(from)-Math.sin(angle)*offset,py(from)+Math.cos(angle)*offset);
          ctx.lineTo(x,y);ctx.stroke();
          ctx.beginPath();ctx.moveTo(x,y);
          for(const off of [-.48,.48])ctx.lineTo(x-6*Math.cos(angle+off)/t.k,y-6*Math.sin(angle+off)/t.k);
          ctx.closePath();ctx.fill();ctx.restore();
        }
        if(s.cites?.has(d.id)) arrow(s,d);
        if((hov || spotlight) && d.cites?.has(s.id)) arrow(d,s);
        return;
      }
      if((viewKind==='disclosures' || viewKind==='all') && (s.label==='Author'||d.label==='Author') && (s.label==='Org'||d.label==='Org')){
        const a=s.label==='Author'?s:d, o=a===s?d:s;
        const affiliation=a.affiliated?.has(o.id), disclosure=!workerScope && a.disclosed?.has(o.id);
        ctx.save();
        if(disclosure){
          ctx.strokeStyle=a.mutedDisclosure?.has(o.id)?'#d3d1cc':'#bb4923';
          ctx.beginPath();ctx.moveTo(px(a),py(a));ctx.lineTo(px(o),py(o));ctx.stroke();
        }
        if(affiliation){
          ctx.strokeStyle=a.mutedAffiliation?.has(o.id)?'#d3d1cc':'#216d75';if(!workerScope)ctx.setLineDash([5/t.k,3/t.k]);
          ctx.beginPath();ctx.moveTo(px(a),py(a));
          if(disclosure){
            const angle=Math.atan2(py(o)-py(a),px(o)-px(a));
            ctx.quadraticCurveTo((px(a)+px(o))/2-16*Math.sin(angle)/t.k,(py(a)+py(o))/2+16*Math.cos(angle)/t.k,px(o),py(o));
          }else ctx.lineTo(px(o),py(o));
          ctx.stroke();
        }
        ctx.restore();return;
      }
      const org = s.label==="Org" || d.label==="Org";
      const authored = s.label === "Paper" || d.label === "Paper";
      ctx.strokeStyle = authored
        ? (hov ? "rgba(65,105,58,0.52)" : "rgba(90,122,82,0.30)")
        : (hov ? "rgba(73,95,118,0.52)" : "rgba(150,160,170,0.28)");
      if(view.rings && !org && authored)ctx.strokeStyle=hov?"#285e96":"rgba(40,94,150,.87)";
      if(mode!=="all")ctx.strokeStyle=org?"rgba(201,81,36,.52)":"rgba(37,76,111,.52)";
      ctx.beginPath();
      const paper=s.label==='Paper'?s:d,peer=paper===s?d:s;
      if(peer.label==='Policy')ctx.strokeStyle='#148266';
      if(paper.disclosed?.has(peer.id))ctx.strokeStyle='#bb4923';
      if(paper.mutedPeers?.has(peer.id))ctx.strokeStyle='#d3d1cc';
      ctx.moveTo(px(s), py(s));
      ctx.lineTo(px(d), py(d));
      ctx.stroke();
    }
    if(view.compact && view.isolated) {
      ctx.save();
      ctx.font=(11/t.k)+"px system-ui";
      ctx.fillStyle="#596c7b"; ctx.textAlign="center";
      ctx.fillText(view.isolated+" papers without links in this selection",width/2,py({y:view.stripY})+3/t.k);
      ctx.restore();
    }
    if (hov) {
      ctx.save();
      if(workerScope){
        ctx.lineCap="round";
        ctx.lineWidth=1/t.k;
        // Keep the pinned neighborhood as a quieter reference while following a link.
        if(anchored){
          ctx.globalAlpha=.25;
          for(const id of anchored)if(id!==hov.id)drawEdge(anchor,view.byId.get(id));
        }
        const strength=Math.max(.28,.76/Math.sqrt(Math.max(1,adjacent.size/26)));
        ctx.globalAlpha=strength*(1-.55*(1-fade)**2);
      }
      for(const [paper,peer] of segments)drawEdge(paper,peer);
      for (const id of adjacent)if(id!==anchor?.id)drawEdge(hov,view.byId.get(id));
      if(anchor && adjacent.has(anchor.id)){
        ctx.lineWidth=1.6/t.k;
        ctx.globalAlpha=.95;
        drawEdge(hov,anchor);
      }
      ctx.restore();
    } else if (!accelerated && viewKind && !view.focus) {
      // Reuse the overview edges when a hover or pin clears.
      if(edgeTransform!==t){
        edgeLayer ??= document.createElement("canvas");
        edgeLayer.width=canvas.width;edgeLayer.height=canvas.height;
        const brush=edgeLayer.getContext("2d");
        brush.setTransform(dpr*t.k,0,0,dpr*t.k,dpr*t.x,dpr*t.y);
        edgeCursor=0;edgeTransform=t;
      }
      if(edgeCursor<view.links.length){
        const brush=edgeLayer.getContext("2d");
        const until=progressive ? performance.now()+5 : Infinity;
        brush.lineWidth=.7/t.k;
        const mutedPath=new Path2D(),coiPath=new Path2D();
        brush.strokeStyle="#4c5764";
        brush.beginPath();
        while(edgeCursor<view.links.length){
          if(progressive && edgeCursor%2048===0 && performance.now()>until)break;
          const l=view.links[edgeCursor++];
          const a=view.byId.get(l.source),b=view.byId.get(l.target);
          if(!isVisible(a)||!isVisible(b))continue;
          const ax=px(a),ay=py(a),bx=px(b),by=py(b);
          if(t.k>1 && (Math.max(ax,bx)*t.k+t.x<0 || Math.min(ax,bx)*t.k+t.x>width ||
            Math.max(ay,by)*t.k+t.y<0 || Math.min(ay,by)*t.k+t.y>height))continue;
          const path=l.muted?mutedPath:l.rel==='DISCLOSED_COI'?coiPath:brush;
          path.moveTo(ax,ay);path.lineTo(bx,by);
        }
        brush.save();brush.strokeStyle="#d3d1cc";brush.stroke(mutedPath);brush.restore();
        brush.stroke();
        brush.strokeStyle='#bb4923';brush.stroke(coiPath);
        if(edgeCursor<view.links.length)draw();
      }
      ctx.save();ctx.resetTransform();ctx.globalAlpha=edgeAlpha;ctx.drawImage(edgeLayer,0,0);ctx.restore();
    } else if (accelerated && view.focus) {
      // Only accent the selected node's immediate links on the overlay.
      const root=view.forceRoot;
      if(root){
        ctx.save();ctx.globalAlpha=.64;
        for(const id of view.neighbors.get(root.id)||[])drawEdge(root,view.byId.get(id));
        ctx.restore();
      }
    } else if ((spotlight || view.rings || view.forceRoot) && view.focus) {
      const root=view.byId.get(spotlight?.org.id ?? [...selSet][0]);
      if(root){
        ctx.save();
        // Each pair can have both a disclosure and an affiliation. drawEdge
        // paints both, so visit each undirected neighbor pair only once.
        const dense=view.links.length>3000;
        ctx.globalAlpha=dense ? .12 : .24;
        for(const [id,peers] of view.neighbors){
          if(id===root.id)continue;
          const from=view.byId.get(id);
          for(const peer of peers){
            if(peer===root.id || id>=peer)continue;
            const to=view.byId.get(peer);
            if(dense)ctx.globalAlpha=from.label==='Org'||to.label==='Org' ? .033 : .14;
            drawEdge(from,to);
          }
        }
        ctx.globalAlpha=.72;
        ctx.lineWidth=1/t.k;
        for(const id of view.neighbors.get(root.id)||[])drawEdge(root,view.byId.get(id));
        ctx.restore();
      }
    } else if (view.focus && (!viewKind || view.links.length<=3000)) {
      for (const l of view.links) {
        if(view.orgFocus && l.rel==="COAUTHORED" && view.links.length>350)continue;
        drawEdge(view.byId.get(l.source),view.byId.get(l.target));
      }
    }

    function paintNode(n,full=false,brush=ctx) {
      if (!isVisible(n)) return;
      const r=nodeRadiusLocal(n),x=px(n),y=py(n);
      const sx=t.x+t.k*x,sy=t.y+t.k*y,pad=r*t.k+4;
      if(sx < -pad || sy < -pad || sx > width+pad || sy > height+pad)return;
      brush.globalAlpha = full || onHover(n.id) ? 1 : 0.1;
      const match=matchedNodes?.has(n.id) || (searchPmids?.has(n.name) && n.label==="Paper");
      if(searchPmids && !match)brush.globalAlpha*=.23;
      let color=nodeColor(n);
      const byDegree=palette && view.steps;
      if(byDegree)color=palette[Math.min(3,view.steps.get(n.id)??3)][n.label];
      brush.fillStyle = n.muted ? '#d3d1cc' : match && !byDegree ? '#bc421c' : color;

      brush.beginPath();
      brush.arc(x, y, match && !workerScope ? Math.max(r,3/t.k) : r, 0, 2 * Math.PI);
      brush.fill();
      if(match && byDegree){
        brush.save();
        brush.strokeStyle='#262322';
        brush.lineWidth=1.4/t.k;
        brush.stroke();
        brush.restore();
      }
      if (!viewKind && n.label === "Paper" && disclosurePmids?.has(String(n.name))) {
        brush.save();
        brush.globalAlpha = full || onHover(n.id) ? 1 : 0.45;
        brush.beginPath();
        brush.arc(x, y, r + 1.6 / t.k, 0, 2 * Math.PI);
        brush.strokeStyle = COLORS.Org;
        brush.lineWidth = 2 / t.k;
        brush.stroke();
        brush.restore();
      }
    }
    // Keep the overview dots separate from labels and hover edges. A
    // pointer move repaints only the active star over a dimmed snapshot.
    if(accelerated){
      if(hov){
        if(anchored){
          for(const id of anchored)if(!adjacent.has(id) && id!==hov.id)paintNode(view.byId.get(id));
          if(!adjacent.has(anchor.id))paintNode(anchor);
        }
        for(const id of trace)if(!adjacent.has(id))paintNode(view.byId.get(id));
        for(const id of adjacent)paintNode(view.byId.get(id));
        paintNode(hov);
      }
    }else if(!view.focus && view.nodes.length>1000){
      const scale=layerTransform?t.k/layerTransform.k:1;
      const dx=layerTransform?t.x-scale*layerTransform.x:0;
      const dy=layerTransform?t.y-scale*layerTransform.y:0;
      const preview=!viewKind && zooming && layerTransform && scale>=1 && scale<3 &&
        dx<=0 && dy<=0 && dx+width*scale>=width && dy+height*scale>=height;
      if(layerTransform!==t && !preview){
        // Keep the completed bitmap visible while drawing its replacement.
        // Never reuse a bitmap across different filtered graphs or sizes.
        if(progressive && layer && dotCursor===view.nodes.length && layerTransform){
          stableDots={image:layer,transform:layerTransform};
          layer=null;
        }
        layer ??= document.createElement("canvas");
        layer.width=canvas.width;layer.height=canvas.height;
        const brush=layer.getContext("2d");
        brush.setTransform(dpr*t.k,0,0,dpr*t.k,dpr*t.x,dpr*t.y);
        dotCursor=0;layerTransform=t;
      }
      if(!preview && dotCursor<view.nodes.length){
        const brush=layer.getContext("2d");
        const until=progressive ? performance.now()+6 : Infinity;
        while(dotCursor<view.nodes.length){
          if(progressive && dotCursor%1024===0 && performance.now()>until)break;
          paintNode(view.nodes[dotCursor++],true,brush);
        }
        if(dotCursor<view.nodes.length)draw();
      }
      ctx.save();
      ctx.resetTransform();
      ctx.globalAlpha=hov?0.1:1;
      if(dotCursor===view.nodes.length)stableDots=null;
      if(stableDots){
        const {image,transform}=stableDots,k=t.k/transform.k;
        ctx.drawImage(image,(t.x-k*transform.x)*dpr,(t.y-k*transform.y)*dpr,image.width*k,image.height*k);
      }else if(preview)ctx.drawImage(layer,dx*dpr,dy*dpr,layer.width*scale,layer.height*scale);
      else ctx.drawImage(layer,0,0);
      ctx.restore();
      if(hov){
        for(const id of adjacent)paintNode(view.byId.get(id));
        paintNode(hov);
      }
    }else{
      for(const n of view.nodes)paintNode(n);
    }
    // A separate overlay works for WebGL, cached bitmaps and canvas dots.
    if(hoveredTie){
      const {paper,org}=hoveredTie;
      ctx.globalAlpha=1;
      ctx.strokeStyle='rgba(187,73,35,.72)';ctx.lineWidth=1.15/t.k;
      ctx.beginPath();ctx.moveTo(px(paper),py(paper));ctx.lineTo(px(org),py(org));ctx.stroke();
    }
    for(const n of hoveredTie?.papers ?? disclosureDots ?? []){
      if(!isVisible(n))continue;
      ctx.globalAlpha=hoveredTie||onHover(n.id)?1:.22;
      ctx.beginPath();
      ctx.arc(px(n),py(n),nodeRadiusLocal(n)+2/t.k,0,2*Math.PI);
      ctx.strokeStyle="#b44423";
      ctx.lineWidth=1.8/t.k;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.restore();

    // Labels are drawn in screen space (after the zoom transform) with greedy
    // de-overlap so text never piles up: higher-degree nodes (and the hovered
    // one) claim space first, and any label that would collide is skipped.
    // Zooming in spreads nodes apart, so more labels appear as you go deeper.
    drawLabels(onHover, hov);
    if(viewKind && !announcedPaint){announcedPaint=true;dispatch("painted");}
    // Prepare large graphs after first paint, before the first pointer move.
    if (!motion && (accelerated || !progressive || dotCursor===view.nodes.length) && !index && idleIndex == null && view.nodes.length > 1000 && window.requestIdleCallback) {
      idleIndex = window.requestIdleCallback(() => {
        idleIndex = null;
        if (!motion && width && height && view.nodes.length > 1000) ensureIndex();
      });
    }
  }

  function drawLabels(onHover, hov) {
    const FONT_PX = viewKind ? 13 : 11;
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.font = `${viewKind ? 650 : 400} ${FONT_PX}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";

    // Candidates: selected + shared (always), then the per-view label set
    // (authors/orgs in focus; top hubs by degree in the overview), plus hovered.
    const candidates = new Set();
    for (const id of selSet) if (view.byId.has(id)) candidates.add(id);
    for (const id of view.shared) candidates.add(id);
    const limit = viewKind && !hov ? Math.max(8, Math.floor(12*t.k)) : view.labelIds.length;
    let localLabels=view.labelIds;
    if(spotlight && view.focus && !hov){
      localLabels=[];
      for(const id of spotlight.labels){
        const n=view.byId.get(id);
        if(!isVisible(n))continue;
        const x=px(n)*t.k+t.x,y=py(n)*t.k+t.y;
        if(x>=0 && x<=width && y>=0 && y<=height)localLabels.push(id);
        if(localLabels.length>=limit)break;
      }
    }
    if(viewKind && !view.focus && t.k>1){
      const local=[];
      for(const n of view.nodes){
        const x=px(n)*t.k+t.x,y=py(n)*t.k+t.y;
        if(x>=0 && x<=width && y>=0 && y<=height)local.push(n);
        if(local.length>=240)break;
      }
      localLabels=labelOrder(local,Math.min(limit,60));
    }
    if(workerScope?.policyPreset)for(const paper of workerScope.policy?.papers||[])candidates.add(paper.id);
    for (const id of localLabels.slice(0,limit)) candidates.add(id);
    if(viewKind && hov)for(const id of view.neighbors.get(hov.id) || []){
      if(candidates.size>=limit+100)break;
      candidates.add(id);
    }
    if (hov) candidates.add(hov.id);
    if(workerScope && pinned)candidates.add(pinned.id);
    const ids = [...candidates];

    // Priority order: hovered, then selected, then shared, then by degree
    // (most-connected win the remaining space).
    const rank = (id) =>
      (hov && id === hov.id ? 8 : 0) + (workerScope && pinned?.id===id ? 4 : 0) + (selSet.has(id) ? 2 : 0) + (view.shared.has(id) ? 1 : 0);
    ids.sort((a, b) => {
      const dr = rank(b) - rank(a) || (view.orgFocus ?
        Number(view.byId.get(b)?.role==="direct")-Number(view.byId.get(a)?.role==="direct") : 0);
      if (dr) return dr;
      if(viewKind && !hov)return 0; // Preserve alternating author and organization priority.
      const na = view.byId.get(a), nb = view.byId.get(b);
      return (nb?.degree || 0) - (na?.degree || 0);
    });

    const crowded=workerScope && hov && (view.neighbors.get(hov.id)?.size??0)>12;
    const placed = [];
    const pad = viewKind ? 9 : 5;
    // Reserve the screen area of each visible circle for label placement.
    const occupied = new Set();
    const cellSize=8;
    function cellsFor(x1,y1,x2,y2,mark){
      for(let x=Math.floor(x1/cellSize);x<=Math.floor(x2/cellSize);x++)
        for(let y=Math.floor(y1/cellSize);y<=Math.floor(y2/cellSize);y++){
          const key=x*100000+y;
          if(mark)occupied.add(key);
          else if(occupied.has(key))return true;
        }
      return false;
    }
    if(view.focus || viewKind)for(const node of view.focus && !spotlight ? view.nodes : localLabels.slice(0,limit).map(id=>view.byId.get(id))){
      if (!isVisible(node)) continue;
      const x=t.x+t.k*px(node),y=t.y+t.k*py(node),r=t.k*nodeRadiusLocal(node);
      if(x+r>=0&&y+r>=0&&x-r<=width&&y-r<=height)cellsFor(x-r,y-r,x+r,y+r,true);
    }
    const overlaps = (b) =>
      placed.some((p) =>
        b.x1 < p.x2 + pad && b.x2 > p.x1 - pad && b.y1 < p.y2 + pad && b.y2 > p.y1 - pad);

    for (const id of ids) {
      if(workerScope && hov && placed.length>=6)break;
      const n = view.byId.get(id);
      if (!isVisible(n) || !onHover(id)) continue;
      if(workerScope && hov && n.label==="Paper" && n!==hov && n!==pinned && crowded)continue;
      const screenR = nodeRadiusLocal(n) * t.k;
      let sx = t.x + t.k * px(n);
      let sy = t.y + t.k * py(n) - screenR - (view.focus ? 10 : 4);
      if (sx < -80 || sx > width + 80 || sy < -10 || sy > height + 10) continue; // cull off-screen
      const caption = workerScope && n.label==='Org' && n.memberNames?.length>1 ? n.name+' ×'+n.memberNames.length : n.label==="Policy"  && n.name.length>42 ? n.name.slice(0,41)+"…" : mode==="citations" && n.shortLabel ? n.shortLabel : n.name;
      const w = ctx.measureText(caption).width;
      const priority = hov?.id===id || selSet.has(id);
      const bounds=(x,y)=>({x1:x-w/2,x2:x+w/2,y1:y-FONT_PX,y2:y});
      let box=bounds(sx,sy);
      if(viewKind){
        const cy=t.y+t.k*py(n), gap=screenR+8;
        const positions=[[sx,cy-gap],[sx,cy+gap+FONT_PX],
          [sx+w/2+gap,cy+4],[sx-w/2-gap,cy+4]];
        const spot=positions.find(([x,y])=>{
          const b=bounds(x,y);
          return b.x1>=3 && b.x2<=width-3 && b.y1>=3 && b.y2<=height-4 &&
            !overlaps(b) && !cellsFor(b.x1,b.y1,b.x2,b.y2+1,false);
        });
        if(spot)[sx,sy]=spot;
        else if(!priority)continue;
        else sx=Math.max(w/2+3,Math.min(width-w/2-3,sx));
        box=bounds(sx,sy);
      }
      if (overlaps(box)) continue;
      if (!viewKind && !priority && view.focus && (box.x1<0 || box.x2>width || box.y1<0 ||
          cellsFor(box.x1,box.y1,box.x2,box.y2+2,false))) continue;
      placed.push(box);
      ctx.lineJoin = "round"; ctx.lineCap = "round";
      ctx.lineWidth = viewKind ? 6 : 3;
      ctx.strokeStyle = viewKind ? "#faf9f5" : "rgba(255,255,255,0.9)";
      ctx.strokeText(caption, sx, sy);
      ctx.fillStyle = viewKind ? "#151513" : "#222";
      ctx.fillText(caption, sx, sy);
    }
    ctx.restore();
  }

  // --- hover / click ---
  let idleIndex;
  function ensureIndex() {
    return index ??= networkIndex(view.nodes,px,py,isVisible);
  }
  function nodeAt(mx, my, clicking=false) {
    if(motion && !clicking)return null;
    const [bx, by] = t.invert([mx, my]);
    if(!width || !height || !view.nodes.length)return null;
    // The cached index represents settled positions. Test the displayed frame
    // on a click during motion without rebuilding the index on every move.
    if(motion){
      let hit=null,best=Infinity;
      for(const n of view.nodes){
        if(!isVisible(n))continue;
        const d=(px(n)-bx)**2+(py(n)-by)**2;
        if(d<best && d<=(nodeRadiusLocal(n)+4/t.k)**2){hit=n;best=d;}
      }
      return hit;
    }
    return ensureIndex().nearest(bx,by,(clicking?5:3)/t.k,nodeRadiusLocal,maxNodeRadius*baseScale);
  }
  // Report the current highlight (hover, else pinned) so linked views (the
  // author scatter) can highlight the matching dots. Excludes the external
  // hoverId so a scatter→network highlight doesn't echo back.
  function emitHighlight() { dispatch("highlight", hovered || pinned || null); }

  function disclosureAt(mx,my){
    if(!workerScope?.disclosureLines?.length)return null;
    const [x,y]=t.invert([mx,my]);
    let best=(3/t.k)**2,hit=null;
    for(const tie of workerScope.disclosureLines){
      const {paper:a,org:b}=tie;
      if(!isVisible(a)||!isVisible(b))continue;
      const ax=px(a),ay=py(a),dx=px(b)-ax,dy=py(b)-ay;
      const u=((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy);
      if(!(u>0 && u<1))continue;
      const distance=(x-ax-u*dx)**2+(y-ay-u*dy)**2;
      if(distance<best){best=distance;hit=tie;}
    }
    return hit;
  }
  function onMove(e) {
    if(viewKind && zooming)return;
    const rect = canvas.getBoundingClientRect();
    const hit = nodeAt(e.clientX - rect.left, e.clientY - rect.top);
    const tie=hit?null:disclosureAt(e.clientX-rect.left,e.clientY-rect.top);
    if(tie!==hoveredTie){hoveredTie=tie;draw();}
    if (hit !== hovered) {
      hovered = hit;
      if(viewKind)dispatch("authorhover",hit?.label==="Author"?{node:hit,x:e.clientX-rect.left,y:e.clientY-rect.top,width,height}:null);
      emitHighlight();draw();
    }
    canvas.style.cursor = hit ? "pointer" : "grab";
  }
  function onLeave() {
    if(hoveredTie){hoveredTie=null;draw();}
    if (hovered) { hovered = null; if(viewKind)dispatch("authorhover",null); emitHighlight(); draw(); }
  }
  function onClick(e) {
    const rect = canvas.getBoundingClientRect();
    const hit = nodeAt(e.clientX - rect.left, e.clientY - rect.top,true);
    if (!hit) { pinned = null; emitHighlight(); dispatch("focuschange", null); draw(); return; } // click empty space clears the pin
    // Ctrl/Cmd+click toggles the node in the shared selection (multi-select).
    if (e.ctrlKey || e.metaKey) { dispatch("nodetoggle", hit); return; }
    if (mode==="combined" && hit.label==="Org" && !view.orgFocus) {
      dispatch("orgselect",hit);
      return;
    }
    if(viewKind && hit.label==="Paper" && disclosurePmids?.has(String(hit.name))){
      dispatch("disclosureclick",hit);
      return;
    }
    // Plain click "sticks" the highlight (node + its neighbours stay lit so you
    // can interact with them) and opens the detail card. Clicking it again unpins.
    pinned = pinned && pinned.id === hit.id ? null : hit;
    emitHighlight();
    draw();
    dispatch("focuschange", pinned); // null when unpinned → card minimizes
    dispatch("nodeclick", hit);
  }

  export function restorePin(node) {
    pinned = node ? view.byId.get(node.id) || null : null;
    hovered = null;
    emitHighlight();
    draw();
  }

  let rankLimit = 20;
  function pinRanked(node) {
    hovered = null;
    pinned = pinned?.id === node.id ? null : node;
    emitHighlight();
    draw();
    dispatch("focuschange", pinned);
  }

  let searchInput, matchList;
  let query = "", searching = false, resultIndex = 0;
  $: results = searching && query.trim() ? searchNetwork(viewKind && !view.focus ? nodes : view.nodes, query,
    node => view.orgFocus || show[node.label] || (!workerScope && selSet.has(node.id))) : [];

  function locate(node) {
    if (!node) return;
    searching = false;
    searchInput.blur();
    query = node.name;
    if(viewKind && !view.byId.has(node.id)){
      dispatch("nodetoggle",node);
      return;
    }
    hovered = null;
    pinned = view.byId.get(node.id) || node;
    node = pinned;
    const scale = viewKind && !view.focus
      ? Math.max(t.k, Math.min(64, Math.max(2, (5 / nodeRadiusLocal(node))**2 / t.k)))
      : Math.max(t.k, Math.min(14, 6 / nodeRadiusLocal(node)));
    select(canvas).call(zoomBehavior.transform, zoomIdentity
      .translate(width / 2, height / 2).scale(scale).translate(-px(node), -py(node)));
    emitHighlight();
    dispatch("focuschange", node);
  }

  function searchKey(event) {
    if (event.key === "Escape") { searching = false; query = ""; return; }
    if (!results.length) return;
    if (event.key === "Enter") locate(results[resultIndex]?.node);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      resultIndex = (resultIndex + step + results.length) % results.length;
      matchList?.children[resultIndex]?.scrollIntoView({block:"nearest"});
    }
  }

  let ro;
  onMount(() => {
    resize();
    zoomBehavior = d3zoom().clickDistance(4).scaleExtent([0.1, viewKind ? 64 : 14])
      .on("start",()=>{zooming=true;hoveredTie=null;if(viewKind && hovered){hovered=null;dispatch("authorhover",null);}})
      .on("zoom", (e) => { t = e.transform; draw(); })
      .on("end",()=>{zooming=false;draw();});
    select(canvas).call(zoomBehavior);
    ro = new ResizeObserver(resize);
    ro.observe(containerEl);
  });
  onDestroy(() => {clearTimeout(legendTimer);gpu?.destroy();ro?.disconnect();cancelAnimationFrame(pendingFrame);if(idleIndex!=null)window.cancelIdleCallback(idleIndex);});
</script>

<div class="workspace" class:citations={mode==="citations"}>
<div class="net">
  <div class="plot" bind:this={containerEl}>
  <canvas class="gpu" hidden aria-hidden="true" bind:this={gpuCanvas} on:webglcontextlost={loseGPU} on:webglcontextrestored={restoreGPU}></canvas>
  <canvas bind:this={canvas} on:pointermove={onMove} on:pointerleave={onLeave} on:click={onClick}></canvas>
  </div>
  {#if !view.nodes.length}<div class="empty">{view.noIntersection ? "No shared connections for these selections." : "No connections in this view. Check the filters or node types."}</div>{/if}
  {#if viewKind && view.nodes.length}
    <div class="color-key" aria-label="Node colors">
      {#if workerScope}
        {#each categories as [label,title] (label)}
          <button class="type-toggle" aria-pressed={requestedShow[label]} title={requestedShow[label]?'Hide '+title:'Show '+title} on:click={()=>toggle(label)}>
            <i style:background={label==='Paper'?LIGHT.Paper:COLORS[label]}></i>{title}
          </button>
        {/each}
        {#if workerScope.policy?.documents.length}<span><i style:background={COLORS.Policy}></i>Policy documents</span>{/if}
      {:else}
      <span><i style:background={COLORS.Author}></i>Author</span>
      <span><i style:background={palette && view.steps ? palette[1].Paper : LIGHT.Paper}></i>Paper</span>
      <span><i style:background={COLORS.Org}></i>Organization</span>
      {/if}
      <slot name="selectionStatus"/>
      {#if workerScope}<span><i style="width:5px;height:5px;background:#746f67"></i><i style="width:11px;height:11px;background:#746f67"></i>More connections</span>{/if}
      {#if disclosureDots.length}<span><i style="border:2px solid #b44423"></i>Matching disclosure</span>{/if}
      {#if searchPmids}<span><i style={view.steps?"border:1.4px solid #262322":"background:#bc421c"}></i>Search match</span>{/if}
      {#if !workerScope}
      <details>
        <summary>How to read</summary>
        <div class="key-note">
          {#if palette && view.steps}
            Lighter dots are more steps from the selection.
          {:else}
            Light blue dots represent authors.
          {/if}
          {#if view.rings?.names.length}<div>From the center · {view.rings.names.join(' → ')}</div>{/if}
          {#if disclosureDots.length}<div>Outlined papers contain a disclosure matching your selection.</div>{/if}
        </div>
      </details>
      {/if}
    </div>
  {/if}
  {#if viewKind && !view.nodes.length && $$slots.selectionStatus}<div class="color-key"><slot name="selectionStatus"/></div>{/if}
  <div class="controls" class:with-depth={$$slots.graphDepth}>
  <slot name="graphDepth"/>
  {#if !viewKind}
  <div class="legend">
    {#if viewKind==="disclosures" || viewKind==="all"}
      <span><b style="border-top:2px solid #bb4923;width:18px"></b>Conflict of interest</span>
      <span><b style="border-top:2px dashed #216d75;width:18px"></b>Affiliation</span>
    {/if}
    {#if viewKind==="citations"}
      <span>Arrows point to the cited paper</span>
    {:else if mode==="citations"}
      <span><i style="background:#11659b"></i>{metrics[sciteMetric]} · larger = more</span>
      <span><i style="background:#b3dce8"></i>Zero</span>
      <span><i style="background:#a5abb2"></i>Unavailable</span>
    {:else if view.orgFocus}
      <span><i style="background:{roleColors.organization}"></i>Selected org</span>
      <span><i style="background:{roleColors.direct}"></i>Authors reporting a tie to this organization ({view.directCount})</span>
      <span><i style="background:{roleColors.collaborator}"></i>Other co-authors ({view.collaboratorCount})</span>
      {#if view.thirdCount}<span><i style="background:{roleColors.third}"></i>Third-degree co-authors ({view.thirdCount})</span>{/if}
    {:else}
    {#if modes[mode][2].includes("Paper")}
    <button class:off={!show.Paper} on:click={() => toggle("Paper")} title="Show/hide PMID nodes">
      <i style="background:{COLORS.Paper}"></i>PMID</button>
    {#if disclosurePmids}
      <span title="An author disclosed a connection to a selected organization on this paper">
        <i style="border:2px solid {COLORS.Org};box-sizing:border-box"></i>
        Selected org disclosure ({outlinedCount})
      </span>
    {/if}
    {/if}
    {#if viewKind!=="funding" && modes[mode][2].includes("Author")}
    <button class:off={!show.Author} on:click={() => toggle("Author")} title="Based on disclosures recorded for papers in view. Missing records do not rule out a conflict. Click to show or hide authors.">
      <i style="background:{COLORS.Author}"></i>Authors with a recorded COI <i style="background:{COLORS_MUTED.Author}"></i>Authors with no COI recorded</button>
    {/if}
    {#if modes[mode][2].includes("Org")}
    <button class:off={!show.Org} on:click={() => toggle("Org")} title="Show/hide Org nodes (selected orgs stay)">
      <i style="background:{COLORS.Org}"></i>Org</button>
    {/if}
    {/if}
  </div>
  {/if}
  <div class="finder">
    <input bind:this={searchInput} type="search" placeholder={mode === "citations" ? "Find PMID…" : "Find on graph…"}
      aria-label="Find a name or PMID on this graph" bind:value={query}
      on:input={() => { searching = true; resultIndex = 0; }}
      on:focus={e => { searching = true; resultIndex = 0; e.target.select(); }}
      on:blur={() => searching = false} on:keydown={searchKey} />
    {#if searching && query.trim()}
      <div class="matches" bind:this={matchList}>
        {#each results as result, i (result)}
          <button class:active={i === resultIndex} on:mousedown|preventDefault
            on:click={() => locate(result.node)}>
            <span>{result.node.name}{result.alias ? " · " + result.alias : ""}</span>
            <small>{result.node.label === "Paper" ? "PMID" : result.node.label}</small>
          </button>
        {:else}
          <span role="status">No matches among visible nodes</span>
        {/each}
      </div>
    {/if}
  </div>
  </div>
</div>

{#if showContext && sections.length}
  <aside class:collapsed>
    <button class="collapse" on:click={()=>collapsed=!collapsed} aria-expanded={!collapsed}>{collapsed?"Show insights":"Hide insights"}</button>
    {#if !collapsed}
      {#if selSet.size}<h3>{[...selSet].map(id=>view.byId.get(id)?.name).filter(Boolean).join(" + ")}</h3>{/if}
      {#if mode!=="citations" && selSet.size===1 && view.byId.has([...selSet][0])}
        <div class="reasons"><DisclosureReasons node={view.byId.get([...selSet][0])} allowed={$mapActivePmids} /></div>
      {/if}
      {#if mode==="citations"}
        <CitationKey edges={view.focus ? view.links : links} bind:intents />
        <section>
          <h4>Scite · {metrics[sciteMetric]}</h4>
          {#if sciteState}<p>{sciteState}</p>
          {:else}
            <p>Counts available for {ranked.length.toLocaleString()} of {view.nodes.length.toLocaleString()} papers shown.</p>
            <p>Based on stored DOIs. Shared DOI matches are excluded. Verify the DOI before relying on a count.</p>
            {#each [...selSet] as id (id)}
              {@const paper = view.byId.get(id)}
              {#if paper && scite[paper.name]}
                {#each Object.entries(metrics) as [key,label] (key)}
                  <div class="tally"><span>{label}</span><strong>{scite[paper.name][key]?.toLocaleString() ?? "—"}</strong></div>
                {/each}
                <a class="pubmed" href={"https://doi.org/"+encodeURI(scite[paper.name].doi)} target="_blank" rel="noreferrer">DOI {scite[paper.name].doi} ↗</a>
                <a class="pubmed" href={"https://pubmed.ncbi.nlm.nih.gov/"+paper.name+"/"} target="_blank" rel="noreferrer">PMID {paper.name} ↗</a>
              {:else}<p>No unambiguous Scite match.</p>{/if}
            {/each}
            {#if !selSet.size}
              <div class="leaders scite-list">
                {#each ranked.slice(0,rankLimit) as paper (paper)}
                  <button on:click={()=>dispatch("explore",paper)}>
                    <span>{paper.title || "PMID "+paper.name}<small>PMID {paper.name}</small></span>
                    <strong>{scite[paper.name][sciteMetric].toLocaleString()}</strong>
                  </button>
                {/each}
                {#if rankLimit<ranked.length}<button on:click={()=>rankLimit+=50}>Show more</button>{/if}
              </div>
            {/if}
          {/if}
        </section>
      {/if}
      {#each sections as section (section)}
        <section>
          <h4>{section.title} · {section.rows.length}</h4>
          {#if section.metric==="discloserCount"}<p>Ranked by distinct co-authors who disclosed to this organization. Each person counts once.</p>
          {:else if section.metric==="degree"}<p>Direct connections in this network</p>
          {:else if section.metric==="papers"}<p>Total papers per co-author</p>
          {:else if section.metric==="incoming"}<p>Citations from papers in scope</p>{/if}
          <div class="leaders">
            {#each section.rows.slice(0,rankLimit) as person (person)}
              {#if person.label==="Paper"}
                <a href={"https://pubmed.ncbi.nlm.nih.gov/"+person.name+"/"} target="_blank" rel="noreferrer"><span>{person.title || person.name} · PMID {person.name}</span>{#if section.metric}<strong>{person[section.metric]}</strong>{/if}</a>
              {:else}
                <button class:chosen={pinned?.id===person.id} on:click={() => selSet.size && view.byId.has(person.id) ? pinRanked(person) : dispatch("explore",person)}>
                  <span>{person.name}</span>{#if section.metric}<strong>{person[section.metric] || 0}</strong>{/if}
                </button>
              {/if}
            {:else}<p>None in scope</p>{/each}
            {#if rankLimit<section.rows.length}<button on:click={()=>rankLimit+=50}>Show more</button>{/if}
          </div>
        </section>
      {/each}
    {/if}
  </aside>
{/if}
</div>

<style>
  .type-toggle{pointer-events:auto;display:flex;align-items:center;gap:5px;cursor:pointer;background:none;border:0;color:inherit;font:inherit;padding:5px 2px}
  .type-toggle[aria-pressed=false]{text-decoration:line-through;color:#827e77}
  .type-toggle[aria-pressed=false] i{opacity:.25}
  .color-key details{pointer-events:auto}
  .color-key summary{cursor:pointer;text-decoration:underline;text-underline-offset:2px;list-style:none}
  .color-key summary::-webkit-details-marker{display:none}
  .key-note{position:absolute;bottom:100%;left:50%;transform:translateX(-50%);width:min(300px,90%);background:#fffefa;padding:12px;border-radius:6px;box-shadow:0 2px 14px #30281b1a;font:12px/1.5 system-ui}
  .key-note div{margin-top:6px}
  .color-key{position:absolute;inset:auto 4px 6px;display:flex;flex-wrap:wrap;justify-content:center;gap:6px 16px;padding:6px;font:11px/1.4 system-ui;color:#554f47;pointer-events:none;background:#faf9f5ed}
  .color-key span{display:flex;align-items:center;gap:4px}
  .color-key i{width:8px;height:8px;border-radius:50%}
  .net { position: relative; width: 100%; height: 100%; min-height: 0; background: var(--cjr-white); overflow: hidden; }
  canvas { display: block; }
  .empty { position:absolute; top:45%; width:100%; text-align:center; color:var(--cjr-text-muted); font-size:13px; }
  .legend {
    display: flex; gap: 12px;
    background: rgba(255,255,255,0.9); padding: 5px 10px; border-radius: 6px;
    border: 1px solid var(--cjr-border); font-size: 12px;
  }
  .controls { position:absolute; inset:10px 10px auto; display:flex; align-items:start; flex-wrap:wrap; gap:6px; pointer-events:none; z-index:6; }
  .controls.with-depth{justify-content:flex-end;align-items:center}
  .controls.with-depth .finder{margin-left:0;flex:0 1 210px;min-width:90px}
  .controls.with-depth :global(.stepper){pointer-events:auto}
  .controls > div { pointer-events:auto; }
  .finder { position:relative; margin-left:auto; width:min(210px,100%); }
  .reasons { padding:0 12px; }
  .workspace { display:flex; height:100%; }
  .net { flex:1; min-width:0; }
  aside { flex:0 0 min(300px,32%); overflow:auto; border-left:1px solid var(--cjr-border); font:13px system-ui; color:#254c6f; }
  aside.collapsed { flex-basis:30px; writing-mode:vertical-rl; }
  .collapse { background:transparent; border:none; cursor:pointer; color:#52667a; padding:9px; font-size:12px; }
  h3,h4,section p { margin:6px 12px; }
  h4 { font-size:14px; }
  section { padding:8px 0; border-top:1px solid var(--cjr-border); }
  section p { font-size:12px; color:#52667a; line-height:1.45; }
  .leaders a { display:flex; justify-content:space-between; gap:8px; padding:7px 10px; color:inherit; }
  .tally { display:flex; justify-content:space-between; padding:4px 12px; }
  .pubmed, .scite-list small { display:block; margin:5px 0; color:#52667a; }
  .pubmed { overflow-wrap:anywhere; padding:0 12px; }
  .scite-list button { border-bottom:1px solid #e8edf1; }
  .leaders { max-height:35vh; overflow:auto; }
  .leaders button { display:flex; justify-content:space-between; gap:10px; width:100%; border:0; background:transparent; cursor:pointer; padding:7px 10px; text-align:left; font:inherit; color:inherit; }
  .leaders button:hover, .leaders button.chosen { background:#d9f3eb; }
  .leaders strong { color:#107660; }
  .finder input, .matches { box-sizing:border-box; width:100%; background:white; border:1px solid var(--cjr-border); border-radius:6px; font:13px system-ui; padding:6px 9px; }
  .matches { position:absolute; right:0; top:calc(100% + 4px); width:min(300px,100%); padding:4px; box-shadow:0 3px 12px #0002; max-height:38vh; overflow:auto; }
  .matches button { display:flex; gap:8px; justify-content:space-between; width:100%; padding:7px; background:white; border:0; text-align:left; font:inherit; cursor:pointer; overflow-wrap:anywhere; }
  .matches small { color:#52667a; }
  .matches button.active, .matches button:hover { background:#e7eff6; }
  .legend span { display:inline-flex; align-items:center; gap:5px; }
  .legend { flex-wrap:wrap; max-width:calc(100% - 40px); }
  .legend button {
    display: inline-flex; align-items: center; gap: 5px; cursor: pointer;
    border: none; background: none; font: inherit; font-size: 12px; color: var(--cjr-text);
    padding: 1px 2px; border-radius: 4px;
  }
  .legend button:hover { background: var(--cjr-bg); }
  .legend button.off { opacity: 0.4; text-decoration: line-through; }
  .legend i { width: 11px; height: 11px; border-radius: 50%; display: inline-block; }

  .citations .net { display:flex; flex-direction:column; }
  .citations .controls { position:static; order:-1; padding:6px; align-items:center; }
  .plot { position:relative; height:100%; min-height:0; }
  .gpu { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; }
  .gpu[hidden] { display:none; }
  .plot canvas:not(.gpu) { position:relative; }
  .citations .plot { flex:1; }
  @media(max-width:760px) {
    .citations.workspace { height:auto; flex-direction:column; }
    .citations .net { flex:none; height:clamp(410px,65vh,650px); }
    .citations aside { flex:none; width:100%; border-left:0; }
    .citations aside.collapsed { writing-mode:horizontal-tb; }
    .citations .finder { display:none; }
    .citations .legend { font-size:11px; gap:8px; padding:5px; max-width:100%; }
  }
</style>
