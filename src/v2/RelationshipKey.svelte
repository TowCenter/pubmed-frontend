<script>
  import InfoTip from "./InfoTip.svelte";
  import {questions} from './questions.js';

  export let relation;
  export let coverage=undefined, hasPolicy=false, policy=false, policyPreset=false;
  $: coauthors=relation==='coauthors';
  $: diagramHeight=coauthors?88:188;
  $: top=hasPolicy?52:0;
  $: axis=coauthors?170:152;
  function togglePolicy(){
    policy=!policy;
    if(!policy)policyPreset=false;
  }
  function selectView(key){
    policyPreset=key==='policy';
    if(policyPreset)policy=true;
    relation=policyPreset?'all':key;
    hiddenRelations=[];
  }
  export let expansion;
  export let hiddenRelations=[];
  const views=['all','orgLinks','coauthors'];
  const toggles={funding:'funding',affiliations:'AFFILIATED_WITH',conflicts:'DISCLOSED_COI'};
  function choose(key){
    if(key==='authorship' && (relation==='all' || relation==='orgLinks')){
      relation=relation==='all'?'orgLinks':'all';
      return;
    }
    const edge=toggles[key];
    if(edge && (relation==='orgLinks' || relation==='all')){
      hiddenRelations=hiddenRelations.includes(edge)
        ?hiddenRelations.filter(item=>item!==edge):[...hiddenRelations,edge];
      if(expansion)expansion={...expansion,disabled:[]};
      return;
    }
    hiddenRelations=[];
    relation=relation===key?'all':key;
  }
  function activate(event,key){
    if(event.key!=='Enter' && event.key!==' ')return;
    event.preventDefault();
    if(!event.repeat)choose(key);
  }
  $: active=new Set(questions[relation][1].filter(key=>!hiddenRelations.includes(key)));
  $: disclosure=active.has('DISCLOSED_COI');
  $: wrote=active.has('AUTHORED');
  $: funding=active.has('funding');
  $: affiliation=active.has('AFFILIATED_WITH');
