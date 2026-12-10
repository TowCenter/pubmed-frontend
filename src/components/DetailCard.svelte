<script>
  import DisclosureReasons from "./DisclosureReasons.svelte";
  import { authorCanonical, orgCanonical, authorAliases, orgAliases } from "../stores/merges.js";
  import { createEventDispatcher } from 'svelte';

  const dispatch = createEventDispatcher();

  export let hoveredData;
  export let domainColumn;
  export let data;
  export let searchQuery = "";
  export let isPinned = false;
  export let descriptionOverride = null;

  import HighlightedText from "./HighlightedText.svelte";
  import { articleUrl } from "../lib/articleText.js";

  $: titleUrl = hoveredData && articleUrl(hoveredData.url || hoveredData.link || hoveredData.href || hoveredData.permalink);

  /** PMIDs that exist in the loaded dataset (for filtering citing lists). */
  function pmidsInDataset() {
    return new Set(
      (data || [])
        .map((d) => String(d.pmid ?? d.PMID).trim())
        .filter(Boolean),
    );
  }

  function parseMeshTerms(val) {
    if (val == null) return [];
    if (Array.isArray(val)) {
      return val.map((v) => String(v).trim()).filter(Boolean);
    }
    const s = String(val).trim();
    if (!s) return [];
    if (s.startsWith("[")) {
      const inner = s.slice(1).replace(/\]+$/, "").trim();
      if (!inner) return [];
      return inner
        .split(/,\s*/)
        .map((x) => x.replace(/^['"]\s*|['"]\s*$/g, "").trim())
        .filter(Boolean);
    }
    return s.split(/[;,]/).map((x) => x.trim()).filter(Boolean);
  }

  import { parseAuthorsDetail } from "../lib/columnValues.js";

  $: authorsDetail = parseAuthorsDetail(
    hoveredData && hoveredData.authors_detail,
    hoveredData && hoveredData.authors,
  );
</script>

<div class="detail-card">
  {#if hoveredData}
    {#if isPinned}
      <div class="pin-header">
        <span class="pin-indicator">📌 Pinned</span>
        <button class="unpin-btn" on:click={() => dispatch('unpin')}>✕</button>
      </div>
    {/if}
    <div class="pmid-date-line">
      {#if hoveredData.pmid || hoveredData.PMID}
        <a
          href="https://pubmed.ncbi.nlm.nih.gov/{hoveredData.pmid || hoveredData.PMID}"
          target="_blank"
          rel="noopener noreferrer"
          class="pmid-link"
        >PMID {hoveredData.pmid || hoveredData.PMID}</a>
      {/if}
      {#if hoveredData.date}
        <span class="card-date">{hoveredData.date.toISOString().split('T')[0]}</span>
      {/if}
    </div>
    {#if titleUrl}
      <a
        href={titleUrl}
        target="_blank"
        rel="noopener noreferrer"
        class="title-link"
      >
        <h1><HighlightedText text={hoveredData.title} query={searchQuery} /></h1>
      </a>
    {:else}
      <h1><HighlightedText text={hoveredData.title} query={searchQuery} /></h1>
    {/if}
    {#if authorsDetail.length}
      <div class="section">
        <p class="section-label">Authors &amp; disclosed COI</p>
        <ul class="author-tree">
          {#each authorsDetail as author (author)}
            <li class="author-node" class:has-coi={author.coi.length}>
              <span class="author-name">{$authorCanonical.get(author.name) || author.name}</span>
              {#if $authorCanonical.has(author.name)}
                <small class="source-name">×{$authorAliases.get($authorCanonical.get(author.name))?.length} · Extracted as {author.name}</small>
              {/if}
              {#if author.coi.length}
                <ul class="coi-list">
                  {#each author.coi as org (org)}
                    <li class="coi-item" title="Disclosed conflict of interest">
                      {$orgCanonical.get(org) || org}
                      {#if $orgCanonical.has(org)}
                        <small class="source-name">×{$orgAliases.get($orgCanonical.get(org))?.length} · Extracted as {org}</small>
                      {/if}
                    </li>
                  {/each}
                </ul>
              {/if}
            </li>
          {/each}
        </ul>
      </div>
    {/if}
    {#if hoveredData.pmid && authorsDetail.some(a=>a.coi.length)}
      <DisclosureReasons node={{label:"Paper",name:String(hoveredData.pmid)}} />
    {/if}
    {#if hoveredData.funding}<details class="section"><summary>Funding</summary>{hoveredData.funding}</details>{/if}
    {#if hoveredData.affiliations}<details class="section"><summary>Author affiliations</summary>{hoveredData.affiliations}</details>{/if}
    {#if (hoveredData.keywords ?? hoveredData['mesh terms']) != null && (hoveredData.keywords ?? hoveredData['mesh terms']) !== ''}
      {@const terms = parseMeshTerms(hoveredData.keywords ?? hoveredData['mesh terms'])}
      {#if terms.length > 0}
        <div class="section">
          <p class="section-label">Keywords &amp; MeSH Terms</p>
          <div class="mesh-terms-tags">
            {#each terms as term, position (position)}
              <span class="mesh-tag">{term}</span>
            {/each}
          </div>
        </div>
      {/if}
    {/if}
    {#if hoveredData.citationCount != null && hoveredData.citationCount > 0}
      {@const inDataset = pmidsInDataset()}
      {@const selfPmid = String(hoveredData.pmid ?? hoveredData.PMID ?? '').trim()}
      {@const citedInDataset = (hoveredData.citedByPmids || []).filter((p) => {
        const s = String(p).trim();
        return s && s !== selfPmid && inDataset.has(s);
      })}
      <div class="section">
        <p class="section-label">Cited By</p>
        {#if citedInDataset.length > 0}
          <p class="impact-sublabel">Citing PMIDs: {hoveredData.citationCount} total, {citedInDataset.length} in this dataset:</p>
          <div class="cited-pmids">
            {#each citedInDataset.slice(0, 20) as pmid, i (i)}
              {#if i > 0}, {/if}
              <a
                href="https://pubmed.ncbi.nlm.nih.gov/{pmid}"
                target="_blank"
                rel="noopener noreferrer"
                class="pmid-link"
                on:mouseenter={() => dispatch('citingPmidHover', { pmid })}
                on:mouseleave={() => dispatch('citingPmidHover', { pmid: null })}
              >{pmid}</a>
            {/each}
            {#if citedInDataset.length > 20}
              <span class="pmid-more"> … and {citedInDataset.length - 20} more</span>
            {/if}
          </div>
        {:else}
          <p class="impact-sublabel">Citing PMIDs: {hoveredData.citationCount} total, 0 in this dataset.</p>
        {/if}
      </div>
    {:else if hoveredData.citationCount === 0}
      <p class="impact-none">Not cited by other articles in this set.</p>
    {/if}
    {#if descriptionOverride}
      {#if descriptionOverride(domainColumn, hoveredData[domainColumn])}
        <p><em>{descriptionOverride(domainColumn, hoveredData[domainColumn])}</em></p>
      {/if}
    {/if}
    <div class="section section-abstract">
      <p class="section-label">Abstract</p>
      <p class="article-text-content"><HighlightedText text={hoveredData.abstract ?? hoveredData.text ?? ''} query={searchQuery} /></p>
    </div>
  {:else}
    <p class="placeholder-intro">Each dot represents an article. When the dots are closer together, the articles are similar in meaning.</p>
    <p class="placeholder-text">{isPinned ? 'Click on a circle to pin it here.' : 'Hover over a circle to see details here.'}</p>
  {/if}
</div>

<style>
  .detail-card {
    padding: 0;
    border-radius: 0;
    background: transparent;
    height: 100%;
    overflow-y: auto;
    line-height: 1.5;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    font-family: var(--font-body);
    color: var(--cjr-text);
  }

  h1 {
    font-family: var(--font-heading);
    font-size: 1.1rem;
    font-weight: 500;
    line-height: 1.4;
    color: var(--cjr-text);
    margin: 0;
    padding: 0;
  }

  .title-link {
    text-decoration: none;
    color: var(--cjr-accent);
    display: block;
    cursor: pointer;
  }

  .title-link h1 {
    color: var(--cjr-accent);
  }

  .title-link:hover h1 {
    text-decoration: underline;
    color: var(--cjr-accent-hover);
  }

  .pmid-date-line {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
    font-size: 0.85rem;
  }

  .card-date {
    color: var(--cjr-text-muted);
  }

  /* One consistent label for every section. */
  .section-label {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--cjr-blue);
    margin: 0 0 0.4rem 0;
  }

  /* Author → disclosed-COI hierarchy (indented tree with connector lines). */
  .source-name { display:block; color:var(--cjr-text-muted); font-size:11px; }
  .author-tree {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: 0.82rem;
    color: var(--cjr-text);
    word-wrap: break-word;
  }
  .author-node {
    margin-bottom: 0.3rem;
  }
  .author-node:last-child {
    margin-bottom: 0;
  }
  .author-name {
    font-weight: 600;
    color: var(--cjr-text);
  }
  .coi-list {
    list-style: none;
    margin: 0.1rem 0 0;
    padding-left: 0.5rem;
  }
  .coi-item {
    position: relative;
    padding: 0.12rem 0 0.12rem 0.85rem;
    font-style: italic;
    color: #a3361f;
    line-height: 1.4;
  }
  .coi-item::before {
    content: "";
    position: absolute;
    left: 0;
    top: -0.05rem;
    bottom: 0;
    width: 1px;
    background: var(--cjr-border);
  }
  .coi-item:last-child::before {
    bottom: auto;
    height: 0.7rem;
  }
  .coi-item::after {
    content: "";
    position: absolute;
    left: 0;
    top: 0.7rem;
    width: 0.55rem;
    height: 1px;
    background: var(--cjr-border);
  }

  .impact-sublabel {
    font-size: 0.72rem;
    color: var(--cjr-text-muted);
    margin: 0 0 0.25rem 0;
  }
  .cited-pmids {
    font-size: 0.8rem;
    line-height: 1.5;
    margin: 0;
  }
  .pmid-link {
    color: var(--cjr-accent);
    text-decoration: none;
  }
  .pmid-link:hover {
    text-decoration: underline;
    color: var(--cjr-accent-hover);
  }
  .pmid-more {
    color: var(--cjr-text-muted);
    font-style: italic;
  }
  .impact-none {
    font-size: 0.8rem;
    color: var(--cjr-text-muted);
    margin: 0;
    font-style: italic;
  }

  .mesh-terms-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin: 0;
  }

  .mesh-tag {
    display: inline-block;
    padding: 0.2rem 0.5rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--cjr-blue);
    background: rgba(37, 76, 111, 0.1);
    border: 1px solid rgba(37, 76, 111, 0.22);
    border-radius: 0;
  }

  .section-abstract {
    margin-top: 0.25rem;
    padding-top: 0.75rem;
    border-top: 1px solid var(--cjr-border);
  }

  .article-text-content {
    font-size: 0.9rem;
    line-height: 1.6;
    color: var(--cjr-text);
    margin: 0;
  }

  p {
    font-size: 0.9rem;
    font-weight: 400;
    margin: 0;
    line-height: 1.6;
    color: var(--cjr-text);
  }

  .placeholder-intro {
    font-size: 0.9rem;
    line-height: 1.5;
    color: var(--cjr-text);
    margin: 0 0 0.75rem 0;
  }

  .placeholder-text {
    color: var(--cjr-text-muted);
    font-style: italic;
  }

  :global(.detail-card mark) {
    background-color: rgba(222, 90, 53, 0.25);
    color: var(--cjr-text);
    padding: 0 2px;
  }

  .pin-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.5rem 0;
    margin-bottom: 0.5rem;
  }

  .pin-indicator {
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--cjr-blue);
  }

  .unpin-btn {
    background: transparent;
    border: none;
    font-size: 1.2rem;
    cursor: pointer;
    color: var(--cjr-text-muted);
    padding: 0;
    width: 24px;
    height: 24px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 0;
  }

  .unpin-btn:hover {
    background: rgba(0, 0, 0, 0.06);
    color: var(--cjr-text);
  }
</style>