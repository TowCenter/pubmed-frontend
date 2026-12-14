<script context="module">
  const cache = new Map();
  function load(slug) {
    if (!cache.has(slug)) cache.set(slug, fetch(import.meta.env.BASE_URL+'disclosures-'+slug+'.json')
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      }).catch(error => { cache.delete(slug); throw error; }));
    return cache.get(slug);
  }
</script>
<script>
  import {selectedTerms} from "../lib/disclosureTerms.js";
  import {evidenceForNode} from '../lib/disclosureEvidence.js';
  export let node;
  export let identity;
  $: orgNames = identity.orgs;
  function reasonTags(row, canonical) {
    const tags = new Set();
    for (const item of row.reasons || []) {
      const name = canonical.get(item.organization) || item.organization;
      tags.add(name + " · " + (item.reason || "Needs review"));
    }
    return [...tags];
  }
  $: source = load(identity.slug);
</script>
{#await source}
  <p>Loading disclosures…</p>
{:then records}
  {@const rows = evidenceForNode(records,node,identity.authors,orgNames)}
  {#if rows.length}
    {#key node.name}
    <details>
      <summary>Disclosure reasons ({rows.length})</summary>
      <small>Automatically extracted candidates. Check the original wording for the author and organization. Orange marks selected names and yellow marks possible reasons.</small>
      {#each rows as row, i (row)}
        {@const cues = selectedTerms(row,[],orgNames,identity.aliases)}
        <details class="reason" open={i===0}>
          <summary>{row.authorName} · {row.names.join(' · ')} · {row.pmid}
            <span class="terms">{#each reasonTags(row,orgNames) as label (label)}<span>{label}</span>{:else}<small>Needs review</small>{/each}</span>
          </summary>
          <p>{#each cues.parts as part, position (position)}{#if part.org}<mark class="org">{part.text}</mark>{:else if part.label}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}{#if !row.proof}No author-specific wording recorded.{/if}</p>
          <small>Extracted for {row.author} · {row.organizations}</small>
          <a href={'https://pubmed.ncbi.nlm.nih.gov/'+row.pmid+'/'} target="_blank" rel="noreferrer">PMID {row.pmid} ↗</a>
        </details>
      {/each}
    </details>
    {/key}

  {/if}
{:catch}
  <p>Disclosure evidence unavailable.</p>
{/await}
<style>
  details { margin:8px 0; font-size:12px; line-height:1.45; overflow-wrap:anywhere; }
  summary { cursor:pointer; color:var(--cjr-blue); font-weight:600; }
  .reason { border-left:2px solid #c2d6e2; padding-left:9px; }
  .reason summary { font-weight:500; }
  p { white-space:pre-line; margin:6px 0; }
  small,a { display:block; margin:4px 0; }
  small { color:#586775; }
  .terms { display:flex; gap:4px; flex-wrap:wrap; margin:5px 0; }
  .terms span { background:#e0f2ef; color:#18594d; font-size:11px; padding:2px 6px; border-radius:4px; font-weight:600; }
  mark.org { background:#ffd4bc; color:#802e0a; font-weight:700; }
  mark { background:#ffedb6; color:inherit; }
</style>
