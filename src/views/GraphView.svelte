<script>
  // Tab 2 — COI network. Left: focused PMID->author->org graph (relationships).
  // Right: population scatter of all COI authors (impact vs everyone). Both are
  // driven by the same Author / Org / PMID filters. Static data, no Neo4j.
  import { institutionsByPaper } from "../stores/institutionLinks.js";
  import { addInstitutionLinks } from "../lib/institutionLinks.js";
  import { onMount } from "svelte";
  import DisclosureReasons from "../components/DisclosureReasons.svelte";
  import CoiNetwork from "../components/v1/CoiNetwork.svelte";
  import AuthorScatter from "../components/AuthorScatter.svelte";
  import MultiSelect from "../components/v1/MultiSelect.svelte";
  // Author/Org/PMID selection is shared with the Semantic map view, so picking
  // a node here also highlights the matching articles there (and vice versa).
  import { selAuthors, selOrgs, selPmids, clearSharedFilters, networkArticles, mapActivePmids } from "../stores/sharedFilters.js";
  // Node merges live in a shared store so the Semantic map view sees them too.
  import { mergeGroups, effectiveGroups, splitSuggestions } from "../stores/merges.js";
  // Which collection (e.g. "E-Cigs", "Creatine") the app is scoped to — shared
  // with the Semantic map view so switching it re-scopes both.
  import { selectedCollection } from "../stores/collectionFilter.js";
  import { entityNames } from "../lib/columnValues.js";
  import { applyMerges, applyCollectionFilter, applyMapFilter } from "../lib/graphFilters.js";

  // Raw graph as loaded; the *rendered* graph is derived by applying the user's
  // merges (variant org/author names combined into a single node). Loaded in
  // two stages: "core" (the COI-disclosing subgraph — a few MB, is all the
  // default overview renders anyway) lands first for a fast first paint; the
  // much larger "extended" long tail (everyone else, needed only for
  // search/focus outside the core) streams in after, in the background.
  let rawNodes = [];
  let rawLinks = [];
  let loading = true;
  let loadingExtended = false;
  let error = "";
  let selected = null;
  let scatterHoverId = null; // author id hovered in the scatter → highlighted in the network
  let netHoverNode = null;   // node hovered/pinned in the network → dots lit in the scatter

  // --- node merging: combine variants (e.g. the 14 JUUL spellings) into one ---
  // mergeGroups is the shared store: [{ id, name, label, members, memberNames }]
  // "Combine" panel UI state
  let showCombine = false;
  let mergeMode = "Org"; // pick variants from orgs or authors
  let mergePick = []; // names currently staged to combine
  let mergeName = ""; // canonical name (blank → highest-degree member's name)

  // scatter y-axis metric
  const Y_METRICS = [
    { key: "coiOrgs", label: "COI organizations" },
    { key: "citations", label: "Citations" },
  ];
  let yKey = "coiOrgs";
  $: yLabel = Y_METRICS.find((m) => m.key === yKey).label;

  // How many hops out from a single selected node the network reveals. Only
  // meaningful for a single selection (2+ nodes use the cross-filter view).
  const MAX_DEPTH = 3;
  let expandDepth = 1;

  const BASE = import.meta.env.BASE_URL || "/";
  const CORE_URL = BASE + "coi-graph-core.json";
  const EXTENDED_URL = BASE + "coi-graph-extended.json";

  async function fetchGraph(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
    return res.json();
  }

  onMount(async () => {
    try {
      const core = await fetchGraph(CORE_URL);
      rawNodes = core.nodes;
      rawLinks = core.links;
      loading = false;

      // Background fetch: merge the long tail in once it lands, so it's
      // searchable/focusable without having blocked the initial render.
      loadingExtended = true;
      try {
        const extended = await fetchGraph(EXTENDED_URL);
        rawNodes = [...rawNodes, ...extended.nodes];
        rawLinks = [...rawLinks, ...extended.links];
      } catch (e) {
        console.error("Failed to load the full author/paper universe:", e);
      } finally {
        loadingExtended = false;
      }
    } catch (e) {
      error = e.message || String(e);
      loading = false;
    }
  });

  // Members are stored as raw node ids, so look-ups happen against the raw set.
  $: rawById = new Map(rawNodes.map((n) => [n.id, n]));
  $: localById = new Map(collectionFiltered.nodes.map((n) => [n.id,n]));

  // Backfill memberNames on any legacy group saved before that field existed,
  // so the map can resolve variants → canonical without loading the graph.
  $: if (rawNodes.length && $mergeGroups.some((g) => !g.memberNames)) {
    $mergeGroups = $mergeGroups.map((g) =>
      g.memberNames
        ? g
        : { ...g, memberNames: g.members.map((id) => rawById.get(id)?.name).filter(Boolean) },
    );
  }

  const rawNames = new Map();
  function collectionMemberIds(articles, institutions) {
    const ids = new Set();
    for (const row of articles) {
      for (const name of entityNames(row.authors, rawNames)) ids.add("a:" + name);
      for (const name of entityNames(row.coi_org, rawNames)) ids.add("o:" + name);
    }
    for (const row of institutions.values()) for (const name of row.organizations) ids.add("o:" + name);
    return ids;
  }
  $: memberIds = collectionMemberIds($networkArticles, $institutionsByPaper);
  $: localGroups = $effectiveGroups
    .filter(g => !g.collection || g.collection === $selectedCollection)
    .map(g => ({...g, members:g.members.filter(id => memberIds.has(id))}))
    .filter(g => g.members.length >= 2);
  $: localGroupIds = new Set(localGroups.map(g => g.id));
  $: resetCombineDraft($selectedCollection);
  function resetCombineDraft(collection) {
    mergePick = [];
    mergeName = "";
    editing=null;
  }

  let mergedNodes = [], mergedLinks = [];

  let collectionFiltered = { nodes: [], links: [] };
  $: scopedGraph = applyCollectionFilter(rawNodes, rawLinks, $selectedCollection);
  $: collectionFiltered = addInstitutionLinks(scopedGraph, $institutionsByPaper);
  $: ({nodes:mergedNodes,links:mergedLinks} = applyMerges(collectionFiltered.nodes,collectionFiltered.links,localGroups));

  let nodes = [], links = [];
  $: ({ nodes, links } = applyMapFilter(mergedNodes, mergedLinks, $mapActivePmids));

  // Indices rebuilt whenever the merged graph changes.
  let allAuthors = [], allPapers = [], coiAuthorsList = [];
  let authorNames = [], orgNames = [], pmidList = [];
  let authorIdByName = new Map(), orgIdByName = new Map(), paperIdByPmid = new Map();
  let authorIdSet = new Set(), adjacency = new Map();
  $: {
    const aMap = new Map(), oMap = new Map(), pMap = new Map(), aSet = new Set();
    for (const n of nodes) {
      if (n.label === "Author") { aMap.set(n.name, n.id); aSet.add(n.id); }
      else if (n.label === "Org") oMap.set(n.name, n.id);
      else if (n.label === "Paper") pMap.set(n.name, n.id);
    }
    const adj = new Map();
    for (const l of links) {
      if (!adj.has(l.source)) adj.set(l.source, new Set());
      if (!adj.has(l.target)) adj.set(l.target, new Set());
      adj.get(l.source).add(l.target);
      adj.get(l.target).add(l.source);
    }
    authorIdByName = aMap; orgIdByName = oMap; paperIdByPmid = pMap;
    authorIdSet = aSet; adjacency = adj;
    // Pickers cover the entire universe (every author/paper in the current
    // collection/map scope, not just the ones with a COI disclosure) so any
    // author or PMID can be found and focused. The author-impact scatter below
    // stays scoped to COI-disclosing authors — its metrics (COI orgs,
    // citations-among-COI-authors) are specifically about them.
    allAuthors = nodes.filter((n) => n.label === "Author");
    allPapers = nodes.filter((n) => n.label === "Paper");
    coiAuthorsList = allAuthors.filter((n) => n.coi !== false);
    authorNames = allAuthors.map((n) => n.name).sort();
    orgNames = [...oMap.keys()].sort();
    pmidList = allPapers.map((n) => n.name).sort();
  }

  $: selectedEdges = selected ? links.filter(l => l.source === selected.id || l.target === selected.id) : [];

  // directly-selected node ids (drives the graph's focus)
  $: highlightIds = (() => {
    const s = new Set();
    for (const name of $selAuthors) { const id = authorIdByName.get(name); if (id) s.add(id); }
    for (const name of $selOrgs) { const id = orgIdByName.get(name); if (id) s.add(id); }
    for (const pmid of $selPmids) { const id = paperIdByPmid.get(pmid); if (id) s.add(id); }
    return s;
  })();

  // author ids to highlight in the scatter = selected authors + author-neighbors
  // of selected orgs/papers.
  $: activeAuthorIds = (() => {
    const s = new Set();
    for (const id of highlightIds) {
      if (authorIdSet.has(id)) s.add(id);
      for (const nb of adjacency.get(id) || []) if (authorIdSet.has(nb)) s.add(nb);
    }
    return s;
  })();

  // Author dots to spotlight in the scatter for the node hovered/pinned in the
  // network: the author itself, or the author-neighbours of an org/paper node.
  $: scatterHoverIds = (() => {
    const n = netHoverNode;
    if (!n) return null;
    if (n.label === "Author") return new Set([n.id]);
    const s = new Set();
    for (const nb of adjacency.get(n.id) || []) if (authorIdSet.has(nb)) s.add(nb);
    return s;
  })();

  $: hasFilter = $selAuthors.length || $selOrgs.length || $selPmids.length;
  $: authorCount = allAuthors.length;
  $: orgCount = nodes.filter((n) => n.label === "Org").length;
  $: paperCount = allPapers.length;

  function clearAll() { clearSharedFilters(); }
  function addAuthor(name) { $selAuthors = [...new Set([...$selAuthors, name])]; }
  function addFromDetail(n) {
    if (n.label === "Author") addAuthor(n.name);
    else if (n.label === "Org") $selOrgs = [...new Set([...$selOrgs, n.name])];
    else if (n.label === "Paper") $selPmids = [...new Set([...$selPmids, n.name])];
  }

  // Ctrl/Cmd+click multi-select: toggle a name in/out of the matching store.
  function toggleIn(store, val) {
    store.update((arr) => (arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]));
  }
  function toggleNode(n) {
    if (n.label === "Author") toggleIn(selAuthors, n.name);
    else if (n.label === "Org") toggleIn(selOrgs, n.name);
    else if (n.label === "Paper") toggleIn(selPmids, n.name);
    selected = n;
  }

  // --- combine actions --------------------------------------------------------
  $: mergeOptions = (mergeMode === "Org" ? orgNames : authorNames).filter(name => {
    const id = (mergeMode === "Org" ? orgIdByName : authorIdByName).get(name);
    return memberIds.has(id) || localGroupIds.has(id);
  });
  const idForName = (name) => (mergeMode === "Org" ? orgIdByName : authorIdByName).get(name);

  function bestName(memberIds) {
    let best = "", bestDeg = -1;
    for (const id of memberIds) {
      const n = localById.get(id);
      if (n && n.degree > bestDeg) { bestDeg = n.degree; best = n.name; }
    }
    return best;
  }

  function setMode(m) {
    if (m === mergeMode) return;
    mergeMode = m; // options differ per mode, so reset the staging area
    mergePick = [];
    mergeName = "";
  }

  function combine() {
    const ids = mergePick.map(idForName).filter(id => memberIds.has(id) || localGroupIds.has(id));
    // Resolve to RAW member ids, absorbing any already-merged group re-picked.
    const rawMembers = new Set();
    const absorb = new Set();
    const groupById = new Map(localGroups.map((g) => [g.id, g]));
    for (const id of ids) {
      const g = groupById.get(id);
      if (g) { absorb.add(g.id); for (const m of g.members) rawMembers.add(m); }
      else rawMembers.add(id);
    }
    if (rawMembers.size < 2) return;
    $splitSuggestions=new Set([...$splitSuggestions,...[...absorb].filter(id=>!$mergeGroups.some(g=>g.id===id))]);
    const members = [...rawMembers];
    const memberNames = members.map((id) => localById.get(id)?.name).filter(Boolean);
    const name = mergeName.trim() || bestName(members);
    const gid = "merge:" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    $mergeGroups = [
      ...$mergeGroups.filter((g) => !absorb.has(g.id)),
      { id: gid, name, label: mergeMode, members, memberNames, collection: $selectedCollection },
    ];
    mergePick = [];
    mergeName = "";
    selected = null; // the staged variant nodes no longer exist
  }

  let editing = null, editedName = "", editedMembers = [];
  function editGroup(group) {
    editing=group;
    editedName=group.name;
    editedMembers=[...group.members];
  }
  function saveEdit() {
    if (!editing || !editedName.trim() || editedMembers.length<2) return;
    const original=editing;
    const id=$mergeGroups.some(g=>g.id===original.id)?original.id:"merge:manual-"+crypto.randomUUID();
    const group={id,label:original.label,collection:$selectedCollection,name:editedName.trim(),
      members:[...editedMembers],memberNames:editedMembers.map(id=>id.slice(2))};
    if (id!==original.id) $splitSuggestions=new Set([...$splitSuggestions,original.id]);
    $mergeGroups=[...$mergeGroups.filter(g=>g.id!==id),group];
    editing=null;
  }
  function splitGroup(id) {
    if (!$mergeGroups.some(g=>g.id===id)) $splitSuggestions=new Set([...$splitSuggestions,id]);
    $mergeGroups = $mergeGroups.filter((g) => g.id !== id);
    if (selected && selected.id === id) selected = null;
  }

  function addToCombine(n) {
    if (!memberIds.has(n.id) && !localGroupIds.has(n.id)) return;
    setMode(n.label); // 'Org' or 'Author'
    mergePick = [...new Set([...mergePick, n.name])];
    showCombine = true;
  }
