<script>
  import InfoTip from "./InfoTip.svelte";
  import {organizationFocus} from './organizationFocus.js';
  export let shades,logic;
  export let slug, sample=null, policyPreset=false;
  import {indexDisclosures,matchingDisclosures,authorDetails,affiliationDetails} from './authorEvidence.js';
  import {statementParts,disclosureExcerpt} from './disclosureStatement.js';
  import {onDestroy,tick} from 'svelte';
  import {fade} from 'svelte/transition';
  import {journalCitedness} from './journals.js';
  import {metrics,typeName} from './explore.js';
  import CoiNetwork from '../components/V2CoiNetwork.svelte';
  export let graph, enabled, relation, matches, onPaper;
  const labels={Journal:'Journals',Org:'Organizations',Author:'Authors',Paper:'Papers'};
  let kind=relation==='citations'?'Paper':'Org';
  let metric='', term='', chosen='', page=0, panel=typeof window!=='undefined' && window.innerWidth>=1100;
  $: if(policyPreset){kind='Paper';metric='policy';term='';chosen='';page=0}
  let hoverId=null, journal='';
  export let expansion,levels,updateLevels;
  export let people,orgs,pmids,updating;
  let pinned=null, renderer, visits=[], pendingBack=null;
  $: previousVisit=visits.at(-1);
  $: returnLabel=previousVisit?.chosen || previousVisit?.journal || previousVisit?.pinId
    ? 'Back' : journal ? 'Journals' : 'Rankings';
  function remember() {
    pendingBack=null;
    visits=[...visits,{people:[...people],orgs:[...orgs],pmids:[...pmids],
      chosen,journal,kind,metric,term,page,pinId:pinned?.id}];
  }
  function applyBack(entry) {
    page=entry.page;
    pinned=result.lookup.get(entry.pinId) || null;
    renderer?.restorePin(pinned);
  }
  function back() {
    const entry=visits.at(-1);
    if(!entry)return;
    visits=visits.slice(0,-1);
    ({chosen,journal,kind,metric,term}=entry);
    hoverId=null;
    tip=null;
    const changed=JSON.stringify([people,orgs,pmids])!==JSON.stringify([entry.people,entry.orgs,entry.pmids]);
    if(changed || selecting){
      pendingBack=entry;
      ({people,orgs,pmids}=entry);
    } else applyBack(entry);
  }
  function focusNode(node){
    if((node?.id || null)===(pinned?.id || null))return;
    remember();
    pinned=node;
  }
  const emptyGraph={nodes:[],links:[],lookup:new Map(),types:new Map(),roots:new Set(),shared:new Set()};
  let result=emptyGraph,selecting=true,selectionId=0,rankId=0;
  import {delayedStatus} from './delayedStatus.js';
  let showNetworkStatus=false,showRankStatus=false;
  const networkStatus=delayedStatus(value=>showNetworkStatus=value);
  const rankStatus=delayedStatus(value=>showRankStatus=value);
  onDestroy(()=>{networkStatus(false);rankStatus(false);});
  let lastScope;
  function selectScope(engine,query,pilot){
    const key=JSON.stringify(query);
    if(lastScope?.engine===engine && lastScope.key===key && lastScope.pilot===pilot)return;
    lastScope={engine,key,pilot};
    ranking=false;
    const id=++selectionId;
    rankId++;
    selecting=true;
    engine.select(query,next=>{
      if(id!==selectionId)return;
      result={...next,legend:query.legend,policyPreset};
      updateLevels(next.levels||[]);
      selecting=false;
      page=0;
      const entry=pendingBack;
      pendingBack=null;
      if(entry)tick().then(()=>{if(id===selectionId)applyBack(entry)});
    },pilot);
  }
  let legend=null;
  $: if(!updating)selectScope(graph,{people,orgs,pmids,legend,expansion},sample);
  $: activeIds=result.roots;
  $: count=people.length+orgs.length+pmids.length;
  $: if(activeIds) pinned=null;
  function selectNodes(nodes){
    people=nodes.filter(n=>n.label==='Author').map(n=>n.name);
    orgs=nodes.filter(n=>n.label==='Org').map(n=>n.name);
    pmids=nodes.filter(n=>n.label==='Paper').map(n=>n.name);
  }
  function toggle(id){
    if(result.lookup.get(id)?.label==='Policy'){focusNode(result.lookup.get(id));return}
    remember();
    const next=new Set(activeIds);
    if(!next.delete(id))next.add(id);
    selectNodes([...next].map(key=>result.lookup.get(key)));
  }
  const size=8;
  function highlights(g,hits){
    if(!hits)return null;
    const found=new Set();
    for(const l of g.links)if(l.rel==='AUTHORED' && hits.has(l.source.slice(2)))found.add(l.target);
    for(const l of g.links)if((l.rel==='funding' && hits.has(l.target.slice(2))))found.add(l.source);
    else if((l.rel==='AFFILIATED_WITH'||l.rel==='DISCLOSED_COI') && found.has(l.source))found.add(l.target);
    return found;
  }
  $: marked=highlights(result,matches);
  $: choices=Object.keys(metrics).filter(k=>(k==='Paper' && result.policy?.papers.length) || metrics[k].some(([m])=>enabled.has(m==='mostCited'?'CITES':m))).concat(enabled.size?['Journal']:[]);
  $: tab=choices.includes(kind)?kind:choices[0];
  $: measures=[
    ...(tab ? [['papers','Total papers'],['mostCited','Most cited']] : []),
    ...(tab==='Journal' ? [
      ['meanCitedness','OpenAlex two-year mean citedness'],
      ...(enabled.has('funding') && enabled.has('DISCLOSED_COI') ? [['either','Industry funding or COI']] : []),
      ...(enabled.has('funding') ? [['funded','Industry funding']] : []),
      ...(enabled.has('DISCLOSED_COI') ? [['disclosed','Industry COI']] : [])
    ] : []),
    ...(tab==='Author' ? [['connections','Direct connections']] : []),
    ...(metrics[tab]||[]).filter(([m])=>!(tab==='Author' && m==='AUTHORED') && enabled.has(m)),
    ...(tab==='Paper' && result.policy?.papers.length ? [['policy','Policy documents citing the paper']] : [])
  ];
  $: measure=measures.find(([m])=>m===metric)||measures[0];
  $: focus=result.lookup.get(chosen);
  $: if(tab!=='Journal')journal='';
  let rows=[],total=0,offset=0,ranking=false;
  function rank(scope,params){
    const id=++rankId;
    if(scope.policy && params.metric==='policy' && (params.focus==null || focus?.label==='Paper')){
      const items=params.focus==null ? scope.policy.papers.filter(n=>(title(n)+' '+n.name).toLowerCase().includes(params.term.toLowerCase()))
        .map(node=>({node,count:scope.policy.peers.get(node.id)?.size||0})).sort((a,b)=>b.count-a.count)
        : [...(scope.policy.peers.get(focus.id)||[])].map(id=>({node:scope.lookup.get(id),label:'Cited by'}));
      total=items.length;
      offset=Math.max(0,Math.min(params.page,Math.ceil(total/size)-1))*size;
      rows=items.slice(offset,offset+size);
      ranking=false;
      return;
    }
    ranking=true;
    scope.rank(params,response=>{
      if(id!==rankId)return;
      ({rows,total,offset}=response);
      ranking=false;
    });
  }
  $: if(panel && measure && result.rank && !updating && !selecting){
    rank(result,{tab,journal,metric:measure[0],term,focus:focus?.workerIndex,page,size});
  }
  $: networkStatus(updating || selecting);
  $: rankStatus(panel && !!measure && (updating || selecting || ranking));
  $: lastPage=Math.max(0,Math.ceil(total/size)-1);
  onDestroy(()=>{selectionId++;rankId++;});
  function choose(id){
    if(result.lookup.get(id)?.label==='Policy'){focusNode(result.lookup.get(id));hoverId=id;return}
    remember();
    chosen=id;page=0;hoverId=null;
    if(id)selectNodes([result.lookup.get(id)]);
  }
  export let teams,visibleIds,authorMap,orgMap,affiliationRows,allPapers,orgAliases;
  let sidePanel, disclosureHeading, request=null, statementIndex=0, recentAuthor=null, hoverTimer;
  function authorHover(detail){
    tip=detail;
    clearTimeout(hoverTimer);
    if(detail)recentAuthor=detail.node;
    else hoverTimer=setTimeout(()=>recentAuthor=null,1600);
  }
  onDestroy(()=>clearTimeout(hoverTimer));
  async function openStatement(node,pmids=null,organizations=selectedOrgs){
    const author=node.label==='Author'?node.name:undefined;
    request={node,author,orgs:[...organizations],pmids:pmids && new Set(pmids.map(String))};
    statementIndex=0;
    panel=true;
    await tick();
    if(sidePanel)sidePanel.scrollTop=0;
    disclosureHeading?.focus({preventScroll:true});
  }
  let lastAuthorFilter='';
  function syncAuthorDisclosure(authors,organizations){
    const key=JSON.stringify([authors,organizations]);
    if(key===lastAuthorFilter)return;
    lastAuthorFilter=key;
    if(authors.length===1 && enabled.has('DISCLOSED_COI')){
      openStatement({label:'Author',name:authors[0]},null,organizations);
    }else if(request)request=null;
  }
  $: syncAuthorDisclosure(people,orgs);
  function paperStatement(paper,entries,aliases){
    if(!paper)return null;
    const parts=statementParts(paper.disclosure||'',entries,aliases);
    const disclosures=new Map();
    for(const entry of entries){
      const key=JSON.stringify([entry.author,entry.org]);
      if(!disclosures.has(key))disclosures.set(key,{author:entry.author,org:entry.org,reasons:new Set()});
      for(const reason of entry.reasons||[])disclosures.get(key).reasons.add(reason);
    }
    const matches=[...disclosures.values()];
    return {node:{name:paper.pmid,title:paper.title},parts,matches};
  }
  $: paperById=new Map(allPapers.map(p=>[p.pmid,p]));
  $: entries=request ? (request.node.label==='Paper' && !request.author && !request.orgs.length
    ? evidence?.byPaper.get(String(request.node.name)) || []
    : matchingDisclosures(evidence,request.author,request.orgs,visibleIds,[],[]))
    .filter(r=>request.pmids ? request.pmids.has(String(r.pmid)) : request.node.label==='Author'||r.pmid===request.node.name) : [];
  $: ownPapers=new Set(entries.filter(r=>r.author===request?.author).map(r=>r.pmid));
  $: paperIds=[...new Set(entries.map(r=>r.pmid))].sort((a,b)=>Number(ownPapers.has(b))-Number(ownPapers.has(a)) || Number(b)-Number(a));
  $: excerpt=currentId ? disclosureExcerpt(entries.filter(r=>r.pmid===currentId && (!ownPapers.has(currentId) || r.author===request?.author)),paperById,orgAliases) : null;
  $: currentId=paperIds[statementIndex];
  $: statement=currentId ? paperStatement(paperById.get(currentId),entries.filter(r=>r.pmid===currentId),orgAliases) : null;
  let tip=null, records, loading=false, failed=false;
  async function loadEvidence(){
    if (records || loading || failed) return;
    loading=true;
    try{
      const response=await fetch(import.meta.env.BASE_URL+'disclosures-'+slug+'.json');
      if(!response.ok)throw Error();
      records=await response.json();
    }catch{failed=true;}
    finally{loading=false;}
  }
  $: if(request || tip)loadEvidence();
  let cachedEvidence;
  function getEvidence(data,authors,organizations,source){
    const prev=cachedEvidence;
    if(prev && prev.data===data && prev.authors===authors && prev.organizations===organizations && prev.source===source)return prev.index;
    const index=indexDisclosures(data||[],authors,organizations,source);
    cachedEvidence={data,authors,organizations,source,index};
    return index;
  }
  $: evidence=(request || tip || orgs.length || pinned || recentAuthor || records) ? getEvidence(records,authorMap,orgMap,teams) : null;
  $: spotlight=organizationFocus(result,evidence,visibleIds);
  $: affiliations=request?.node.label==='Author' && records && affiliationDetails(affiliationRows,authorMap,orgMap,visibleIds);
  $: selectedOrgs=orgs.length?orgs:pinned?.label==='Org'?[pinned.name]:[];
  $: currentAuthor=tip?.node || (pinned?.label==='Author'?pinned:recentAuthor);
  $: rowsForAuthor=matchingDisclosures(evidence,currentAuthor?.name,selectedOrgs,visibleIds,[],[]);
  $: details=currentAuthor ? authorDetails(currentAuthor,rowsForAuthor.filter(r=>r.author===currentAuthor.name),selectedOrgs,result.lookup):[];
  $: shared=rowsForAuthor.filter(r=>currentAuthor && r.author!==currentAuthor.name);
  // Keep organization evidence stable when the pointer moves between authors.
  $: orgOutlines=selectedOrgs.length ? new Set(matchingDisclosures(evidence,null,selectedOrgs,visibleIds,[],[]).map(r=>String(r.pmid))) : null;
  $: outlined=!enabled.has('DISCLOSED_COI') ? null : orgOutlines ?? (currentAuthor ? new Set(rowsForAuthor.map(r=>String(r.pmid))) : null);
  $: if(activeIds){tip=null;recentAuthor=null;}
  function placeAuthorTip(el,point){
    function place(){
      const {x,y,width,height}=point;
      const left=x<width/2 ? width-el.offsetWidth-12 : 12;
      el.style.left=Math.max(4,left)+'px';
      el.style.top=Math.max(4,y<height/2 ? height-el.offsetHeight-62 : 54)+'px';
    }
    const observer=new ResizeObserver(place);
    observer.observe(el);
    return {update(next){point=next;place()},destroy(){observer.disconnect()}};
  }
  function title(n){
    if(n.label==='Org' && n.memberNames?.length>1)return n.name+' ×'+n.memberNames.length;
    return n.title||n.name;
  }
  function category(n,types){if(n.label==='Policy')return [n.record.source,n.record.date].filter(Boolean).join(' · ');return types.get(n.id)?.map(typeName).join(' · ') || (n.label==='Paper'?'PMID '+n.name:'Author')}
