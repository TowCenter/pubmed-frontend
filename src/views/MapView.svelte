<script>
  import { possibleAuthors, possibleOrgs } from "../stores/connections.js";
  import { onMount, onDestroy, tick } from "svelte";
  import Papa from "papaparse";
  import {datasetResponse,rememberArticles} from "../lib/datasetCache.js";
  import {streamArticles} from "../lib/streamArticles.js";
  import { institutionsByPaper } from "../stores/institutionLinks.js";
  import Scatterplot from "../components/Scatterplot.svelte";
  import RangeSlider from "../components/RangeSlider.svelte";
  import DetailCard from "../components/DetailCard.svelte";
  import MultiSelect from "../components/MultiSelect.svelte";
  // Author/Org/PMID selection shared with the COI network view. Picking any of
  // these highlights the matching articles here and focuses the same nodes there.
  import InstitutionSearch from "../components/InstitutionSearch.svelte";
  import { institutionOptions, rankingFilter, institutionSearch, selAuthors, selOrgs, selPmids, clearSharedFilters, networkArticles, mapActivePmids } from "../stores/sharedFilters.js";
  // Variant → canonical name maps from nodes combined in the COI network view.
  import { authorCanonical, orgCanonical, authorAliases, orgAliases, combinedEnabled } from "../stores/merges.js";
  // Which collection (e.g. "E-Cigs", "Creatine") the app is scoped to — shared
  // with the COI network view so switching it re-scopes both.
  import { selectedCollection, ALL_COLLECTIONS, slugify } from "../stores/collectionFilter.js";
  let dictionary = null;
  import {paperColors} from "../lib/topicColors.js";
  $: topicColors = dictionary ? paperColors(scopedData,dictionary) : null;
  const useConsensus = new URLSearchParams(location.search).get("consensus") === "1";
  $: consensusMode = useConsensus && $selectedCollection === "Creatine";
  let topics = [];
  let topicRequest;
  let mapPositions = new Map();
  $: energyMap = slugify($selectedCollection) === "energy-drinks";
  $: plottedRows = energyMap && mapPositions.size ? filteredData.map(row => {
    const point = mapPositions.get(String(row.pmid));
    return point ? {...row, x: point.x, y: point.y} : row;
  }) : filteredData;
  async function loadTopics(slug) {
    topicRequest?.abort();
    topics = [];
    mapPositions = new Map();
    dictionary = null;
    if (!["creatine", "e-cigs", "energy-drinks"].includes(slug)) return;
    const controller = topicRequest = new AbortController();
    try {
      if (slug === "e-cigs" || slug === "creatine") {
        fetch(import.meta.env.BASE_URL + "dictionary-" + slug + ".json", {signal: controller.signal})
          .then(r => r.json()).then(d => {
            if (!controller.signal.aborted && d.topics) dictionary = d;
          }).catch(e => { if (!controller.signal.aborted) console.warn("Dictionary unavailable", e); });
      }
      if (slug === "energy-drinks") {
        const result = await fetch(import.meta.env.BASE_URL + "map-points-energy-drinks.json", {signal: controller.signal});
        if (result.ok) {
          const points = await result.json();
          if (controller.signal.aborted) return;
          mapPositions = new Map(points.map(p => [p.pmid, {x:p.x, y:p.y}]));
        }
      }
      const consensus = useConsensus && slug === "creatine";
      const response = await fetch(import.meta.env.BASE_URL + (consensus ? "consensus-" : "topics-") + slug + ".json",
        {signal: controller.signal});
      if (!response.ok) throw new Error(response.statusText);
      const labels = await response.json();
      if (!controller.signal.aborted) topics = consensus ? labels.clusters.filter(c => c.eligible) : labels;
    } catch (error) {
      if (!controller.signal.aborted) console.warn("Topic labels unavailable", error);
    }
  }
  $: loadTopics(slugify($selectedCollection));
  import { schemeTableau10 } from "d3-scale-chromatic";
  import { resolveDataUrl } from "../lib/dataUrl.js";
  import { entityNames, parseColumnValueToItems, rowValuesForColumn, parseCitedByPmids } from "../lib/columnValues.js";
  import { parseSearchQuery, evalSearchQuery, searchHaystack } from "../lib/searchQuery.js";

  let resolvedDataUrl = "";

  let data = [],
    columns = [],
    domainColumn = "",
    uniqueValues = [];
  let selectedValues = new Set();
  /** "or" = match any selected value; "and" = match all selected values (row must contain every selected value). */
  let highlightMatchMode = "or";
  let opacity = 0.05,
    startDate = null,
    endDate = null;
  let filteredData = [],
    allDates = [];
  let startDateIndex = 0;
  let endDateIndex = 0;
  let searchQuery = "";
  let highlightSearchQuery = "";
  // Which fields the search box's boolean query runs against. "keywords" covers
  // both author keywords and MeSH-style indexed terms — the DB keeps them in one
  // combined column, there's no separate MeSH field to split out.
  import { institutionMatcher } from "../lib/institutionSearch.js";
  $: institutionMatch = institutionMatcher($institutionSearch,$institutionOptions);
  const SEARCH_FIELD_DEFS = [
    { key: "title", label: "Title", get: (d) => d.title },
    { key: "abstract", label: "Abstract", get: (d) => d.abstract ?? d.text },
    { key: "keywords", label: "Keywords / MeSH", get: (d) => d.keywords },
    { key: "funding", label: "Funding", get: d => d.funding },
    { key: "affiliations", label: "Affiliation", get: d => d.affiliations },
  ];
  let searchFields = new Set(SEARCH_FIELD_DEFS.map((f) => f.key));
  /** "filter" = remove non-matching rows entirely; "highlight" = dim them, like the other filters below. */
  let searchMode = "highlight";

  let hoveredData = null;
  let selectedData = null; // Pinned/clicked data
  let selectedPointIds = new Set(); // Shift+drag or shift+click for export
  let activePmids = 0;

  /** Total rows in dataset. */
  $: totalPmids = filteredData ? filteredData.length : 0;
  /** Count of rows passing current filters (shown on map). */
  $: activePmids = filteredData ? filteredData.filter((d) => d.isActive).length : 0;

  // Impact: highlight "cited by" articles. Two modes:
  // 1) On hover/pin: highlight articles that cite the hovered/pinned one.
  // 2) "Active set" mode: highlight all articles that cite ANY of the currently active (highlighted) circles.
  let impactHighlightOn = false;
  let highlightCitingForActiveSet = false;
  /** Returns Set of row ids in filteredData whose PMID is in the given citedByPmids list. */
  function getCitingArticleIds(citedByPmids, dataSource) {
    if (!citedByPmids?.length || !dataSource?.length) return new Set();
    const pmidSet = new Set(
      citedByPmids.map((p) => String(p).trim()).filter(Boolean),
    );
    if (!pmidSet.size) return new Set();
    return new Set(
      dataSource
        .filter((d) => {
          const pmid = d.pmid ?? d.PMID;
          return pmid != null && pmidSet.has(String(pmid).trim());
        })
        .map((d) => d.id),
    );
  }
  $: impactHighlightIds = highlightCitingForActiveSet
    ? (() => {
        const activeArticles = filteredData.filter((d) => d.isActive);
        if (!activeArticles.length) return new Set();
        const allCitedByPmids = activeArticles.flatMap((a) => a.citedByPmids || []);
        return getCitingArticleIds(allCitedByPmids, filteredData);
      })()
    : impactHighlightOn && (selectedData || hoveredData)
      ? getCitingArticleIds(
          (selectedData || hoveredData).citedByPmids || [],
          filteredData,
        )
      : new Set();

  // When pinned, show hovered article in card if it's one of the "cited by" articles
  $: displayedData =
    selectedData && hoveredData && impactHighlightIds.has(hoveredData.id)
      ? hoveredData
      : selectedData || hoveredData;

  const NON_CATEGORICAL_COLUMNS = new Set([
    // Free-text / per-row-unique fields that make no sense as highlight categories.
    // "coi" is the raw disclosure text (kept for search/detail); "coi_org" holds
    // the clean, selectable organizations instead.
    "x", "y", "date", "id", "embedding", "n_tokens", "abstract", "text", "coi",
    "impact", "cited_by_pmids", "url",
    // Has its own dedicated collection toggle in the top bar instead.
    "collections",
  ]);

  // Example queries surfaced under the search box as quick-fill chips.
  const SEARCH_EXAMPLES = ["pregnancy", "lung injury", "students"];
  const IMPACT_HIGH = "High (10+)";
  const IMPACT_MEDIUM = "Medium (1–9)";
  const IMPACT_NONE = "None (0)";
  $: allowedDomainColumns = columns.filter(
    (c) => c && !NON_CATEGORICAL_COLUMNS.has(c),
  );
  $: filteredUniqueValues = !highlightSearchQuery.trim()
    ? uniqueValues
    : uniqueValues.filter((v) =>
        String(v).toLowerCase().includes(highlightSearchQuery.trim().toLowerCase()),
      );

  $: {
    if (!columns || columns.length === 0) {
      // wait until parsed
    } else if (
      allowedDomainColumns.length &&
      domainColumn &&
      !allowedDomainColumns.includes(domainColumn)
    ) {
      domainColumn = allowedDomainColumns[0];
    } else if (allowedDomainColumns.length === 0) {
      domainColumn = "";
    }
  }

  // --- collection scoping -----------------------------------------------------
  // Restrict to the selected collection (e.g. "E-Cigs") before anything else
  // derives from the data, so "Color by column", the Author/Org/PMID pickers,
  // top-authors, and the plot itself all scope to just that collection.
  $: scopedData = !data.length || $selectedCollection === ALL_COLLECTIONS
    ? data
    : data.filter((d) => parseColumnValueToItems(d.collections).includes($selectedCollection));

  // Search can either filter (remove non-matching rows, like the collection
  // scope above — narrowing the plot, pickers, and top-authors too) or just
  // highlight (dim non-matching rows in place, like "Highlight by value" and
  // the date range do). Parsed once per query/field-selection change, not per row.
  $: hasSearch = searchQuery && searchQuery.trim().length > 0 && searchFields.size > 0;
  $: searchAst = hasSearch ? parseSearchQuery(searchQuery) : null;
  $: searchFilterActive = hasSearch && searchMode === "filter";
  $: searchHighlightActive = hasSearch && searchMode === "highlight";
  $: searchFilteredData = searchFilterActive
    ? scopedData.filter((d) => evalSearchQuery(searchAst, searchHaystack(d, searchFields, SEARCH_FIELD_DEFS)))
    : scopedData;

  // Keep highlight values in sync with Color by column (so reset and column change always show correct list)
  $: if (domainColumn && searchFilteredData && searchFilteredData.length) {
    uniqueValues = [
      ...new Set(searchFilteredData.flatMap((d,i) => domainColumn === "authors" ? authorItems[i] : domainColumn === "coi_org" ? orgItems[i] : parseColumnValueToItems(d[domainColumn]))),
    ].sort((a, b) => String(a).localeCompare(String(b)));
  } else {
    uniqueValues = [];
  }

  // --- shared (linked) Author / Org / PMID selection -------------------------
  // Option lists for the map's linked-filter pickers, derived from the CSV. The
  // author/coi_org values and PMIDs match the COI network's node names exactly,
  // so a selection made in either view resolves in the other.
  // Resolve a raw author/org name to its canonical (combined) name, if merged.
  $: authorItems = searchFilteredData.map(d => entityNames(d.authors, $authorCanonical));
  $: orgItems = searchFilteredData.map(d => entityNames(d.coi_org, $orgCanonical));

  $: linkedOrgs = searchFilteredData.map((d,i) => [...new Set([...orgItems[i],
    ...Array.from($institutionsByPaper.get(String(d.pmid))?.organizations || [], n => $orgCanonical.get(n) || n)])]);
  $: linkedOrgOptions = searchFilteredData.length
    ? [...new Set(linkedOrgs.flat())].sort(
        (a, b) => String(a).localeCompare(String(b)),
      )
    : [];
  $: linkedPmidOptions = searchFilteredData.length
    ? searchFilteredData.map((d) => String(d.pmid ?? d.PMID ?? "").trim()).filter(Boolean).sort()
    : [];

  $: selAuthorsSet = new Set($selAuthors);
  $: selOrgsSet = new Set($selOrgs);
  $: selPmidsSet = new Set($selPmids);
  $: hasLinkedFilter = $selAuthors.length > 0 || $selOrgs.length > 0 || $selPmids.length > 0;

  // Per-selection colors: each selected author/org gets its own hue so the
  // highlighted dots (and the picker chips, used as a legend) are color-coded by
  // which selection they match. Authors and orgs share one palette walk so no
  // two selections collide on the same color across the two dimensions.
  const GROUP_PALETTE = schemeTableau10;
  $: authorColors = new Map(
    $selAuthors.map((a, i) => [a, GROUP_PALETTE[i % GROUP_PALETTE.length]]),
  );
  $: orgColors = new Map(
    $selOrgs.map((o, i) => [
      o,
      GROUP_PALETTE[($selAuthors.length + i) % GROUP_PALETTE.length],
    ]),
  );

  // --- top authors by paper count (respects merges) --------------------------
  // One paper counts once per (canonical) author, even if a variant appears
  // twice in its author list.
  $: topAuthors = searchFilteredData.length
    ? (() => {
        const counts = new Map();
        for (const names of authorItems) {
          for (const name of names) counts.set(name, (counts.get(name) || 0) + 1);
        }
        return [...counts.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name)));
      })()
    : [];
  // Feed the Author picker: names ordered by paper count (so focusing it shows
  // the most prolific authors first) plus a name -> count map for the badges.
  $: authorOptionsByCount = topAuthors.map((t) => t.name);
  $: authorCountMap = new Map(topAuthors.map((t) => [t.name, t.count]));

  // Loading/progress state
  let isLoading = false;
  let loadPhase = "idle"; // 'downloading' | 'unzipping' | 'parsing' | 'idle'
  let loadBytes = 0;
  let loadTotal = 0;
  let loadProgress = 0; // 0-100 when total known
  let parsedRows = 0; // rows kept so far while streaming-parsing
  let loadError = "";

  function formatBytes(bytes) {
    if (!bytes || bytes <= 0) return "0 KB";
    const units = ["B", "KB", "MB", "GB", "TB"];
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) {
      v /= 1024;
      i++;
    }
    const dp = i === 0 ? 0 : 1;
    return `${v.toFixed(dp)} ${units[i]}`;
  }

  const articleRequest=new AbortController();
  onDestroy(()=>{
    articleRequest.abort();
  });
  onMount(async () => {
    try {
      loadError = "";
      isLoading = true;
      loadPhase = "downloading";
      loadBytes = 0;
      loadTotal = 0;
      loadProgress = 0;

      // Determine the final data URL once on mount — always scoped to the
      // collection the app gate already required the user to pick.
      resolvedDataUrl = resolveDataUrl(window.location.search, import.meta.env, $selectedCollection);
      const isZipFile = resolvedDataUrl.toLowerCase().endsWith('.zip');

      const page=new URL(location.href);
      const refresh=page.searchParams.get('refreshData')==='1';
      if(refresh){
        page.searchParams.delete('refreshData');
        history.replaceState(history.state,'',page.href);
      }
      const {response,memory}=await datasetResponse(resolvedDataUrl,{signal:articleRequest.signal,refresh,articles:true});
      if(memory){
        columns=memory.columns;
        publishRows(memory.rows);
        loadPhase="idle";
        return;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);

      loadError = "";
      const len = response.headers.get("content-length");
      loadTotal = len ? parseInt(len, 10) : 0;

      if (!isZipFile && response.body?.getReader) {
        await parseData(response,true);
      } else {
        let text;
        if(isZipFile){
          const bytes=await response.arrayBuffer();
          loadPhase="unzipping";
          await tick();
          const {default:JSZip}=await import("jszip");
          const zip=await JSZip.loadAsync(bytes);
          const entry=Object.values(zip.files).find(f=>!f.dir && f.name.toLowerCase().endsWith(".csv"));
          if(!entry)throw Error("No CSV file found in ZIP archive");
          text=await entry.async("text");
        } else text=await response.text();
        loadPhase="parsing";
        await parseData(text);
      }
      rememberArticles(resolvedDataUrl,response.headers.get("etag"),data,columns);
      loadPhase = "idle";
    } catch (err) {
      loadError = err?.message || String(err);
    } finally {
      isLoading = false;
    }


  });

  // True when the date slider spans the entire range (no date narrowing).
  $: fullDateRange =
    allDates.length > 0 &&
    startDateIndex === 0 &&
    endDateIndex === allDates.length - 1;

  let anyFilterActive = false;
  $: {
    // Determine if any filter is active
    const hasSelection =
      selectedValues.size > 0 && selectedValues.size < uniqueValues.length;
    anyFilterActive = !fullDateRange || hasSelection || hasLinkedFilter || searchHighlightActive || Boolean(institutionMatch || $rankingFilter);

    filteredData = searchFilteredData.map((d, rowIndex) => {
      // Undated articles (date === null) can't be placed on the timeline, so
      // they only pass while the slider spans the full range.
      const inDateRange = !d.date
        ? fullDateRange
        : (!startDate || d.date >= startDate) &&
          (!endDate || d.date <= endDate);
      let inSelection = true;
      if (hasSelection && selectedValues.size > 0) {
        const raw = d[domainColumn];
        const rowValues = domainColumn === "authors" ? authorItems[rowIndex] : domainColumn === "coi_org" ? orgItems[rowIndex] : rowValuesForColumn(raw);
        if (highlightMatchMode === "or") {
          inSelection = rowValues.some((v) => selectedValues.has(v));
        } else {
          inSelection = [...selectedValues].every((v) => rowValues.includes(v));
        }
      }
      // In "filter" mode, non-matching rows are already excluded above (they
      // never reach this map), so this is only meaningful in "highlight" mode.
      const inSearch = searchHighlightActive
        ? evalSearchQuery(searchAst, searchHaystack(d, searchFields, SEARCH_FIELD_DEFS))
        : true;
      // Linked Author / Org / PMID selection (shared with the COI network).
      // AND across dimensions: an article must satisfy every dimension that has
      // a selection (match a selected author AND a selected org AND a selected
      // PMID). Within one dimension, matching any selected value is enough.
      let inLinked = true;
      // Color of the selection this article belongs to (first matching author,
      // else first matching org, in selection order). null = no per-group color.
      let groupColor = null;
      if (hasLinkedFilter) {
        if (inLinked && selAuthorsSet.size > 0) {
          const items = authorItems[rowIndex];
          inLinked = items.some((a) => selAuthorsSet.has(a));
          if (inLinked) {
            const hit = $selAuthors.find((a) => items.includes(a));
            if (hit) groupColor = authorColors.get(hit);
          }
        }
        if (inLinked && selOrgsSet.size > 0) {
          const items = linkedOrgs[rowIndex];
          inLinked = items.some((o) => selOrgsSet.has(o));
          if (inLinked && !groupColor) {
            const hit = $selOrgs.find((o) => items.includes(o));
            if (hit) groupColor = orgColors.get(hit);
          }
        }
        if (inLinked && selPmidsSet.size > 0) {
          const pmid = String(d.pmid ?? d.PMID ?? "").trim();
          inLinked = selPmidsSet.has(pmid);
        }
      }

      const inInstitutions = (!institutionMatch || institutionMatch(d)) && (!$rankingFilter || $rankingFilter.ids.has(String(d.pmid)));
      const passes = inDateRange && inSelection && inSearch && inLinked && inInstitutions;
      return {
        ...d,
        isActive: anyFilterActive ? passes : true,
        isHighlighted: anyFilterActive ? passes : true,
        groupColor: passes ? groupColor : null,
        // Excludes the linked Author/Org/PMID selection on purpose — see
        // mapActivePmids below.
        matchesMapFilters: inDateRange && inSelection && inSearch && inInstitutions,
      };
    });

  }

  // Share which papers currently pass the map's date/highlight-value/search
  // filters with the COI network, so it can narrow to the same set. The
  // collection scope and a search in "filter" mode are already baked into
  // filteredData itself (via scopedData/searchFilteredData), so this set
  // reflects those too.
  $: networkArticles.set(scopedData);
  $: mapActivePmids.set(
    new Set(
      filteredData
        .filter((d) => d.matchesMapFilters)
        .map((d) => String(d.pmid ?? d.PMID ?? "").trim())
        .filter(Boolean),
    ),
  );

  // Use actual max date from data instead of arbitrary cap
  $: maxAllowedIndex = allDates.length > 0 ? allDates.length - 1 : 0;

  // Publish the rows once so every incoming chunk doesn't rebuild the map.
  async function parseData(input,stream=false) {
      const pending=[];
      let headerCaptured=false;
      parsedRows=0;
      const chunk=results=>{
          if (!headerCaptured && results.meta && results.meta.fields) {
            columns = results.meta.fields;
            headerCaptured = true;
          }
          const rows = results.data;
          for (let i = 0; i < rows.length; i++) {
            const d = rows[i];
            if (!d.x || !d.y) continue;
            const numX = +d.x;
            const numY = +d.y;
            if (Number.isNaN(numX) || Number.isNaN(numY)) continue;
            // date is optional: undated articles (no publication_year) are kept
            // and plotted by x/y, but treated as undated for the timeline filter.
            let date = null;
            if (d.date) {
              const parsed = d.date instanceof Date ? d.date : new Date(d.date);
              if (!Number.isNaN(parsed.getTime())) date = parsed;
            }
            const citedByPmids = parseCitedByPmids(d.cited_by_pmids);
            const citationCount = citedByPmids.length;
            const impactBucket =
              citationCount >= 10 ? IMPACT_HIGH : citationCount >= 1 ? IMPACT_MEDIUM : IMPACT_NONE;
            pending.push(Object.assign(d,{
              x: numX,
              y: numY,
              date,
              id: pending.length,
              citationCount,
              citedByPmids,
              impact: impactBucket,
            }));
          }
          parsedRows = pending.length; // drives the live "parsed N rows" label
      };
      if(stream){
        await streamArticles(input,chunk,bytes=>{
          loadBytes=bytes;
          if(loadTotal)loadProgress=Math.min(100,Math.round(100*bytes/loadTotal));
        });
      } else {
        Papa.parse(input,{header:true,skipEmptyLines:true,transformHeader:h=>h.trim().toLowerCase(),chunkSize:5*1024*1024,chunk});
      }
      if (pending.some(r=>r.impact!=null)) columns=[...columns,"impact"];
      publishRows(pending);
  }

  function publishRows(pending){
      data=pending;
          if (data.length === 0) {
            loadError =
              "CSV parsed successfully, but no valid rows were found. Please ensure your file contains valid x, y, and date columns.";
          }

          const dateSet = new Set();
          for (let i = 0; i < data.length; i++) if (data[i].date) dateSet.add(data[i].date.getTime());
          allDates = [...dateSet].sort((a, b) => a - b).map((t) => new Date(t));
          startDate = allDates[0];
          endDate = allDates[allDates.length - 1];
          startDateIndex = 0;
          endDateIndex = allDates.length - 1;
          updateDateIndices();
          selectedPointIds = new Set();


  }

  function handleSelectionChange(event) {
    const selectedOptions = [...event.target.selectedOptions].map(
      (o) => o.value,
    );
    // When list is filtered, merge: keep selection for hidden items, use DOM for visible
    const visibleSet = new Set(filteredUniqueValues);
    const selectedHidden = [...selectedValues].filter((v) => !visibleSet.has(v));
    const newSelected = new Set([...selectedHidden, ...selectedOptions]);

    const allSelected = newSelected.size === uniqueValues.length;
    if (allSelected || newSelected.size === 0) {
      selectedValues = new Set();
    } else {
      selectedValues = newSelected;
      if (newSelected.size > 0) opacity = 0.05;

    }
  }

  function updateSelectedDates(start, end, fromIndices = false) {
    if (fromIndices) {
      startDate = allDates[start] || allDates[0];
      endDate = allDates[end] || allDates[allDates.length - 1];
    } else {
      startDate = start;
      endDate = end;
    }
    updateDateIndices();
  }

  function updateDateIndices() {
    if (startDate) {
      const timestamp = startDate.getTime();
      startDateIndex = Math.max(
        0,
        allDates.findIndex((d) => d.getTime() >= timestamp),
      );
    } else {
      startDateIndex = 0;
    }

    if (endDate) {
      const timestamp = endDate.getTime();
      let ei = -1;
      for (let i = allDates.length - 1; i >= 0; i--) {
        if (allDates[i].getTime() <= timestamp) {
          ei = i;
          break;
        }
      }
      endDateIndex = ei >= 0 ? ei : allDates.length - 1;
    } else {
      endDateIndex = allDates.length - 1;
    }

    if (startDateIndex > endDateIndex) startDateIndex = endDateIndex;
    if (endDateIndex < startDateIndex) endDateIndex = startDateIndex;
  }

  function handleDateChange(e, type) {
    if (e.detail !== undefined) {
      // Handle slider events
      if (type === "start") {
        startDateIndex = e.detail;
        if (startDateIndex > endDateIndex) startDateIndex = endDateIndex;
      } else {
        endDateIndex = e.detail;
        if (endDateIndex < startDateIndex) endDateIndex = startDateIndex;
      }
      // Update dates based on the indices
      updateSelectedDates(startDateIndex, endDateIndex, true);
    } else {
      // Handle date input events
      const newDate = e.target.value ? new Date(e.target.value) : null;

      if (type === "start") {
        updateSelectedDates(newDate, endDate);
      } else {
        updateSelectedDates(startDate, newDate);
      }

      // Update indices based on the new dates
      updateDateIndices();
    }
  }

  function formatDateInput(date) {
    return date ? date.toISOString().split("T")[0] : "";
  }

  function getSelectedPmids() {
    return data
      .filter((d) => selectedPointIds.has(d.id))
      .map((d) => d.pmid ?? d.PMID)
      .filter((v) => v !== undefined && v !== null && v !== "");
  }

  function exportPmids() {
    const pmids = getSelectedPmids();
    if (pmids.length === 0) return;
    const text = pmids.join("\n");
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pmids.txt";
    a.click();
    URL.revokeObjectURL(url);
    // The downloaded file remains available when clipboard access is denied.
    navigator.clipboard?.writeText(text).catch(() => {});
  }

  function clearPointSelection() {
    selectedPointIds = new Set();
  }

  function resetFilters() {
    // Reset to no color-by column
    domainColumn = "";

    // Clear selection and highlights
    selectedValues = new Set();
    selectedPointIds = new Set();

    // Clear the shared Author / Org / PMID selection (also clears it in the network view)
    clearSharedFilters();

    $rankingFilter=null;
    $institutionSearch = {funding:[],affiliations:[]};
    // Reset search
    searchQuery = "";
    highlightSearchQuery = "";
    searchFields = new Set(SEARCH_FIELD_DEFS.map((f) => f.key));

    // Reset opacity to initial default
    opacity = 0.05;

    // Force Svelte to update opacity binding
    opacity = +opacity;

    // Reset date range to full
    if (allDates.length) {
      startDateIndex = 0;
      endDateIndex = allDates.length - 1;
      updateSelectedDates(startDateIndex, endDateIndex, true);
    } else {
      startDate = null;
      endDate = null;
      startDateIndex = 0;
      endDateIndex = 0;
    }
  }