</script>

<div class="graph-view">
  <div class="controls">
    <MultiSelect label="Author" groups={localGroups.filter(g=>g.label==="Author")} items={authorNames} bind:selected={$selAuthors}
      placeholder="add author…" color="var(--cjr-blue)" />
    <MultiSelect label="Organization" groups={localGroups.filter(g=>g.label==="Org")} items={orgNames} bind:selected={$selOrgs}
      placeholder="add org…" color="var(--cjr-accent)" />
    <MultiSelect label="PMID" items={pmidList} bind:selected={$selPmids}
      placeholder="add PMID…" color="#5a7a52" allowFreeText={true} />
    <div class="meta">
      {#if hasFilter}
        <button class="clear" on:click={clearAll}>Clear all</button>
        <span class="count">{highlightIds.size} selected</span>
      {:else if !loading && !error}
        <span class="count">{paperCount} papers · {authorCount} authors · {orgCount} orgs</span>
      {/if}
      {#if loadingExtended}
        <span class="count loading-extended" title="The COI-dense core is shown now; the rest of the author/paper universe is still loading in the background for search/focus.">
          loading full universe…
        </span>
      {/if}
      <button class="combine-toggle" class:on={showCombine} on:click={() => (showCombine = !showCombine)}>
        Combined nodes{#if localGroups.length} · {localGroups.length}{/if}
      </button>
    </div>
  </div>

  {#if showCombine}
    <div class="combine-panel">
      <div class="combine-row">
        <div class="seg" role="group" aria-label="Combine type">
          <button class:active={mergeMode === "Org"} on:click={() => setMode("Org")}>Organizations</button>
          <button class:active={mergeMode === "Author"} on:click={() => setMode("Author")}>Authors</button>
        </div>
        <div class="combine-pick">
          <MultiSelect items={mergeOptions} bind:selected={mergePick}
            placeholder={mergeMode === "Org" ? "search organization variants…" : "search author variants…"}
            color="var(--cjr-accent)" />
        </div>
        <input class="combine-name" bind:value={mergeName} placeholder="combined name (optional)" />
        <button class="combine-go" disabled={mergePick.length < 2} on:click={combine}>
          Combine{mergePick.length >= 2 ? " " + mergePick.length : ""}
        </button>
      </div>

      {#if localGroups.length}
        <div class="merge-list">
          {#each localGroups.filter(g=>g.label===mergeMode) as g (g.id)}
            <span class="merge-chip" class:author={g.label === "Author"}>
              <button type="button" title="Edit combined node" on:click={()=>editGroup(g)}>{g.name} ×{g.members.length}</button>
              <button on:click={() => splitGroup(g.id)} title="Split back into variants" aria-label="Split">×</button>
            </span>
          {/each}
        </div>
      {/if}
      {#if editing}
        <fieldset>
          <legend>Edit combined node</legend>
          <label>Display name <input bind:value={editedName} /></label>
          {#each editing.members as id}
            <label><input type="checkbox" value={id} bind:group={editedMembers}/>{id.slice(2)}</label>
          {/each}
          <small>{editing.provisional ? "Suggested match. " : ""}{editing.reason || ""}</small>
          <button disabled={!editedName.trim() || editedMembers.length<2} on:click={saveEdit}>Save</button>
          <button on:click={()=>editing=null}>Cancel</button>
        </fieldset>
      {/if}
      <p class="combine-hint">
        Pick the {mergeMode === "Org" ? "organization" : "author"} variants, add 2 or more, optionally name the combined node, then Combine.
        Merges are saved in your browser.
      </p>
    </div>
  {/if}

  <div class="stage">
    {#if error}
      <div class="msg error">⚠ {error}<br /><small>Run <code>npm run build-coi-graph</code> to generate the data.</small></div>
    {:else if loading}
      <div class="msg">Loading COI network…</div>
    {:else}
      <div class="split">
        <div class="pane">
          <div class="pane-title">
            <span>Relationships {hasFilter ? "" : "(overview)"}</span>
            {#if highlightIds.size === 1}
              <span class="depth-ctl" title="Reveal nodes this many connection-hops out from the selected node">
                Expand
                <button on:click={() => (expandDepth = Math.max(1, expandDepth - 1))}
                  disabled={expandDepth <= 1} aria-label="Fewer degrees">−</button>
                <b>{expandDepth}</b>
                <button on:click={() => (expandDepth = Math.min(MAX_DEPTH, expandDepth + 1))}
                  disabled={expandDepth >= MAX_DEPTH} aria-label="More degrees">+</button>
                {expandDepth === 1 ? "degree" : "degrees"}
              </span>
            {/if}
          </div>
          <div class="pane-body">
            <CoiNetwork {nodes} {links} {highlightIds} {expandDepth} hoverId={scatterHoverId}
              on:nodetoggle={(e) => toggleNode(e.detail)}
              on:highlight={(e) => (netHoverNode = e.detail)}
              on:focuschange={(e) => (selected = e.detail)} />
          </div>
        </div>
        <div class="pane">
          <div class="pane-title">
            <span>Author impact — papers vs</span>
            <select bind:value={yKey}>
              {#each Y_METRICS as m}<option value={m.key}>{m.label}</option>{/each}
            </select>
          </div>
          <div class="pane-body">
            <AuthorScatter authors={coiAuthorsList} highlightIds={activeAuthorIds} hoverIds={scatterHoverIds} {yKey} {yLabel}
              on:authorclick={(e) => (selected = e.detail)}
              on:authortoggle={(e) => toggleNode(e.detail)}
              on:authorhover={(e) => (scatterHoverId = e.detail ? e.detail.id : null)} />
          </div>
        </div>
      </div>

      {#if selected}
        <aside class="detail">
          <button class="x" on:click={() => (selected = null)}>×</button>
          <div class="d-label">{selected.label}{selected.merged ? " · combined" : ""}</div>
          <h3>{selected.label === "Paper" ? "PMID " + selected.name : selected.name}</h3>
          {#if selected.label === "Paper" && selected.title}
            <p class="title">{selected.title}</p>
          {/if}
          <dl>
            {#if selected.merged}
              <dt>Combined from</dt><dd>{selected.merged} variants</dd>
            {/if}
            {#if selected.label === "Author"}
              <dt>Papers (total)</dt><dd>{selected.papers}</dd>
              <dt>COI organizations</dt><dd>{selected.coiOrgs}</dd>
              <dt>COI papers</dt><dd>{selected.coiPapers}</dd>
            {:else if selected.label === "Org"}
              <dt>Authors disclosing COI</dt><dd>{selectedEdges.filter(l => l.rel === "DISCLOSED_COI").length}</dd>
              {#if $institutionsByPaper.size}<dt>Affiliated authors</dt><dd>{selectedEdges.filter(l => l.rel === "AFFILIATED_WITH").length}</dd>
              <dt>Papers funded</dt><dd>{selectedEdges.filter(l => l.rel === "FUNDED_BY").length}</dd>{/if}
            {:else}
              <dt>COI-disclosing authors</dt><dd>{selectedEdges.filter(l => l.rel === "AUTHORED" && l.coi).length}</dd>
              {#if $institutionsByPaper.size}<dt>Funders</dt><dd>{selectedEdges.filter(l => l.rel === "FUNDED_BY").length}</dd>{/if}
            {/if}
          </dl>
          {#if $selectedCollection === "Energy Drinks"}
            <DisclosureReasons node={selected} allowed={$mapActivePmids} articles={$networkArticles} expanded statements />
          {/if}
          <div class="detail-actions">
            <button class="filter-btn" on:click={() => addFromDetail(selected)}>
              Focus this {selected.label === "Paper" ? "PMID" : selected.label.toLowerCase()}
            </button>
            {#if selected.label !== "Paper"}
              <button class="filter-btn ghost" disabled={!memberIds.has(selected.id) && !localGroupIds.has(selected.id)} on:click={() => addToCombine(selected)}>Add to combine</button>
            {/if}
            {#if selected.merged}
              <button class="filter-btn ghost" on:click={() => splitGroup(selected.id)}>Split</button>
            {/if}
          </div>
        </aside>
      {/if}
    {/if}
  </div>
</div>

<style>
  fieldset label,fieldset small{display:block;margin:4px 0}
  .merge-list{max-height:160px;overflow:auto}
  .graph-view { height: 100%; min-height: 0; display: flex; flex-direction: column; }
  .controls {
    flex: 0 0 auto; display: flex; gap: 14px; align-items: flex-start;
    padding: 10px 12px; border-bottom: 1px solid var(--cjr-border); flex-wrap: wrap;
  }
  .meta { display: flex; align-items: center; gap: 10px; align-self: center; flex-wrap: wrap; }
  .clear {
    border: 1px solid var(--cjr-border); background: var(--cjr-white);
    border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 13px;
  }
  .count { color: var(--cjr-text-muted); font-size: 13px; }
  .loading-extended { color: var(--cjr-text-muted); font-size: 12px; font-style: italic; }

  .combine-toggle {
    border: 1px solid var(--cjr-border); background: var(--cjr-white);
    border-radius: 5px; padding: 5px 10px; cursor: pointer; font-size: 13px;
    color: var(--cjr-blue); font-weight: 600;
  }
  .combine-toggle:hover { border-color: var(--cjr-blue); }
  .combine-toggle.on { background: var(--cjr-blue); color: #fff; border-color: var(--cjr-blue); }

  .combine-panel {
    flex: 0 0 auto; padding: 10px 12px; border-bottom: 1px solid var(--cjr-border);
    background: var(--cjr-bg); display: flex; flex-direction: column; gap: 8px;
  }
  .combine-row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .seg { display: inline-flex; border: 1px solid var(--cjr-border); border-radius: 6px; overflow: hidden; }
  .seg button {
    border: none; background: var(--cjr-white); cursor: pointer; font-size: 12px;
    padding: 6px 10px; color: var(--cjr-text); font-weight: 600;
  }
  .seg button + button { border-left: 1px solid var(--cjr-border); }
  .seg button.active { background: var(--cjr-accent); color: #fff; }
  .combine-pick { flex: 1 1 260px; min-width: 220px; }
  .combine-name {
    padding: 7px 9px; border: 1px solid var(--cjr-border); border-radius: 6px;
    font-size: 13px; font-family: var(--font-body); min-width: 180px;
  }
  .combine-go {
    border: none; background: var(--cjr-blue); color: #fff; border-radius: 6px;
    padding: 7px 14px; cursor: pointer; font-size: 13px; font-weight: 600;
  }
  .combine-go:disabled { background: var(--cjr-border); color: var(--cjr-text-muted); cursor: not-allowed; }

  .merge-list { display: flex; flex-wrap: wrap; gap: 6px; }
  .merge-chip {
    display: inline-flex; align-items: center; gap: 6px; font-size: 12px;
    background: var(--cjr-white); border: 1px solid var(--cjr-accent);
    border-radius: 14px; padding: 3px 6px 3px 10px; color: var(--cjr-text);
  }
  .merge-chip.author { border-color: var(--cjr-blue); }
  .merge-chip b { font-weight: 600; }
  .merge-chip em {
    font-style: normal; font-size: 10px; background: var(--cjr-bg);
    color: var(--cjr-text-muted); border-radius: 8px; padding: 1px 6px;
  }
  .merge-chip button {
    border: none; background: none; cursor: pointer; color: var(--cjr-text-muted);
    font-size: 15px; line-height: 1; padding: 0 2px;
  }
  .merge-chip button:hover { color: var(--cjr-accent); }
  .combine-hint { font-size: 11.5px; color: var(--cjr-text-muted); margin: 0; line-height: 1.4; }

  .stage { position: relative; flex: 1 1 auto; min-height: 0; }
  .split { display: flex; height: 100%; min-height: 0; }
  .pane { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .pane:first-child { flex: 1.6 1 0; border-right: 1px solid var(--cjr-border); }
  .pane:last-child { flex: 1 1 0; }
  .pane-title {
    flex: 0 0 auto; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em;
    color: var(--cjr-text-muted); font-weight: 600; padding: 5px 10px;
    border-bottom: 1px solid var(--cjr-bg); background: var(--cjr-bg);
    display: flex; align-items: center; gap: 6px;
  }
  .pane-title select {
    text-transform: none; letter-spacing: normal; font-size: 11px; font-weight: 600;
    color: var(--cjr-blue); padding: 2px 4px; border: 1px solid var(--cjr-border);
    border-radius: 4px; background: var(--cjr-white); cursor: pointer;
  }
  .pane-body { flex: 1 1 auto; min-height: 0; position: relative; }

  /* Degree stepper, aligned right of the "Relationships" title. */
  .depth-ctl {
    margin-left: auto; display: inline-flex; align-items: center; gap: 5px;
    text-transform: none; letter-spacing: normal; font-size: 11px; font-weight: 600;
    color: var(--cjr-text-muted);
  }
  .depth-ctl button {
    width: 18px; height: 18px; display: inline-flex; align-items: center;
    justify-content: center; border: 1px solid var(--cjr-border);
    border-radius: 4px; background: var(--cjr-white); color: var(--cjr-blue);
    cursor: pointer; font-size: 13px; line-height: 1; padding: 0;
  }
  .depth-ctl button:hover:not(:disabled) { border-color: var(--cjr-blue); }
  .depth-ctl button:disabled { color: var(--cjr-border); cursor: not-allowed; }
  .depth-ctl b { min-width: 10px; text-align: center; color: var(--cjr-blue); }

  .msg {
    position: absolute; inset: 0; display: flex; flex-direction: column;
    align-items: center; justify-content: center; gap: 6px;
    color: var(--cjr-text-muted); text-align: center; padding: 24px;
  }
  .msg.error { color: var(--cjr-accent); }

  /* Compact, translucent card pinned to the bottom-left over the (larger)
     network pane, so it stays out of the author-impact scatter on the right. */
  .detail {
    position: absolute; bottom: 12px; left: 12px; width: min(340px, calc(100% - 52px)); z-index: 5;
    background: rgba(255, 255, 255, 0.9); backdrop-filter: blur(4px);
    border: 1px solid var(--cjr-border); border-radius: 8px;
    padding: 10px 12px; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.1);
    max-height: 70%; overflow: auto; font-size: 12px;
  }
  .detail .x {
    position: absolute; top: 4px; right: 6px; border: none; background: none;
    font-size: 18px; cursor: pointer; color: var(--cjr-text-muted); line-height: 1;
  }
  .d-label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--cjr-accent); font-weight: 600; }
  .detail h3 { font-family: var(--font-heading); font-size: 14px; color: var(--cjr-blue); margin: 2px 0 6px; word-break: break-word; }
  .detail .title { font-size: 11.5px; color: var(--cjr-text); margin-bottom: 6px; line-height: 1.3; }
  dl { font-size: 12px; margin-bottom: 8px; }
  dt { color: var(--cjr-text-muted); margin-top: 5px; font-size: 10px; text-transform: uppercase; }
  .detail-actions { display: flex; flex-direction: column; gap: 6px; }
  .filter-btn {
    width: 100%; background: var(--cjr-blue); color: #fff; border: none;
    border-radius: 6px; padding: 7px; cursor: pointer; font-size: 13px; font-weight: 600;
  }
  .filter-btn.ghost { background: var(--cjr-white); color: var(--cjr-blue); border: 1px solid var(--cjr-border); }
  .filter-btn.ghost:hover { border-color: var(--cjr-blue); }
  code { background: var(--cjr-bg); padding: 1px 5px; border-radius: 4px; font-size: 12px; }
</style>