</script>

{#snippet disclosureRow(row,showAuthor)}
  <div class="disclosure-row">
    {#if showAuthor}<strong>{row.author}</strong>{/if}
    <span>{row.org}</span>
    <small>{row.reasons.size?[...row.reasons].join(', '):'COI reason not recorded'}</small>
  </div>
{/snippet}

<div class="explore">
    <div class="graph">
      {#if showNetworkStatus}<small class="pending" role="status">Updating network…</small>
      {/if}
      {#if result.rank}
      <CoiNetwork bind:this={renderer} on:legendchange={e=>legend=e.detail} {shades} {spotlight} workerScope={result} nodeLookup={result.lookup} on:authorhover={e=>authorHover(e.detail)} disclosurePmids={outlined} on:painted {hoverId} nodes={result.nodes} links={result.links} mode="all" viewKind="all" evidenceIndex={null} showContext={false}
        minDegree={0} searchPmids={matches} matchedNodes={marked} highlightIds={activeIds} expandDepth={1}
        on:nodeclick={e=>{if(e.detail.label==="Author" && pinned)openStatement(e.detail)}} on:disclosureclick={e=>openStatement(e.detail)} on:focuschange={e=>focusNode(e.detail)} on:nodetoggle={e=>toggle(e.detail.id)}>
        <svelte:fragment slot="graphDepth">
          {#if count===1 && levels.length>1 && expansion}
            <div class="stepper" role="group" aria-label="Degrees of connection">
              <span>Depth</span>
              <InfoTip label="Degrees of connection help">Adjust how many steps to follow from the selected entity.</InfoTip>
              <button aria-label="Decrease degree" disabled={expansion.depth<=1}
                on:click={()=>expansion={...expansion,depth:expansion.depth-1}}>−</button>
              <output aria-live="polite">{expansion.depth}</output>
              <button aria-label="Increase degree" disabled={expansion.depth>=3 || levels.length<=expansion.depth}
                on:click={()=>expansion={...expansion,depth:expansion.depth+1}}>+</button>
            </div>
          {/if}
        </svelte:fragment>
        <svelte:fragment slot="selectionStatus">
          {#if count}
            <div class="selection-status">
          <button class="show-all" on:click={()=>{remember();chosen='';selectNodes([])}}>Clear selection</button>
          {#if count>1}<span>{logic}</span>{/if}
          <span class="node-count" aria-live="polite">{result.nodes.length.toLocaleString()} nodes</span>
            </div>
          {/if}
        </svelte:fragment>
      </CoiNetwork>
      {/if}
      {#if tip}
        <div class="author-tip" role="tooltip" use:placeAuthorTip={tip}>
          <b>{tip.node.name}</b>
          {#if loading}<small>Loading disclosures…</small>{/if}
          {#if failed}<small>Disclosure details unavailable.</small>{/if}
          {#if details.length || shared.length}
            <small>{details.filter(d=>!d.affiliation).length} conflicts of interest · {details.filter(d=>d.affiliation).length} affiliations</small>
            {#if shared.length}<small>Co-author disclosures on shared papers</small>{/if}
          {:else if !loading && !failed}
            <small>No matching disclosure or affiliation found.</small>
          {/if}
        </div>
      {/if}
      {#if pinned}
        <div class="pin">
          <small>{pinned.label==='Author' ? (pinned.coi?'Author · Conflict of interest recorded':'Author · No conflict of interest recorded') : category(pinned,result.types)}</small>
          <b>{title(pinned)}</b>
          {#if pinned.label==='Author'}<button on:click={()=>openStatement(pinned)}>View disclosures</button>{/if}
          {#if pinned.label==='Policy'}
            <a href={'https://app.overton.io/document.php?policy_document_id='+encodeURIComponent(pinned.record.id)} target="_blank" rel="noreferrer">Open in Overton ↗</a>
            <button on:click={()=>{pinned=null;hoverId=null}}>Close</button>
          {:else}
          <button on:click={()=>{remember();selectNodes([pinned])}}>Focus here</button>
          <button on:click={()=>toggle(pinned.id)}>{activeIds.has(pinned.id)?'Remove from selection':'Add to selection'}</button>
          {#if pinned.label==='Paper'}<button on:click={()=>onPaper(pinned.name)}>Read paper</button>{/if}
          {/if}
        </div>
      {/if}
    </div>
    <aside bind:this={sidePanel} class:collapsed={!panel} aria-label={request?"Disclosure reasons":"Rankings"}>
      <div class="top">
        {#if request && panel}<button class="link" on:click={()=>request=null}>← Back</button>
        {:else if previousVisit}<button class="link history-back" on:click={back} aria-label={'Go back to '+(returnLabel==='Back'?'previous entity':returnLabel)}>← {panel?returnLabel:'Back'}</button>
        {:else if panel && journal}<button class="link" on:click={()=>{journal='';page=0;hoverId=null}}>← Journals</button>
        {:else if panel && focus}<button class="link" on:click={()=>choose('')}>← Rankings</button>
        {:else if panel}<strong>Rankings</strong>{/if}
        <button class="toggle" aria-expanded={panel} aria-label={panel?'Collapse rankings':'Expand rankings'}
          on:click={()=>{panel=!panel;hoverId=null}}>{panel?'Hide ›':'‹ Rankings'}</button>
      </div>
    {#if panel}
    {#if request}
      <section class="disclosure-panel" aria-label="Disclosure reasons">
        <small>Disclosure reasons</small>
        <h2 tabindex="-1" bind:this={disclosureHeading}>{request.author || 'Paper disclosures'}</h2>
        {#if loading}<p>Loading disclosures…</p>
        {:else if failed}<p>Disclosure details are unavailable.</p>
        {:else if statement}
          {@const own=statement.matches.filter(row=>!request.author || row.author===request.author)}
          {@const others=statement.matches.filter(row=>request.author && row.author!==request.author)}
          {#each own as row}{@render disclosureRow(row,!request.author)}{/each}
          {#if !own.length}<p>The matching disclosure on this paper was made by a co-author.</p>{/if}
          {#key currentId}
            {#if others.length}
              <details open={!own.length}><summary>Co-author disclosures ({new Set(others.map(r=>r.author)).size})</summary>
                {#each others as row}{@render disclosureRow(row,true)}{/each}
              </details>
            {/if}
            {#if excerpt}
              <blockquote class="excerpt" aria-label="Excerpt from the original disclosure">{excerpt.before}<mark class="org">{excerpt.name}</mark>{excerpt.after}</blockquote>
            {/if}
            <details><summary>Full disclosure &amp; paper details</summary>
              <p class="source-paper">{title(statement.node)}<br><a href={'https://pubmed.ncbi.nlm.nih.gov/'+statement.node.name+'/'} target="_blank" rel="noreferrer">PMID {statement.node.name} ↗</a></p>
              {#if statement.parts.length}
                <blockquote>{#each statement.parts as part, position (position)}{#if part.kind}<mark class:org={part.kind==='org'}>{part.text}</mark>{:else}{part.text}{/if}{/each}</blockquote>
              {:else}<p>The original statement is unavailable for this paper.</p>{/if}
              <button class="link" on:click={()=>onPaper(statement.node.name)}>Read paper details</button>
            </details>
          {/key}
    {#if paperIds.length>1}
      <nav aria-label="Disclosure papers">
        <button disabled={!statementIndex} on:click={()=>statementIndex--}>← Previous</button>
        {statementIndex+1} of {paperIds.length} papers
        <button disabled={statementIndex===paperIds.length-1} on:click={()=>statementIndex++}>Next →</button>
      </nav>
    {/if}
        {:else}<p>No disclosure matched the current filters.</p>{/if}
    {#if request.author && affiliations?.get(request.author)?.size}
      <details><summary>Affiliations</summary>
        {#each [...affiliations.get(request.author)] as [name,entry] (name)}
          <div class="evidence"><strong>{name}</strong> · PMID {entry.pmid}
            {#if entry.text!==name}<div>{entry.text}</div>{/if}
          </div>
        {/each}
      </details>
    {/if}
      </section>
    {:else if !choices.length}
    <p>Turn on a relationship in the diagram to see rankings.</p>
  {:else}
    {#key focus?.id || journal || tab}
      <div in:fade={{duration:140}}>
        {#if journal}
          <h2>{journal}</h2>
          {#if journalCitedness(journal)}
            <small>OpenAlex two-year mean citedness ({journalCitedness(journal).year}) · {journalCitedness(journal).value.toFixed(2)}</small>
          {:else}<small>OpenAlex mean citedness unavailable</small>{/if}

        {:else if focus}
          <small>{category(focus,result.types)}</small>
          <h2>{title(focus)}</h2>
          {#if focus.label==='Author'}<button class="link" on:click={()=>openStatement(focus)}>Disclosure reasons</button>{/if}
          {#if focus.label==='Paper'}<button class="link" on:click={()=>onPaper(focus.name)}>Read paper details ↗</button>{/if}
          <p>Direct connections matching your filters.</p>
        {:else}
          <div class="tabs">
            {#each choices as k (k)}
              <button aria-pressed={tab===k} on:click={()=>{kind=k;metric='';page=0;term=''}}>{labels[k]}</button>
            {/each}
          </div>
          <div class="paper-total">{visibleIds.size.toLocaleString()} {visibleIds.size===1?'paper':'papers'} matching filters</div>
          <input type="search" placeholder={'Search '+labels[tab].toLowerCase()+'…'} aria-label={'Search '+labels[tab]} bind:value={term} on:input={()=>page=0}/>
          <div class="controls">
          <div class="rank-control"><label for="network-rank-by">Rank by</label> <InfoTip label="Ranking method help">{measure[0]==='meanCitedness'?'Matching papers':measure[1]} · {total} {total===1?'paper':'papers'}{#if tab==='Org'} ×N counts merged source names, including address variants. Review them in Combined nodes.{/if}</InfoTip>
            <select id="network-rank-by" value={measure[0]} on:change={e=>{metric=e.currentTarget.value;page=0}}>
              {#each measures as [key,text] (key)}<option value={key}>{text}</option>{/each}
            </select>
          </div>
          </div>
          <p>{measure[0]==='meanCitedness' ? 'Average citations per work over two years, as reported by OpenAlex for the journal. Only journals with a recorded score appear.' : measure[0]==='mostCited' ? 'Counts citations from within this dataset to matching papers. Each linked paper contributes once per ranking entry.' : measure[0]==='papers' ? (tab==='Paper' ? 'All matching papers, sorted by title.' : 'Each matching PMID counts once.') : tab==='Journal' ? 'Each paper counts once, even when it has both funding and an author disclosure. Only organizations classified as industry count.' : measure[0]==='policy' ? 'Distinct citing policy documents per checked paper in this view. A citation does not imply endorsement.' : measure[0]==='connections'
            ? 'Each paper and organization directly linked to an author in this view counts once. Co-authors connect through papers.'
            : 'Rankings include all matching results.'}</p>
        {/if}
        {#if showRankStatus}
          <p role="status">Updating rankings…</p>
        {:else}
        {#each rows as row,i (row)}
          {@const n=row.node}
          {#if row.journal}
            <button class="row" disabled={updating || selecting || ranking} on:click={()=>{remember();journal=row.journal;page=0}}>
              <span class="number">{offset+i+1}</span>
              <span class="name">{row.journal}<small>{[enabled.has('funding') && row.funded+' industry funded',enabled.has('DISCLOSED_COI') && row.disclosed+' industry COI'].filter(Boolean).join(' · ')}</small></span>
              <strong>{#if measure[0]==='meanCitedness'}{row.count.toFixed(2)} <small>{journalCitedness(row.journal)?.year}</small>{:else}{row.count.toLocaleString()} {measure[0]==='mostCited'?(row.count===1?'citation':'citations'):(row.count===1?'paper':'papers')}{/if}</strong><span>→</span>
            </button>
          {:else if row.bits!=null}
            <button class="row" disabled={updating || selecting || ranking} on:mouseenter={()=>hoverId=n.id} on:mouseleave={()=>hoverId=null}
              on:focus={()=>hoverId=n.id} on:blur={()=>hoverId=null} on:click={()=>onPaper(n.name)}>
              <span class="name">{title(n)}<small>PMID {n.name}{#if row.bits} · {row.bits===3?'Industry funding and COI':row.bits===1?'Industry funding':'Industry COI'}{/if}</small></span><span>→</span>
            </button>
          {:else}
          <button class="row" class:marked={marked?.has(n.id) || (n.label==="Paper" && matches?.has(n.name))} on:mouseenter={()=>hoverId=n.id} on:mouseleave={()=>hoverId=null}
            on:focus={()=>hoverId=n.id} on:blur={()=>hoverId=null} disabled={updating || selecting || ranking} on:click={()=>row.paperOnly?onPaper(n.name):row.pmids?openStatement(n,row.pmids):choose(n.id)}>
            {#if !focus}<span class="number">{offset+i+1}</span>{/if}
            <span class="name">{title(n)}{#if row.pmids}<small>PMID {row.pmids[0]}{row.pmids.length>1?' +'+(row.pmids.length-1):''}</small>{:else if n.label!=='Author'}<small>{category(n,result.types)}</small>{/if}</span>
            {#if !row.paperOnly}<strong>{focus?row.label:row.count.toLocaleString()}{#if !focus && measure[0]==='papers'} {row.count===1?'paper':'papers'}{:else if !focus && measure[0]==='mostCited'} {row.count===1?'citation':'citations'}{/if}</strong>{/if}<span>→</span>
          </button>
          {/if}
        {:else}
          <p>{measure[0]==='meanCitedness' && !journal?'No matching journals have a recorded OpenAlex score.':focus && measure[0]==='policy'?'No citing policy documents found in this sample.':'No results. Try a different relationship, name or filter.'}</p>
        {/each}
        {#if lastPage}
          <footer><button disabled={!offset} on:click={()=>page=offset/size-1}>Previous</button>
          {offset+1}–{Math.min(offset+size,total)} of {total.toLocaleString()}
          <button disabled={offset/size===lastPage} on:click={()=>page=offset/size+1}>Next</button></footer>
        {/if}
        {/if}
      </div>
    {/key}
    {/if}
    {/if}
    </aside>
</div>
<style>
  .pending{position:absolute;bottom:40px;left:12px;padding:4px 8px;background:#faf9f5;z-index:3;pointer-events:none}
  .disclosure-panel{line-height:1.5}
  .disclosure-panel h2{margin:4px 0 14px}
  .disclosure-row{display:grid;gap:2px;margin:8px 0 14px}
  .disclosure-row small{font-size:14px;color:#34312d}
  .disclosure-panel details{margin:12px 0}
  .disclosure-panel summary{cursor:pointer}
  .excerpt{border-left:2px solid #d7c7b8;padding-left:10px;font-size:13px}
  .source-paper{color:#565149;font-size:13px}
  .disclosure-panel a{color:#254c6f}
  .disclosure-panel nav{display:flex;align-items:center;justify-content:space-between;margin:16px 0;font-size:12px}
  blockquote{margin:16px 0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7}
  mark{background:#ffe590;color:inherit;border-radius:2px}
  mark.org{background:#ffc5a0;color:#632306}
  .explore{height:100%;display:flex;min-width:0}
  aside{width:clamp(278px,29%,350px);flex:none;box-sizing:border-box;overflow:auto;border-left:1px solid #ded9d0;padding:0 14px 18px;font-size:13px}
  aside.collapsed{width:38px;padding:0;overflow:hidden}
  .top{position:sticky;top:0;z-index:1;background:#faf9f5;padding:12px 0}
  .collapsed .top{flex-direction:column}
  .collapsed .history-back,.collapsed .toggle{writing-mode:vertical-rl;white-space:nowrap}
  .top .toggle{padding:6px;border:none;font-size:13px}
  .row strong{max-width:36%;font-size:12px;text-align:right}
  .rank-control{width:100%}
  .controls select{display:block;margin:4px 0;max-width:100%;width:100%}
  .tabs button{padding:6px 5px;font-size:12px}
  .top,footer,.tabs,.row{display:flex;align-items:center;gap:6px}
  .top,footer{justify-content:space-between;font-size:13px;margin-bottom:4px}
  button,input,select{font:inherit;color:inherit;cursor:pointer;padding:7px 10px;border-radius:5px;border:1px solid #d3cec4;background:transparent}
  button:hover{background:#eeeae1}button:disabled{opacity:.4}
  .link{padding:5px 0;border:0;color:#883919;text-decoration:underline;text-underline-offset:3px}
  h2{overflow-wrap:anywhere;font-size:18px;letter-spacing:-.035em;margin:0 0 18px;line-height:1.15}
  .tabs{display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:14px}
  .variants{margin-top:10px;line-height:1.4}
  .paper-total{font-weight:600;margin-top:12px}
  .tabs [aria-pressed=true]{background:#34332f;color:white}
  input{box-sizing:border-box;background:#fffefa;width:100%;padding:8px;margin:10px 0;cursor:text}
  .controls{display:flex;align-items:center;flex-wrap:wrap;gap:10px 22px}
  label,p,footer{font-size:13px;color:#645e55}
  select{font-weight:bold;margin-left:6px;max-width:80%}
  .row{border:0;border-top:1px solid #ded9d0;border-radius:0;text-align:left;width:100%;padding:12px 6px}
  .marked .name{color:#ad401a}
  .name{flex:1;overflow-wrap:anywhere;font-weight:600}
  small,.number{display:block;font-size:12px;color:#6d655a;font-weight:400}
  .number{min-width:16px}
  strong{font-size:14px;font-variant-numeric:tabular-nums}
  footer{margin-top:16px}.graph{container-type:inline-size;flex:1;min-width:0;min-height:0;height:100%;position:relative}
  .author-tip{position:absolute;z-index:9;pointer-events:none;background:#fffefa;box-shadow:0 3px 18px #302b2226;border-radius:7px;padding:12px;width:min(218px,46%);box-sizing:border-box;font:12px/1.4 Arial,sans-serif;overflow-wrap:anywhere;max-height:calc(100% - 8px);overflow:hidden}
  .author-tip b{font-size:14px}
  .author-tip small{display:block;font-size:11px;margin-top:3px}
  .evidence{margin:6px 0}
  .pin{position:absolute;left:10px;background:#fffefaf5;padding:6px 9px;border:1px solid #ded9d0;border-radius:6px;font-size:12px}
  .selection-status{display:flex;align-items:center;gap:6px;color:#625d55;font-size:11px}
  .selection-status .show-all{pointer-events:auto;background:transparent;border:0;text-decoration:underline;text-underline-offset:2px;font:inherit}
  .node-count{font-variant-numeric:tabular-nums}
  .graph button{padding:4px 6px}
  .pin{bottom:62px;max-width:min(350px,90%);overflow-wrap:anywhere}
  .pin b{display:block;margin:4px 0 7px;max-height:5em;overflow:auto;font-size:14px}
  .stepper{display:inline-flex;align-items:center;gap:2px;min-height:30px;color:#5b574f;font-size:12px}
  .stepper button{background:transparent;border:0;min-width:26px;min-height:28px}
  .stepper button:hover:not(:disabled){background:#e3dfd5}
  .stepper output{min-width:1.3em;text-align:center;font-variant-numeric:tabular-nums}
  .stepper button:disabled{opacity:.4;cursor:default}
  @media(pointer:coarse){.stepper button{min-height:40px;min-width:32px}}
  @media(max-width:960px){
    .explore{flex-direction:column}
    aside,aside.collapsed{width:100%;border-left:none;border-top:1px solid #ded9d0;max-height:42%;padding:0 12px}
    .collapsed .top{flex-direction:row}
    .collapsed .history-back,.collapsed .toggle{writing-mode:horizontal-tb}
    .top{padding:4px 0}
  }
</style>