</script>

<!-- App Layout -->
<div class="container">
  <div class="content">
    <!-- Filters Panel -->
    <aside class="filter-panel left-panel" aria-label="Filters">
      <header class="filter-panel-header">
        <span class="active-metric" title="Shown (passing filters) / total rows in dataset">{activePmids} / {totalPmids} PMIDs</span>
      </header>

      <section class="filter-section">
        <label for="search-input" class="filter-label">Search articles</label>
        <div class="search-input-wrap">
          <input
            id="search-input"
            type="text"
            class="filter-input filter-input-search"
            placeholder="e.g. vaping AND (nicotine OR addiction)"
            bind:value={searchQuery}
          />
        </div>
        <div class="filter-match-mode" role="group" aria-label="Search mode">
          <label class="filter-radio">
            <input type="radio" name="searchMode" value="filter" bind:group={searchMode} />
            <span>Filter</span>
          </label>
          <label class="filter-radio">
            <input type="radio" name="searchMode" value="highlight" bind:group={searchMode} />
            <span>Highlight</span>
          </label>
        </div>
        <p class="filter-hint">AND / OR, parentheses to group, "quotes" for an exact phrase.</p>
        <div class="search-fields" role="group" aria-label="Search in">
          {#each SEARCH_FIELD_DEFS as f (f.key)}
            <label class="filter-checkbox search-field-checkbox">
              <input
                type="checkbox"
                class="filter-checkbox-input"
                checked={searchFields.has(f.key)}
                on:change={(e) => {
                  const next = new Set(searchFields);
                  if (e.target.checked) next.add(f.key); else next.delete(f.key);
                  searchFields = next;
                }}
              />
              <span class="filter-checkbox-text">{f.label}</span>
            </label>
          {/each}
        </div>
        <div class="search-examples">
          <span class="search-examples-label">Try:</span>
          {#each SEARCH_EXAMPLES as ex (ex)}
            <button type="button" class="search-example" on:click={() => (searchQuery = ex)}>{ex}</button>
          {/each}
        </div>
      </section>

      {#if uniqueValues.length}
        <section class="filter-section filter-section-collapsible">
          <details class="filter-details" open>
            <summary class="filter-summary">Highlight by value</summary>
            <div class="filter-details-inner">
              <div class="filter-match-mode" role="group" aria-label="Match logic">
                <label class="filter-radio">
                  <input type="radio" name="highlightMatch" value="or" bind:group={highlightMatchMode} />
                  <span>Any (OR)</span>
                </label>
                <label class="filter-radio">
                  <input type="radio" name="highlightMatch" value="and" bind:group={highlightMatchMode} />
                  <span>All (AND)</span>
                </label>
              </div>
              <input
                type="text"
                class="filter-input filter-input-search"
                placeholder="Filter values..."
                bind:value={highlightSearchQuery}
              />
              <select
                id="value-select"
                multiple
                size="4"
                class="filter-select filter-multi-select"
                on:change={handleSelectionChange}
              >
                {#each filteredUniqueValues as item (item)}
                  <option value={item} selected={selectedValues.has(item)}>{item}</option>
                {/each}
              </select>
            </div>
          </details>
        </section>
      {/if}

      <section class="filter-section filter-section-linked">
        <div class="linked-fields">
          <label class="filter-checkbox"><input type="checkbox" bind:checked={$combinedEnabled} /> Combine possible matches</label>
          <MultiSelect label="Author" connections={$possibleAuthors} aliases={$authorAliases} items={authorOptionsByCount} meta={authorCountMap}
            bind:selected={$selAuthors} placeholder="add author…" color="var(--cjr-blue)"
            colors={authorColors} />
          <MultiSelect label="COI organization" connections={$possibleOrgs} aliases={$orgAliases} items={linkedOrgOptions} bind:selected={$selOrgs}
            placeholder="add org…" color="var(--cjr-accent)" colors={orgColors} />
          <InstitutionSearch />
          <MultiSelect label="PMID" items={linkedPmidOptions} bind:selected={$selPmids}
            placeholder="add PMID…" color="#5a7a52" allowFreeText={true} />
        </div>
      </section>

      <section class="filter-section">
        <span class="filter-label">Date range</span>
        <div class="filter-date-wrap">
          <RangeSlider
            startText={formatDateInput(startDate)}
            endText={formatDateInput(endDate)}
            min={0}
            max={maxAllowedIndex}
            bind:startValue={startDateIndex}
            bind:endValue={endDateIndex}
            on:startChange={(e) => handleDateChange(e, "start")}
            on:endChange={(e) => handleDateChange(e, "end")}
          />
          <div class="filter-date-labels">
            <span>{formatDateInput(startDate)}</span>
            <span>{formatDateInput(endDate)}</span>
          </div>
        </div>
      </section>

      <section class="filter-section filter-section-impact-toggles">
        <span class="filter-label">Citation highlight</span>
        <label class="filter-checkbox">
          <input type="checkbox" bind:checked={highlightCitingForActiveSet} class="filter-checkbox-input" />
          <span class="filter-checkbox-text">Active Set</span>
          {#if highlightCitingForActiveSet && impactHighlightIds.size > 0}
            <span class="filter-pill">{impactHighlightIds.size}</span>
          {/if}
        </label>
        <label class="filter-checkbox">
          <input type="checkbox" bind:checked={impactHighlightOn} class="filter-checkbox-input" />
          <span class="filter-checkbox-text">On hover</span>
          {#if impactHighlightOn && !highlightCitingForActiveSet && (selectedData || hoveredData) && impactHighlightIds.size > 0}
            <span class="filter-pill">{impactHighlightIds.size}</span>
          {/if}
        </label>
      </section>

      {#if selectedPointIds.size > 0}
        <section class="filter-section filter-section-selection">
          <span class="filter-label">Selection <span class="filter-pill">{selectedPointIds.size}</span></span>
          <div class="filter-btn-group">
            <button type="button" class="filter-btn filter-btn-primary" on:click={exportPmids}>Export PMIDs</button>
            <button type="button" class="filter-btn filter-btn-ghost" on:click={clearPointSelection}>Clear</button>
          </div>
        </section>
      {/if}

      <footer class="filter-panel-footer">
        <button type="button" class="reset-btn" on:click={resetFilters}>Reset all</button>
      </footer>

    </aside>

    <div class="scatterplot-container">
      {#if filteredData.length}
        <Scatterplot
          data={plottedRows}
          {energyMap}
          {topics}
          {consensusMode}
          {topicColors}
          {domainColumn}
          {selectedValues}
          bind:opacity
          {anyFilterActive}
          {searchQuery}
          {startDate}
          {endDate}
          {impactHighlightIds}
          bind:hoveredData
          bind:selectedData
          bind:selectedPointIds
        />
      {:else if isLoading}
        <div class="progress-wrap">
          <div class="progress-header">
            {#if loadPhase === "downloading"}
              Loading articles{parsedRows ? " · "+parsedRows.toLocaleString()+" parsed" : "…"}
            {:else if loadPhase === "unzipping"}
              Unzipping...
            {:else if loadPhase === "parsing"}
              Parsing CSV{parsedRows ? ` — ${parsedRows.toLocaleString()} rows` : ""}...
            {:else}
              Loading...
            {/if}
          </div>
          {#if loadPhase === "downloading"}
            {#if loadTotal}
              <div class="progress-bar">
                <div class="progress-fill" style="width: {loadProgress}%"></div>
              </div>
              <div class="progress-label">
                {loadProgress}% ({formatBytes(loadBytes)} / {formatBytes(
                  loadTotal,
                )})
              </div>
            {:else}
              <div class="progress-bar indeterminate"></div>
              <div class="progress-label">{formatBytes(loadBytes)}</div>
            {/if}
          {:else}
            <div class="progress-bar indeterminate"></div>
          {/if}
        </div>
      {:else if loadError}
        <div class="error-message" role="alert">
          <strong>Unable to load data:</strong>
          <div>{loadError}</div>
        </div>
      {:else}
        <p>Waiting for data</p>
      {/if}
    </div>

    <!-- Right Panel for Speech Details -->
    <div class="detail-panel">
      {#if consensusMode && !displayedData}
        <div style="padding: 20px; line-height: 1.55">
          <strong>{topics.length} consensus labels</strong>
          <p>Each label marks a concentration of papers sharing a recurring keyword group. Zoom in to separate overlapping labels.</p>
          <p>Labels use the full collection. Paper colors use the separate topic dictionary.</p>
          <a href={import.meta.env.BASE_URL + "discovery-creatine.html?consensus"} target="_blank" rel="noreferrer">Inspect cluster evidence</a>
          <p>Hover over a paper to read its details.</p>
        </div>
      {:else}
      <DetailCard
        hoveredData={displayedData}
        {data}
        {domainColumn}
        {searchQuery}
        isPinned={!!selectedData}
        on:unpin={() => selectedData = null}
      />
      {/if}
    </div>
  </div>
</div>

<style>
  /* Make the overall page non-scrollable */
  :global(html, body, #app) {
    height: 100%;
    overflow: hidden;
  }

  .container {
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
    font-family: var(--font-body);
    height: 100%;
    overflow: hidden;
    box-sizing: border-box;
  }

  .error-message {
    padding: 1rem;
    border: 1px solid var(--cjr-danger, #d23f3f);
    background: rgba(210, 63, 63, 0.08);
    color: var(--cjr-danger, #921f1f);
    border-radius: 0.75rem;
    max-width: 40rem;
    margin: 0.5rem 0;
  }

  .error-message strong {
    display: block;
    margin-bottom: 0.25rem;
  }

  .content {
    display: flex;
    gap: 1.5rem;
    align-items: flex-start;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .filter-panel {
    --filter-accent: var(--cjr-blue);
    --filter-bg: #f8f9fa;
    --filter-border: #e8eaed;
    --filter-focus: 0 0 0 2px rgba(37, 76, 111, 0.2);
    background: var(--filter-bg);
    padding: 1rem 1.1rem;
    width: 280px;
    display: flex;
    flex-direction: column;
    gap: 0;
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
    font-size: 0.875rem;
  }

  .filter-panel-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    margin-bottom: 1rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--filter-border);
  }

  .active-metric {
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--cjr-text);
    letter-spacing: 0.02em;
    flex-shrink: 0;
    white-space: nowrap;
  }

  .reset-btn {
    padding: 0.3rem 0.6rem;
    font-size: 0.75rem;
    font-weight: 600;
    font-family: var(--font-body);
    background: transparent;
    border: 1px solid var(--filter-border);
    color: var(--cjr-text-muted);
    border-radius: 0;
    cursor: pointer;
    transition: border-color 0.15s, color 0.15s, background 0.15s;
  }
  .reset-btn:hover {
    border-color: var(--filter-accent);
    color: var(--filter-accent);
    background: rgba(37, 76, 111, 0.06);
  }

  .filter-panel-footer {
    margin-top: auto; /* pin the reset button to the bottom of the panel */
    padding-top: 0.75rem;
  }
  .filter-panel-footer .reset-btn {
    width: 100%;
    padding: 0.45rem;
  }

  .filter-section {
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--filter-border);
  }
  .filter-section:last-child {
    border-bottom: none;
  }

  .filter-label {
    display: block;
    font-size: 0.7rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--cjr-text-muted);
    margin-bottom: 0.4rem;
  }

  .filter-input,
  .filter-select {
    width: 100%;
    padding: 0.45rem 0.6rem;
    font-size: 0.8125rem;
    font-family: var(--font-body);
    border: 1px solid var(--filter-border);
    border-radius: 0;
    background: var(--cjr-white);
    color: var(--cjr-text);
    box-sizing: border-box;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .filter-input::placeholder {
    color: var(--cjr-text-muted);
    opacity: 0.8;
  }
  .filter-input:focus,
  .filter-select:focus {
    outline: none;
    border-color: var(--filter-accent);
    box-shadow: var(--filter-focus);
  }

  .filter-input-search {
    padding-left: 0.65rem;
  }

  .filter-multi-select {
    min-height: 88px;
    padding: 0.35rem;
    font-size: 0.8rem;
    border-radius: 0;
  }

  .filter-details {
    margin: 0;
  }
  .filter-summary {
    list-style: none;
    cursor: pointer;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--filter-accent);
    padding: 0.2rem 0;
    user-select: none;
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
  .filter-summary::-webkit-details-marker {
    display: none;
  }
  .filter-summary:hover {
    color: var(--cjr-blue-dark);
  }
  .filter-details-inner {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    margin-top: 0.4rem;
  }
  .filter-match-mode {
    display: flex;
    gap: 1rem;
    align-items: center;
  }
  .filter-radio {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--cjr-text);
    cursor: pointer;
  }
  .filter-radio input {
    margin: 0;
    accent-color: var(--filter-accent);
    cursor: pointer;
  }

  .filter-date-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .filter-date-labels {
    display: flex;
    justify-content: space-between;
    font-size: 0.7rem;
    color: var(--cjr-text-muted);
    letter-spacing: 0.02em;
  }

  .filter-btn {
    font-family: var(--font-body);
    font-size: 0.75rem;
    font-weight: 600;
    padding: 0.35rem 0.6rem;
    border-radius: 0;
    cursor: pointer;
    border: none;
    transition: background 0.15s, color 0.15s, transform 0.05s;
  }
  .filter-btn:active {
    transform: scale(0.98);
  }
  .filter-btn-primary {
    background: var(--filter-accent);
    color: var(--cjr-white);
  }
  .filter-btn-primary:hover {
    background: var(--cjr-blue-dark);
  }
  .filter-btn-ghost {
    background: transparent;
    color: var(--cjr-text-muted);
    border: 1px solid var(--filter-border);
  }
  .filter-btn-ghost:hover {
    border-color: var(--cjr-text-muted);
    color: var(--cjr-text);
  }
  .filter-btn-group {
    display: flex;
    gap: 0.4rem;
    margin-top: 0.5rem;
    flex-wrap: wrap;
  }

  .filter-pill {
    font-size: 0.7rem;
    font-weight: 600;
    background: var(--filter-accent);
    color: var(--cjr-white);
    padding: 0.12rem 0.4rem;
    border-radius: 0;
    margin-left: 0.25rem;
  }

  .filter-section-impact-toggles .filter-label {
    margin-bottom: 0.35rem;
  }
  .filter-section-impact-toggles .filter-checkbox + .filter-checkbox {
    margin-top: 0.6rem;
    margin-left: 1rem;
  }
  .filter-checkbox {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--cjr-text);
    cursor: pointer;
    margin-bottom: 0.25rem;
  }
  .filter-checkbox-input {
    width: 1rem;
    height: 1rem;
    margin: 0;
    accent-color: var(--filter-accent);
    cursor: pointer;
  }
  .filter-checkbox-text {
    flex: 1;
  }
  .filter-hint {
    font-size: 0.72rem;
    color: var(--cjr-text-muted);
    line-height: 1.35;
    margin: 0.25rem 0 0 0;
  }

  /* Linked Author/Org/PMID pickers (reused MultiSelect) must fit the narrow
     left panel, so override its default 200px min-width. */
  .linked-fields {
    display: flex;
    flex-direction: column;
    gap: 0.6rem;
  }
  .linked-fields :global(.ms) {
    min-width: 0;
  }


  .detail-panel {
    background: transparent;
    padding: 1.5rem;
    width: 450px;
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: auto;
    box-sizing: border-box;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior: contain;
  }

  .scatterplot-container {
    flex: 1;
    display: flex;
    justify-content: center;
    align-items: center;
    background: var(--cjr-white);
    border-radius: 0;
    height: 100%;
    min-height: 0;
    padding: 1rem;
    box-sizing: border-box;
    border: 1px solid var(--cjr-border);
  }

  /* Progress styles */
  .progress-wrap {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin-bottom: 0.5rem;
  }
  .progress-header {
    font-size: 0.9rem;
    color: var(--cjr-text);
    font-weight: 600;
  }
  .progress-bar {
    position: relative;
    height: 8px;
    background: var(--cjr-border);
    border-radius: 999px;
    overflow: hidden;
  }
  .progress-fill {
    height: 100%;
    background: var(--cjr-blue);
    width: 0%;
    transition: width 120ms linear;
  }
  .progress-bar.indeterminate::before {
    content: "";
    position: absolute;
    left: -40%;
    width: 40%;
    height: 100%;
    background: var(--cjr-blue);
    animation: indet 1s infinite linear;
    will-change: left;
    transform: translateZ(0);
  }

  @keyframes indet {
    0% {
      left: -40%;
    }
    50% {
      left: 60%;
    }
    100% {
      left: 100%;
    }
  }
  .progress-label {
    font-size: 0.8rem;
    color: var(--cjr-text-muted);
    font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
    min-width: 180px;
    text-align: left;
  }

  /* Laptops / small desktops: tighten the 3-column dashboard but keep it
     pinned to one screen. */
  @media (min-width: 1025px) and (max-width: 1440px) {
    .content {
      display: grid;
      grid-template-columns: 230px 1fr 360px;
      grid-template-rows: 1fr;
      gap: 1rem;
    }

    .filter-panel {
      grid-column: 1;
      grid-row: 1;
      width: 230px;
    }

    .scatterplot-container {
      grid-column: 2;
      grid-row: 1;
      min-height: 300px;
    }

    .detail-panel {
      grid-column: 3;
      grid-row: 1;
      width: 360px;
      height: 100%;
      max-height: none;
      min-height: 0;
    }
  }

  /* Tablets & phones: stop pinning to a single viewport. Let the page scroll
     and stack the panels, with the plot taking a usable slice of the screen.
     (The scatterplot uses a ResizeObserver, so it re-fits automatically.) */
  @media (max-width: 1024px) {
    :global(html, body, #app) {
      height: auto;
      overflow: auto;
    }

    .container {
      height: auto;
      min-height: 100%;
      overflow: visible;
    }

    .content {
      display: flex;
      flex-direction: column;
      overflow: visible;
      gap: 1rem;
    }

    .filter-panel {
      width: 100%;
      height: auto;
      max-height: none;
      overflow: visible;
    }

    .scatterplot-container {
      width: 100%;
      height: 65vh;
      min-height: 360px;
    }

    .detail-panel {
      width: 100%;
      height: auto;
      max-height: none;
      overflow: visible;
    }
  }

  /* Phones: smaller plot slice + tighter chrome. */
  @media (max-width: 768px) {
    .container {
      padding: 0.75rem;
    }

    .scatterplot-container {
      height: 58vh;
      min-height: 300px;
      padding: 0.5rem;
    }
  }

  .search-input-wrap {
    position: relative;
  }
  .search-input-wrap .filter-input-search {
    width: 100%;
    box-sizing: border-box;
  }

  .search-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
    margin-top: 0.5rem;
  }
  .search-field-checkbox {
    margin-bottom: 0;
    font-size: 0.75rem;
  }

  .search-examples {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem;
    margin-top: 0.4rem;
  }
  .search-examples-label {
    font-size: 0.7rem;
    color: var(--cjr-text-muted);
  }
  .search-example {
    font-family: var(--font-body);
    font-size: 0.72rem;
    color: var(--cjr-blue);
    background: transparent;
    border: 1px solid var(--filter-border);
    border-radius: 0;
    padding: 0.1rem 0.4rem;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s;
  }
  .search-example:hover {
    border-color: var(--filter-accent);
    background: rgba(37, 76, 111, 0.06);
  }
</style>