</script>
<div class="question">
  <svg viewBox={'0 '+(-top)+' 340 '+(diagramHeight+top)} role="group" aria-label="Network relationships">
  {#if hasPolicy}
    <g class="edge" role="button" tabindex="0" aria-label="Policy documents citing papers" aria-pressed={policy}
       class:muted={!policy} color="#148266" on:click={togglePolicy}
       on:keydown={e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();if(!e.repeat)togglePolicy()}}}>
      <path class="hit" d={'M'+axis+' -19 V'+(coauthors?43:76)}/>
      <path d={'M'+axis+' -19 V'+(coauthors?43:76)}/>
      <text x={axis} y="0">Cited by</text>
    </g>
    <g class="entity" class:muted={!policy}>
      <rect x={axis-65} y="-49" width="130" height="30" rx="15" fill="#148266"/>
      <text class="node" x={axis} y="-30">Policy document</text>
    </g>
  {/if}
  {#if coauthors}
    <g color="#254c6f">
      <path d="M72 58 H128 M122 53 L128 58 L122 63 M268 58 H212 M218 53 L212 58 L218 63"/>
      <text x="100" y="41">Wrote</text><text x="240" y="41">Wrote</text>
      {#each [42,298] as x (x)}
        <g class="entity">
        <rect x={x-40} y="43" width="80" height="30" rx="15" fill="#80b5df"/>
        <text class="node" {x} y="62">{x===42?'Author':'Co-author'}</text></g>
      {/each}
      <g class="entity">
      <rect x="130" y="43" width="80" height="30" rx="15" fill="#9151ae"/>
      <text class="node" x="170" y="62">Paper</text></g>
    </g>
  {:else}
    <defs>
      <marker id="direction" markerWidth="5" markerHeight="5" refX="4.5" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#716d66"/></marker>
      <marker id="coi-direction" markerWidth="4" markerHeight="4" refX="3.8" refY="2" orient="auto"><path d="M0 0L4 2L0 4Z" fill="#b84621"/></marker>
    </defs>
    <g class="edge wrote" role="button" aria-pressed={wrote}
      on:click={()=>choose('authorship')} on:keydown={e=>activate(e,'authorship')} aria-label="Wrote — Author and PMID" tabindex="0" class:muted={!wrote} color="#254c6f">
      <path class="hit" d="M40 76 C40 6 140 6 140 74"/>
      <path d="M40 76 C40 6 140 6 140 74" marker-end="url(#direction)"/>
      <text x="90" y="27">Wrote</text>
    </g>
    <g class="edge funding" role="button" aria-pressed={funding}
      on:click={()=>choose('funding')} on:keydown={e=>activate(e,'funding')} aria-label="Funding — Organization and PMID" tabindex="0" class:muted={!funding} color="#a95629">
      <path class="hit" d="M282 76 C282 6 180 6 180 74"/>
      <path d="M282 76 C282 6 180 6 180 74" marker-end="url(#direction)"/>
      <text x="231" y="27">Funded</text>
    </g>
    <g class="edge affiliation" role="button" aria-pressed={affiliation}
      on:click={()=>choose('affiliations')} on:keydown={e=>activate(e,'affiliations')} aria-label="Affiliation — Author and organization" tabindex="0" class:muted={!affiliation} color="#237775">
      <path class="hit" d="M40 106 C52 192 270 192 282 106"/>
      <path d="M40 106 C52 192 270 192 282 106"/>
      <text x="161" y="175">Affiliation</text>
    </g>
    <g class="edge disclosure" role="button" aria-pressed={disclosure}
      on:click={()=>choose('conflicts')} on:keydown={e=>activate(e,'conflicts')} aria-label="Disclosure — Author, PMID and organization" tabindex="0" class:muted={!disclosure} color="#b84621">
      <path class="hit" d="M76 91 H160 H226"/>
      <path d="M76 91 H160 H226" marker-end="url(#coi-direction)"/>
      <text x="152" y="128">Disclosed COI</text>
    </g>
    <g class="entity author" class:muted={!wrote&&!affiliation&&!disclosure}><rect x="4" y="76" width="72" height="30" rx="15" fill="#80b5df"/><text class="node" x="40" y="95">Author</text></g>
    <g class="entity paper" class:muted={!wrote&&!funding&&!disclosure}><rect x="101" y="76" width="102" height="30" rx="15" fill="#9151ae"/><text class="node" x="152" y="95">Paper (PMID)</text></g>
    <g class="entity org" class:muted={!funding&&!disclosure&&!affiliation}><rect x="228" y="76" width="108" height="30" rx="15" fill="#bb4923"/><text class="node" x="282" y="95">Organization</text></g>
  {/if}
  </svg>
  {#if hasPolicy && policy && coverage!=null}<div class="hint">Overton coverage · {coverage} papers checked</div>{/if}
  <div class="views" role="group" aria-label="Network views">
    {#each views as key (key)}
      <button aria-pressed={!policyPreset && relation===key} on:click={()=>selectView(key)}>{questions[key][0]}</button>
    {/each}
    {#if hasPolicy}<button aria-pressed={policyPreset} on:click={()=>selectView('policy')}>Policy citations</button>{/if}
    {#if relation==='orgLinks' || relation==='all'}
      <InfoTip label="Relationship diagram instructions">Click a line to show or hide a relationship.</InfoTip>
      {#if hiddenRelations.length}<button on:click={()=>hiddenRelations=[]}>Restore</button>{/if}
    {/if}
  </div>



</div>
<style>
  .hint{font-size:12px;color:#625e56;margin-top:8px}
  .question{font-size:14px;margin:0 0 16px}
  .views{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}
  button{font:500 12px/1.3 Arial,sans-serif;color:#48453e;background:transparent;border:1px solid #c9c4ba;border-radius:16px;padding:6px 10px;cursor:pointer}
  button:hover{background:#e6e2d9;border-color:#878179}
  button[aria-pressed=true]{background:#34332f;color:white;border-color:#34332f}
  svg{width:100%;display:block;font:12px system-ui;text-anchor:middle}
  g path{stroke:currentColor;stroke-width:1.6;fill:none}
  g text{fill:currentColor;stroke:#f2efe9;stroke-width:5px;paint-order:stroke;stroke-linejoin:round}
  .edge:not(.disclosure) path:not(.hit){stroke-width:1.35}
  .disclosure path{stroke-width:2.2}
  .disclosure text:first-of-type{font-weight:650}
  .edge path.hit{stroke:transparent;stroke-width:14;pointer-events:stroke}
  .edge text{pointer-events:bounding-box}
  .edge,.entity{transition:opacity .14s ease,filter .14s ease}
  .edge{cursor:pointer;touch-action:manipulation}
  .edge.muted text{text-decoration:line-through}
  .edge.muted:hover text{text-decoration:none}
  svg:has(.edge:is(:hover,:focus-visible)) .edge:not(:hover,:focus-visible),
  svg:has(.wrote:is(:hover,:focus-visible)) .org,
  svg:has(.funding:is(:hover,:focus-visible)) .author,
  svg:has(.affiliation:is(:hover,:focus-visible)) .paper{filter:grayscale(1);opacity:.2}
  .edge:is(:hover,:focus-visible),
  .edge:is(:hover,:focus-visible) ~ .entity{filter:none;opacity:1}
  .edge:is(:hover,:focus-visible) path:not(.hit){stroke-width:2.6}
  .edge:is(:hover,:focus-visible) text{font-weight:650}
  .node{fill:white;stroke:none;font-weight:600}
  rect[fill="#80b5df"] + .node{fill:#132e44}
  .muted{filter:grayscale(1);opacity:.32}
</style>
