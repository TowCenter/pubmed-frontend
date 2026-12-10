<script>
  import {intentColors, pairKey, pairTemplate, parseIntents} from '../lib/citationIntent.js';
  export let edges;
  export let intents;
  let message = '';
  $: counts = tally(edges, intents);
  function tally(links, pairs) {
    const result = {};
    for (const {source,target} of links) {
      const type = pairs.get(pairKey(source,target)) || 'Unclassified';
      result[type] = (result[type] || 0) + 1;
    }
    return result;
  }
  function download() {
    const url = URL.createObjectURL(new Blob([pairTemplate(edges)], {type:'text/csv'}));
    const a = document.createElement('a');
    a.href=url;
    a.download='citation-pairs.csv';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function load(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const next = parseIntents(await file.text());
      if (!edges.some(e=>next.has(pairKey(e.source,e.target))))
        throw new Error('No matching arrows. Check the PMID direction and current filters.');
      intents = next;
      message = 'Loaded '+next.size.toLocaleString()+' classified pairs for this session.';
    } catch (e) { message = e.message; }
    event.target.value = '';
  }
</script>
<section>
  <h4>Citing → cited paper</h4>
  {#each Object.entries(intentColors) as [type,color] (type)}
    <div><i style:background={color}></i>{type}<b>{counts[type] || 0}</b></div>
  {/each}
  <details>
    <summary>Import classifications</summary>
    <p>Download the current links. Fill in classification using evidence for each citing and cited PMID pair. Leave unknowns blank. Multiple labels for a pair appear as Mixed.</p>
    <button disabled={!edges.length} on:click={download}>Download CSV template</button>
    <label>Load CSV locally<input type="file" accept=".csv,text/csv" on:change={load} /></label>
    <p>Each import replaces the previous file. Reloading clears it.</p>
    {#if intents.size}<button on:click={()=>{intents=new Map();message='';}}>Clear classifications</button>{/if}
    <p role="status">{message}</p>
  </details>
</section>
<style>
  section { padding:12px; border-top:1px solid #e2e7eb; }
  h4 { margin:0 0 8px; }
  div { display:flex; align-items:center; gap:8px; padding:3px 0; }
  i { width:22px; height:3px; }
  b { margin-left:auto; }
  details,label { display:block; margin-top:10px; }
  input { display:block; max-width:100%; margin:6px 0; }
  button,summary { cursor:pointer; color:#214f73; }
  button { background:white; border:1px solid #ccd6de; padding:6px; border-radius:5px; }
  p { font-size:12px; line-height:1.4; }
</style>
