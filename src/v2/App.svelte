<script>
  import InfoTip from "./InfoTip.svelte";
  import {unpack} from './compact.js';
  import {collections,inventory,changeDataset} from './dataset.js';
  import DetailCard from '../components/DetailCard.svelte';
  import {readable} from 'svelte/store';
  export let slug;
  export let collection=collections.get(slug);
  const datasetTitle=slug==='e-cigs'?'E-cigarette':collection;
  const suffix=slug==='e-cigs'?'':'-'+slug;
  import {fly} from 'svelte/transition';
  import {onMount, tick} from 'svelte';
  import {select} from 'd3-selection';
  import {zoom, zoomIdentity} from 'd3-zoom';
  import {anchorTopics, drawSemanticLabels} from '../lib/topicLabels.js';
  import {quadtree} from 'd3-quadtree';

  import CombinedNodes from './CombinedNodes.svelte';
  import Explore from './Explore.svelte';
  const hasPolicy=import.meta.env.DEV && slug==='e-cigs';
  let policy=hasPolicy, policyPreset=false, sample, policyError=false;
  async function loadPolicy(){
    policyError=false;
    try{
      const res=await fetch('/api/policy/e-cigs',{cache:'no-store'});
      if(!res.ok)throw Error();
      sample=await res.json();
    }catch{policyError=true}
  }
  onMount(()=>{if(hasPolicy)void loadPolicy()});

  import RelationshipKey from './RelationshipKey.svelte';
  import {typeIndex,typeName} from './explore.js';
  import {questions} from './questions.js';
  let expansion=null,levels=[];
  $: rootKey=JSON.stringify([relation,people,orgs,pmids]);
  function resetExpansion(){
    expansion=people.length+orgs.length+pmids.length===1 ? {depth:['orgLinks','coauthors'].includes(relation)?2:1,disabled:[]} : null;
    levels=[];
  }
  $: if(rootKey)resetExpansion();
  function updateLevels(next){ levels=next; }
  let hiddenRelations=[];
  const defaultRelation='all';
  let relation=defaultRelation,logic='AND',type='',resetKey=0;
  const shades={2:36,3:62};
  $: enabled=new Set(questions[relation][1].filter(key=>!hiddenRelations.includes(key)));
  $: networkMode=relation==='orgLinks' && enabled.size===1
    ? enabled.has('funding')?'funding':enabled.has('AFFILIATED_WITH')?'affiliations':'conflicts'
    : relation;
  $: orgIndex=source ? typeIndex(source.types,options,resolved.companies) : new Map();
  $: typeOptions=source ? [...new Set(source.types.flatMap(row=>row[3]))].sort().concat('unclassified') : [];
  import MultiSelect from '../components/MultiSelect.svelte';
  import {buildInstitutionOptions} from '../lib/institutionSearch.js';

  import {groupsFor,splitSuggestions} from '../stores/merges.js';
  const effectiveGroups=groupsFor(readable(collection),true);
  import {datasetGroups,authorCatalog,remapSelection} from './entityCatalog.js';
  import {resolveOrganizations,organizationOptions,organizationCatalog} from './organizations.js';
  $: coiNames=new Set(allPapers.flatMap(p=>p.orgs));
  let metadata=null, metadataRequest;
  $: scopedGroups=datasetGroups($effectiveGroups,allPapers,metadata?.affiliations || {},rawOptions);
  $: authors=authorCatalog(allPapers,scopedGroups);
  $: excludedGroups=new Set([...$splitSuggestions,...scopedGroups.flatMap(g=>g.absorbedSuggestions||[])]);
  $: resolved=resolveOrganizations(metadata?.types||[],scopedGroups,excludedGroups,coiNames,metadata?.affiliations,rawOptions.funding);
  import {journalIndex,journalSelection,restrictPapers} from './journals.js';
  let selectedJournals=[];
  $: journals=journalIndex(allPapers);
  $: journalIds=journalSelection(journals,selectedJournals);
  import {expandShared} from './organizationVariants.js';
  import {startNetwork} from './networkClient.js';

  export let people=[], orgs=[], pmids=[];
  let institutions=[], institutionError=false;
  $: ids=network?[]:allPapers.map(p=>p.pmid).sort();
  $: rawOptions=buildInstitutionOptions(allPapers,institutions);
  $: options=organizationOptions(rawOptions,resolved.canonical,resolved.shared);
  $: {
    const names=remapSelection(people,authors.canonical);
    if(names!==people)people=names;
  }
  $: {
    const names=remapSelection(orgs,resolved.canonical);
    if(names!==orgs)orgs=names;
  }

  $: entityCount=people.length+orgs.length+pmids.length;

  $: mapScope=showMap?allPapers:[];
  $: mapPapers=mapScope.filter(p=>{
    if(journalIds && !journalIds.has(p.pmid))return false;
    const tests=[
      ...people.map(name=>authors.papers.get(name)?.has(p.pmid)),
      ...orgs.map(name=>catalog.papers.get(name)?.has(p.pmid)),
      ...pmids.map(id=>id===p.pmid)
    ];
    return !tests.length || (logic==='AND'?tests.every(Boolean):tests.some(Boolean));
  });
  let networkItems={Author:[],Org:[],Paper:[]};
  $: orgGroupSizes = new Map(resolved.groups
    .filter(group => group.label === 'Org' && group.members.length > 1)
    .map(group => [group.name, group.members.length]));
  $: catalog=organizationCatalog(allPapers,metadata?.affiliations || {},options.funding,resolved);
  const viewNames=['Semantic Map','Network'];
  let view=0;
  $: network=view!==0;
  $: showMap=view!==1;
  let source, networkError=false;
  let loadedFiles=0, institutionsReady=false, painted=false, loadingSource=false;
  $: completed=loadedFiles+Number(ready)+Number(institutionsReady);
  const nextPaint=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
  let mapLabelsRequested=false;
  async function loadLabels(rows){
    mapLabelsRequested=true;
    try{
      const res=await fetch(import.meta.env.BASE_URL+'topics-'+slug+'.json');
      if(!res.ok)throw Error();
      labels=anchorTopics(await res.json(),rows);
      schedule();
    }catch{labelError=true;}
  }
  $: if(ready && showMap && !mapLabelsRequested)loadLabels(allPapers);
  async function loadAsset(file){
    const res=await fetch(import.meta.env.BASE_URL+file+suffix+'.json');
    if(!res.ok)throw Error('Unavailable: '+file);
    return file==='v2-layout' ? res.text() : unpack(await res.json());
  }
  function loadMetadata(){
    if(!metadataRequest){
      metadataRequest=Promise.all([loadAsset('v2-affiliations'),loadAsset('v2-types')])
        .then(([affiliations,types])=>metadata={affiliations,types})
        .catch(error=>{metadataRequest=null;throw error});
    }
    return metadataRequest;
  }
  async function switchView(next){
    view=next;
    clear();
    if(next===0){await tick();resize();return;}
    if(!source && !loadingSource){
      loadingSource=true;
      loadedFiles=0;
      networkError=false;
      try {
        const track = async (request, count = 1) => {
          const data = await request;
          loadedFiles += count;
          return data;
        };
        const [base,registry,layout]=await Promise.all([
          track(loadAsset('v2-network')),track(loadMetadata(), 2),track(loadAsset('v2-layout'))
        ]);
        await nextPaint();
        source={...base,...registry,layout};
      }catch{networkError=true;}finally{loadingSource=false;}
    }
  }
  function resetFilters(){
    citeSet=false;citeHover=false;
    if(network){relation=defaultRelation;hiddenRelations=[];}
    policyPreset=false;policy=hasPolicy;logic='AND';type='';selectedJournals=[];resetKey++;people=[];orgs=[];pmids=[];
    start=first;end=last;query='';scope=Object.keys(fields);mode='Highlight';
  }
  const fields = {title:'Title', abstract:'Abstract', keywords:'Keywords / MeSH'};
  let query='', scope=Object.keys(fields), mode='Highlight', matches=null;
  let worker, timer, request=0, searching=false, searchError=false;
  const url=import.meta.env.PROD ? '/api/'+slug+'/' : new URL(import.meta.env.BASE_URL+'data-with-xy-'+slug+'.csv',location.href).href;
  let record=null, detailError=false, mouseX=0, mouseY=0, tooltip, panelWidth=0;
  let citeSet=false, citeHover=false, citing=null, citationStatus='idle';
  function loadCitations(){
    citationStatus='loading';
    initWorker();
    worker.postMessage({url,citationIndex:true});
  }
  $: if(showMap && (citeSet || citeHover) && citationStatus==='idle')loadCitations();
  function citingWithin(index, sources, displayed){
    const ids=new Set();
    for(const source of sources)for(const id of index.get(source) || []){
      if(displayed.has(id))ids.add(id);
    }
    return ids;
  }
  $: collectionIds=new Set(allPapers.map(p=>p.pmid));
  $: displayedIds=mode==='Filter'?visibleIds:collectionIds;
  $: setCitations=citeSet && citing ? citingWithin(citing,visibleIds,displayedIds) : null;
  $: citationSource=selected || hover;
  $: citationIds=setCitations ?? (citeHover && citing && citationSource
    ? citingWithin(citing,[citationSource.pmid],displayedIds) : new Set());
  function initWorker(){
    if(worker)return;
    worker=new Worker(new URL('./searchWorker.js',import.meta.url),{type:'module'});
    worker.onmessage=({data})=>{
      if(data.citationIndex){
        citing=data.citing ?? null;
        citationStatus=data.error?'error':'ready';
      }else if(data.pmid){
        if(selected?.pmid!==data.pmid)return;
        record=data.record;
        detailError=!record;
      }else if(data.id===request){
        searching=false;
        searchError=!!data.error;
        matches=data.error?null:new Set(data.ids);
      }
    };
    worker.onerror=()=>{
      if(citationStatus==='loading')citationStatus='error';
      if(searching)searchError=true;
      if(selected && !record)detailError=true;
      searching=false;
      worker.terminate();worker=null;
    };
  }
  function loadPaper(pmid){
    record=null;
    detailError=false;
    initWorker();
    worker.postMessage({url,pmid});
  }
  $: if(selected)loadPaper(selected.pmid);
  function asCard(row){
    const citedByPmids=[...new Set(row.cited_by_pmids.split(';').map(s=>s.trim()).filter(Boolean))];
    const escape=text=>text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    return {...row,title:escape(row.title),abstract:escape(row.abstract || 'No abstract recorded.'),
      url:'https://pubmed.ncbi.nlm.nih.gov/'+row.pmid+'/',
      date:row.date && Number.isFinite(Date.parse(row.date))?new Date(row.date):null,
      citedByPmids,citationCount:citedByPmids.length};
  }
  async function placeTip(node,x,y,w,h,panel){
    await tick();
    if(!node)return;
    const left=x+node.offsetWidth+16<w-panel ? x+14 : x-node.offsetWidth-14;
    node.style.left=Math.max(4,left)+'px';
    node.style.top=Math.max(4,Math.min(y+14,h-node.offsetHeight-6))+'px';
  }
  $: if(hover)placeTip(tooltip,mouseX,mouseY,width,height,selected?panelWidth:0);
  function search(text, keys){
    const id=++request;
    clearTimeout(timer);
    searchError=false;
    searching=!!text.trim() && keys.length>0;
    if(!searching){matches=null;return;}
    timer=setTimeout(()=>{
      initWorker();
      worker.postMessage({id,url,query:text,fields:keys});
    },180);
  }
  $: search(query,scope);
  let drag;
  let yearTrack;
  function beginDrag(e,wholeRange=false){
    if(e.button!==0 || drag || last<=first)return;
    const {left,width}=yearTrack.getBoundingClientRect();
    const year=first+(e.clientX-left)*(last-first)/width;
    const inside=year>start && year<end && end-start<last-first;
    const part=wholeRange || inside?'range':year<=(start+end)/2?'start':'end';
    e.currentTarget.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,x:e.clientX,unit:width/(last-first),start,end,year,part};
    moveDrag(e);
  }
  function moveDrag(e){
    if(!drag || e.pointerId!==drag.id)return;
    const delta=(e.clientX-drag.x)/drag.unit;
    const year=Math.round(drag.year+delta);
    if(drag.part==='start')start=Math.max(first,Math.min(year,end));
    else if(drag.part==='end')end=Math.min(last,Math.max(year,start));
    else {
      const shift=Math.max(first-drag.start,Math.min(last-drag.end,Math.round(delta)));
      start=drag.start+shift;
      end=drag.end+shift;
    }
  }
  function shiftRange(e){
    const span=end-start;
    const destinations={ArrowLeft:start-1,ArrowDown:start-1,ArrowRight:start+1,ArrowUp:start+1,Home:first,End:last-span};
    if(!Object.hasOwn(destinations,e.key))return;
    e.preventDefault();
    start=Math.max(first,Math.min(last-span,destinations[e.key]));
    end=start+span;
  }
  let annual=[], peak=1,yearStep=10,dotScale=.33;
  $: selectedYears=start===end?String(start):start+'–'+end;
  let first, last, start, end, allPapers=[], visibleIds=new Set();
  let canvas, selected=null, hover=null;
  let labels=[], labelError=false;
  let error='', ready=false, tree, width, height, scale, transform=zoomIdentity, frame;
  const navigation=zoom().scaleExtent([1,20]).on('zoom',e=>{
    transform=e.transform;
    hover=null;
    schedule();
  });
  let cx=-4,cy=-1,mapWidth=198,mapHeight=188;
  const x=p=>width/2+(p.x-cx)*scale;
  const y=p=>height/2-(p.y-cy)*scale;
  function schedule(){
    if(ready && showMap && !frame) frame=requestAnimationFrame(draw);
  }
  function draw(){
    frame=null;
    const ctx=canvas.getContext('2d');
    const {k,x:tx,y:ty}=transform;
    const ratio=canvas.width/width;
    ctx.setTransform(ratio,0,0,ratio,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.translate(tx,ty);
    ctx.scale(k,k);
    const active=hover || selected;
    const radius=Math.min(scale*dotScale,5/k);
    const rings=[];
    for(const p of (mode==="Highlight" ? mapScope : mapResults)){
      const u=x(p),v=y(p);
      if(u*k+tx < -8 || v*k+ty < -8 || u*k+tx>width+8 || v*k+ty>height+8)continue;
      if(citationIds.has(p.pmid))rings.push([u,v]);
      const missing=p.hasAbstract===false;
      ctx.fillStyle=mapFiltered && visibleIds.has(p.pmid)
        ? (missing?'#ffab70':'#ff6600')
        : (missing?'#d2d2cf':'#a49c8e');
      ctx.beginPath();
      ctx.arc(u,v,radius,0,Math.PI*2);
      ctx.fill();
    }
    if(rings.length){
      ctx.save();
      ctx.strokeStyle='#2e7d32';ctx.lineWidth=1.5/k;ctx.setLineDash([4/k,3/k]);
      for(const [u,v] of rings){
        ctx.beginPath();ctx.arc(u,v,Math.max(3/k,radius+1.5/k),0,Math.PI*2);ctx.stroke();
      }
      ctx.restore();
    }
    ctx.save();
    ctx.setTransform(ratio,0,0,ratio,0,0);
    drawSemanticLabels(ctx,labels,transform,width,height,x,y,p=>visibleIds.has(p.pmid));
    ctx.restore();
    if(active){
      ctx.beginPath();
      ctx.arc(x(active),y(active),Math.max(5/k,radius*1.6),0,Math.PI*2);
      ctx.fillStyle='#ff6600';ctx.fill();
      ctx.strokeStyle='#211f1b';ctx.lineWidth=1.5/k;ctx.stroke();
    }

  }
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(!w || !h)return;
    width=w; height=h;
    const dpr=Math.min(window.devicePixelRatio||1,3);
    canvas.width=Math.round(width*dpr); canvas.height=Math.round(height*dpr);
    scale=Math.min(width/mapWidth,height/mapHeight);
    navigation.translateExtent([[0,0],[width,height]]);
    select(canvas).call(navigation.transform,zoomIdentity);
    schedule();
  }
  function hit(e){
    if(!tree)return null;
    const rect=canvas.getBoundingClientRect();
    const [u,v]=transform.invert([e.clientX-rect.left,e.clientY-rect.top]);
    return tree.find((u-width/2)/scale+cx,(height/2-v)/scale+cy,Math.max(dotScale*1.3,5/(scale*transform.k))) || null;
  }
  function inspect(e){
    if(e.buttons)return;
    mouseX=e.offsetX;
    mouseY=e.offsetY;
    hover=hit(e);
  }
  function pin(e){
    const p=hit(e);
    selected=p===selected?null:p;
    hover=null;
  }
  function clear(){hover=selected=null;}
  let filterTimer,client,projection,updating=false,workerError=false,retry=0;
  function datedRows(rows,from,to,min,max){
    return from===min && to===max ? rows : rows.filter(p=>p.year && +p.year>=from && +p.year<=to);
  }
  $: mapFiltered=showMap && !!(matches || journalIds || entityCount || start!==first || end!==last);
  $: mapDated=datedRows(mapPapers,start,end,first,last);
  $: mapResults=matches ? mapDated.filter(p=>matches.has(p.pmid)) : mapDated;
  function launch(rows,data,groups,options,index){
    client?.close();
    workerError=false;
    try{
      return startNetwork(rows,data,groups,options,index,message=>{
        console.error('Network worker:',message);
        workerError=true;updating=false;
      },slug);
    }catch(e){console.error(e);workerError=true;return null;}
  }
  $: if(ready && institutionsReady && source){
    retry;
    const expanded=expandShared(source,resolved.groups,resolved.shared);
    client=launch(allPapers,expanded.source,expanded.groups,options,orgIndex);
  }
  let filterVersion=0,lastFilter;
  function queueFilter(engine,query,delay){
    // Bound controls can invalidate equivalent arrays as the diagram updates.
    // Paper sets are immutable and can be large, so compare them by identity.
    const {match,enabled,...fields}=query;
    delete fields.groups;
    const key=JSON.stringify([fields,[...enabled]]);
    if(lastFilter?.engine===engine && lastFilter.key===key && lastFilter.match===match &&
      lastFilter.options===options)return;
    lastFilter={engine,key,match,options};
    const version=++filterVersion;
    clearTimeout(filterTimer);
    updating=true;
    filterTimer=setTimeout(()=>engine.filter(query,next=>{
      if(version!==filterVersion)return;
      projection=next;
      networkItems=next.choices;
      updating=false;
    }),delay);
  }
  $: articleMatches=restrictPapers(journalIds,mode==='Filter'?matches:null);
  $: filterMatches=policyPreset
    ? new Set((sample?.papers||[]).map(p=>p.pmid).filter(id=>!articleMatches || articleMatches.has(id)))
    : articleMatches;
  $: if(client && network){
    queueFilter(client,{range:start===first && end===last?null:[start,end],groups:[],
      match:filterMatches,enabled,type,question:networkMode,people,orgs,pmids,logic},drag?120:0);
  }
  $: if(ready){
    visibleIds=new Set(mapResults.map(p=>p.pmid));
    if(showMap)tree=quadtree(mapResults,p=>p.x,p=>p.y);
    hover=null;
    schedule();
  }
  $: if(selected && showMap && !visibleIds.has(selected.pmid))selected=null;
  $: active=hover || selected;
  $: if(ready && showMap){active;mode;mapFiltered;visibleIds;citationIds;schedule();}
  onMount(()=>{

    const controller=new AbortController();
    loadMetadata().catch(()=>institutionError=true);
    const observer=new ResizeObserver(resize);
    fetch(import.meta.env.BASE_URL+'institutions-'+slug+'.json',{signal:controller.signal})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>institutions=data).catch(e=>{if(e.name!=='AbortError')institutionError=true}).finally(()=>institutionsReady=true);
    select(canvas).call(navigation);
    observer.observe(canvas);
    fetch(import.meta.env.BASE_URL+'v2-'+slug+'.json',{signal:controller.signal})
      .then(r=>{if(!r.ok)throw Error();return r.json()})
      .then(data=>{
        allPapers=data;
        let left=Infinity,right=-Infinity,top=-Infinity,bottom=Infinity;
        for(const p of data){
          left=Math.min(left,p.x);right=Math.max(right,p.x);
          bottom=Math.min(bottom,p.y);top=Math.max(top,p.y);
        }
        cx=(left+right)/2;cy=(top+bottom)/2;
        mapWidth=right-left+12;mapHeight=top-bottom+12;
        const years=data.filter(p=>p.year).map(p=>Number(p.year));
        first=start=years.reduce((a,b)=>Math.min(a,b),Infinity);
        last=end=years.reduce((a,b)=>Math.max(a,b),-Infinity);
        yearStep=[10,20,25,50,100].find(step=>(last-first)/step<=5)||100;
        dotScale=slug==='creatine' && data.length>40000 ? .16 : .33;
        annual=Array(last-first+1).fill(0);
        for(const year of years)annual[year-first]++;
        peak=Math.max(...annual);
        ready=true;
        resize();
      }).catch(e=>{if(e.name!=='AbortError')error='Could not load the '+collection+' map.'});
    return ()=>{clearTimeout(filterTimer);client?.close();clearTimeout(timer);worker?.terminate();controller.abort();observer.disconnect();cancelAnimationFrame(frame);select(canvas).on('.zoom',null)};
  });
</script>

{#snippet articleSearch()}
      <section class="filter-group">
      <div class="search" role="search" aria-label="Article search">
        <div class="search-head">
          <div class="switch" role="group" aria-label="Search mode">
            {#each ['Highlight','Filter'] as option (option)}
              <button aria-pressed={mode===option} on:click={()=>mode=option}>{option}</button>
            {/each}
          </div>
          <button class="clear-filters" on:click={resetFilters}
            disabled={!network && !citeSet && !citeHover && !type && !journalIds && !entityCount && start===first && end===last && !query && scope.length===Object.keys(fields).length && mode==='Highlight'}>Clear all</button>
        </div>
        <div class="entry">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="8" cy="8" r="6"/><path d="M12.5 12.5L18 18"/></svg>
          <input type="search" aria-label="Search articles by keyword" placeholder="Search articles by keyword…" bind:value={query}/>
          <InfoTip label="Article search help">Use AND, OR and parentheses. Quote exact phrases.</InfoTip>
        </div>
        <div class="fields" role="group" aria-label="Article fields">
          <span class="field-caption">Search in</span>
          {#each Object.entries(fields) as [key,name] (key)}
            <label><input type="checkbox" value={key} bind:group={scope}/>{name}</label>
          {/each}
        </div>
        <div class="hint" role="status">
          {#if !scope.length}Choose a field to search.
          {:else if searchError}Search unavailable. Edit your query to retry.
          {:else if searching}Searching…
          {:else if mapFiltered && !mapResults.length}No matches with these filters.
          {:else if mapFiltered && mode==='Filter'}Showing matching papers only.
          {:else if network && matches && projection && ![...matches].some(id=>projection.paperIds.has(id))}No matches in these years.
          {:else if !mapFiltered && matches}{mode==='Filter'?'Showing matching papers only.':'Orange dots match your search.'}
          {/if}
        </div>
      </div>
      </section>
{/snippet}

{#snippet entitySearch()}
  <section class="filter-group">
    {#if network}<h2>Search network {#if entityCount}<output>{entityCount}</output>{/if}</h2>{/if}
    {#if network || entityCount>1}
    <div class="logic"><span>Match selections <InfoTip label="Match selections help">Match names, PMIDs, funding, affiliations and disclosed conflicts on the same paper.</InfoTip></span>
      <select bind:value={logic} aria-label="Match selections">
        <option value="AND">All (AND)</option><option value="OR">Any (OR)</option>
      </select>
    </div>
    {/if}
    <div class="pickers">
      <MultiSelect namesOnly label="Author" placeholder="Add author…" items={authors.items} aliases={authors.aliases} bind:selected={people} color="#254c6f"/>
      {#if (metadata && institutionsReady) || institutionError}
        <MultiSelect namesOnly label="Organization" placeholder="Add organization…" items={catalog.items} groupSizes={orgGroupSizes} aliases={catalog.aliases} bind:selected={orgs} color="#bb4923"/>
      {:else}
        <small role="status">Loading organizations…<progress aria-label="Loading organizations"></progress></small>
      {/if}
      {#if !network || networkItems.Paper.length || pmids.length}
        <MultiSelect label="PMID" placeholder="Add PMID…" items={network?networkItems.Paper:ids} bind:selected={pmids}/>
      {/if}
    </div>
    {#if institutionError}<small>Funding and affiliation data unavailable.</small>{/if}
  </section>
{/snippet}

<svelte:window on:keydown={e=>{if(e.key==='Escape' && !canvas?.closest('[inert]'))clear()}}/>
<main>
  <section aria-label="Filters">
    <h1><select aria-label="Research dataset" value={slug} on:change={e=>{const next=e.currentTarget.value;e.currentTarget.value=slug;changeDataset(next)}}>
      {#each inventory as item (item.name)}
        <option value={item.slug} disabled={!item.papers}>{item.slug==='e-cigs'?'E-cigarette':item.name}{item.papers?' research':' (no papers)'}</option>
      {/each}
    </select></h1>
    <div class="view-tabs" role="tablist" aria-label="Research views">
      {#each viewNames as name,i (name)}
        <button role="tab" id={'view-'+i} aria-controls="research-panel" aria-selected={view===i}
          tabindex={view===i?0:-1}
          on:click={()=>{if(view!==i)switchView(i)}}
          on:keydown={e=>{
            if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
            e.preventDefault();
            const next=e.key==='Home'?0:e.key==='End'?viewNames.length-1:(i+(e.key==='ArrowLeft'?-1:1)+viewNames.length)%viewNames.length;
            e.currentTarget.parentElement.children[next].focus();
            if(next!==i)switchView(next);
          }}>{name}</button>
      {/each}
    </div>
    {#if ready}
      {#if network}
        <RelationshipKey bind:relation bind:hiddenRelations bind:expansion {hasPolicy} coverage={sample?.papers.length} bind:policy bind:policyPreset/>
        {@render entitySearch()}
        <label class="logic org-type">Organization type
          <select bind:value={type}>
            <option value="">All types</option>
            {#each typeOptions as option (option)}<option value={option}>{typeName(option)}</option>{/each}
          </select>
        </label>
        {#if policy && !sample && !policyError}<small>Loading policy citations…</small>{/if}
        {#if policy && policyError}<button on:click={loadPolicy}>Retry Overton citations</button>{/if}
      {/if}
      {#if !network}
        {@render articleSearch()}
      {/if}
      <section class="filter-group pickers">
        <MultiSelect label="Journal" placeholder="Search journals…" items={journals.items} meta={journals.counts} bind:selected={selectedJournals}/>
      </section>
      <section class="filter-group">
        <h2>Publication year {#if start!==first || end!==last}<output aria-label="Selected publication years">{selectedYears}</output>{/if}</h2>
      <div class="dates">

        <div class="histogram" role="list" aria-label="Papers published each year, excluding undated papers">
          {#each annual as count,i (i)}
            {@const year = first+i}
            {@const description = year+' · '+count.toLocaleString('en-US')+(count===1?' paper':' papers')}
            <div role="listitem" class="bin" class:muted={year<start || year>end}
              aria-label={description} title={description}
              style:left={100*i/(annual.length-1)+'%'} style:width={100/(annual.length-1)+'%'}>
              <div style:height={100*count/peak+'%'} style:min-height={count?'1px':'0'}></div>
            </div>
          {/each}
        </div>
        <div class="year-axis">
          {#each annual as _,i (i)}
            {@const year=first+i}
            {#if year===first || year===last || (year%yearStep===0 && year-first>=yearStep*.7 && last-year>=yearStep*.5)}
              <span style:left={100*i/(last-first)+'%'}>{year}</span>
            {/if}
          {/each}
        </div>
        <div class="slider" class:shiftable={end-start<last-first}>
          <div class="track" bind:this={yearTrack} class:dragging={drag} role="presentation"
            on:pointerdown={beginDrag} on:pointermove={moveDrag}
            on:lostpointercapture={()=>drag=null}><div style:left={(start-first)/(last-first)*100+'%'} style:right={(last-end)/(last-first)*100+'%'}></div></div>
          <input type="range" aria-label="First publication year" min={first} max={last} value={start}
            style:z-index={start===last ? 2 : 0} on:input={e=>start=Math.min(end,e.target.valueAsNumber)}/>
          <input type="range" aria-label="Last publication year" min={first} max={last} value={end}
            on:input={e=>end=Math.max(start,e.target.valueAsNumber)}/>
          {#if end-start<last-first}
            <div class="range-grip" role="slider" tabindex="0" aria-label="Move selected publication years"
              aria-valuemin={first} aria-valuemax={last-(end-start)} aria-valuenow={start} aria-valuetext={selectedYears}
              title="Drag to move the selected years" class:dragging={drag?.part==='range'}
              style:left={'clamp(22px, calc(8px + (100% - 16px) * '+((start+end)/2-first)/(last-first)+'), calc(100% - 22px))'}
              on:pointerdown={e=>beginDrag(e,true)} on:pointermove={moveDrag} on:lostpointercapture={()=>drag=null}
              on:keydown={shiftRange}><span aria-hidden="true">↔</span></div>
          {/if}
        </div>
      </div>
      </section>
      {#if network}{@render articleSearch()}{/if}
      {#if showMap}
        {@render entitySearch()}
        <section class="filter-group">
          <h2>Citation highlight <InfoTip label="Citation highlight help">Green dashed rings mark papers that cite the active set or the pinned or hovered paper. Active set takes priority when both are on.</InfoTip></h2>
          <div class="fields">
            <label><input type="checkbox" bind:checked={citeSet}/>Active Set{#if citeSet && citationIds.size} ({citationIds.size}){/if}</label>
            <label><input type="checkbox" bind:checked={citeHover}/>On hover{#if !citeSet && citeHover && citationIds.size} ({citationIds.size}){/if}</label>
          </div>
          {#if citeSet || citeHover}
            <small role="status">{#if citationStatus==='error'}Citations unavailable. <button on:click={loadCitations}>Retry</button>{:else if citationStatus==='loading'}Loading citations…{/if}</small>
          {/if}
        </section>
      {/if}

      {#if network ? projection && !projection.paperIds.size && !updating : !mapResults.length && !mapFiltered}<p>No papers match these filters.</p>{/if}
    {/if}
    {#if labelError}
      <p>Map labels could not load.</p>
    {/if}
    {#if metadata && ready && institutionsReady}<CombinedNodes {authors} organizations={catalog} papers={allPapers} affiliations={metadata.affiliations} options={rawOptions} shared={resolved.shared} effective={resolved.groups} bind:people bind:orgs/>{/if}
  </section>
  <div class="research-panel" id="research-panel" role="tabpanel" aria-labelledby={'view-'+view}>
    {#if network}
      <div class="network">
        {#if workerError}<button on:click={()=>retry++}>Retry network calculations</button>
        {:else if networkError}<button on:click={()=>switchView(view)}>Retry network</button>
        {:else if projection}
          {#key resetKey}
            <Explore {policyPreset} sample={policy?sample:null} bind:expansion {levels} {updateLevels} {logic} {shades} {slug} on:painted={()=>painted=true} bind:people bind:orgs bind:pmids graph={projection} {updating} {allPapers} orgAliases={resolved.aliases} teams={source.teams} affiliationRows={source.affiliations} visibleIds={projection.paperIds} authorMap={authors.canonical} sharedOrgs={resolved.shared} orgMap={resolved.canonical} {enabled} {relation}
              matches={mode==='Highlight'?matches:null}
              onPaper={id=>selected=allPapers.find(p=>p.pmid===id)}/>
          {/key}
        {/if}
      </div>
    {/if}
    <canvas class:hidden={!showMap} bind:this={canvas} on:mousemove={inspect} on:mouseleave={()=>hover=null} on:click={pin}
      aria-label="{datasetTitle} papers positioned by semantic similarity"></canvas>
    {#if hover && hover!==selected}
      <div class="tip" role="tooltip" bind:this={tooltip}>
        <strong>{hover.title}</strong>
        {#if hover.hasAbstract===false}<span>No abstract recorded</span>{/if}
        {#if hover.terms?.length}<span>{hover.terms.join(' · ')}</span>{/if}
      </div>
    {/if}
    {#if selected}
      <aside aria-label="Paper details" bind:offsetWidth={panelWidth} in:fly={{x:40,duration:160}}>
        <header>
          <button class="paper-back" on:click={clear}>← Back</button>
          <small>{selected.journal}</small>
        </header>
        {#key selected.pmid}
          <div class="content">
            {#if record && record.pmid===selected.pmid}
              <DetailCard identity={{slug,aliases:resolved.aliases,authors:authors.canonical,orgs:resolved.canonical,shared:resolved.shared}} hoveredData={asCard(record)} data={allPapers}
                searchQuery={query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/>
              <details><summary>Original disclosure statement</summary>{record.coi || 'No statement recorded.'}</details>
              <details><summary>Raw extracted record</summary><pre>{JSON.stringify(record,null,2)}</pre></details>
            {:else}
              <h2>{selected.title}</h2>
              <a href={'https://pubmed.ncbi.nlm.nih.gov/'+selected.pmid+'/'} target="_blank" rel="noreferrer">PMID {selected.pmid} ↗</a>
              {#if detailError}<p>Details unavailable.</p><button on:click={()=>loadPaper(selected.pmid)}>Retry</button>
              {:else}<p>Loading paper details…</p>{/if}
            {/if}
          </div>
        {/key}
      </aside>
    {/if}
    {#if network && !painted && !networkError && !workerError && !error}
      <div class="loading" role="status">
        <span>{completed<6?'Loading network data…':'Drawing network…'}</span>
        <progress aria-label="Network loading progress" max="7" value={completed}></progress>
      </div>
    {:else if !ready && !networkError}
      <div class="loading" role="status">
        {#if error}{error}
        {:else}
          <span>Loading papers…</span>
          <progress aria-label="Loading papers"></progress>
        {/if}
      </div>
    {/if}
  </div>
</main>

<style>
  .org-type select{box-sizing:border-box;width:55%}
  .view-tabs{display:flex;gap:20px;margin-bottom:20px;border-bottom:1px solid #d6d2ca}
  .view-tabs button{background:none;border:0;border-bottom:2px solid transparent;margin-bottom:-1px;padding:4px 0 9px;color:#676257;font:600 14px/1.3 Arial,sans-serif}
  .view-tabs button:hover{color:#242322}
  .view-tabs button[aria-selected=true]{color:#242322;border-bottom-color:#242322}
  main{background:#faf9f5}
  main{display:grid;column-gap:clamp(32px,4vw,80px);grid-template-columns:clamp(310px,29vw,460px) 1fr;color:#242322;font:15px/1.45 Arial,sans-serif}
  main>section{box-sizing:border-box;padding:clamp(20px,4vh,44px) clamp(18px,2vw,32px);background:#f2f0e9;max-height:100dvh;overflow:auto;overflow-wrap:anywhere}
  h1 select{font:inherit;letter-spacing:inherit;color:inherit;background:transparent;border:0;padding:0;max-width:100%;cursor:pointer}
  h1,h2{font-weight:700;letter-spacing:-.045em;line-height:1.03}
  h1{font-size:22px;margin:0 0 18px}
  .clear-filters{background:none;border:0;padding:3px 0;font-size:12px;text-decoration:underline;text-underline-offset:2px}
  .clear-filters:disabled{color:#77736b;text-decoration:none;cursor:default}
  section{--cjr-white:#fffefa;--cjr-text-muted:#686157;--cjr-blue:#47443d;--cjr-blue-focus:#ece6da;--cjr-border:#c9c4ba;--font-body:Arial,sans-serif}
  .filter-group{margin:10px 0;color:inherit}
  .filter-group>h2{color:inherit;font-size:14px;font-weight:600;padding:6px 0;margin:0}
  .filter-group output{float:right}
  .logic{display:flex;justify-content:space-between;align-items:center;font-size:13px;margin:5px 0}
  .org-type{font-weight:600;margin:12px 0}
  .org-type select{max-width:55%}
  .logic select{font:inherit;padding:5px 8px;border:1px solid #ccc5ba;border-radius:5px;background:#fffefa}
  .logic+small{display:block;color:#655f55;margin-bottom:8px;line-height:1.4}
  .pickers{display:grid;gap:8px;padding:4px 0}
  .pickers :global(.ms){min-width:0;gap:4px}
  .pickers :global(.box){box-sizing:border-box;min-height:35px;border-radius:5px;padding:5px 9px}
  .pickers :global(input){background:transparent}
  .pickers :global(.menu){position:static;padding:0;margin:0;max-height:165px;box-shadow:none;background:#fffefa}
  .pickers :global(.chip){max-width:94%;overflow-wrap:anywhere}
  .network :global(.finder input){font:14px Arial,sans-serif;background:#fffefa;border-color:#c9c4ba;border-radius:5px}
  .search{margin:8px 0}
  .research-panel .loading[role=status]{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:#faf9f5;color:#554f47;font-size:14px;z-index:8}
  small[role=status] progress{display:block;width:100%;height:4px;margin-top:6px;accent-color:#254c6f}
  .loading progress:indeterminate{width:min(260px,72%);height:5px;accent-color:#254c6f}
  .loading progress[value]{appearance:none;border:0;width:min(260px,72%);height:5px;border-radius:6px;overflow:hidden;background:#e4dfd5;accent-color:#254c6f}
  .loading progress::-webkit-progress-bar{background:#e4dfd5}
  .loading progress::-webkit-progress-value{background:#254c6f;transition:width .18s ease}
  .loading progress::-moz-progress-bar{background:#254c6f}
  .hidden{visibility:hidden}
  .network{position:absolute;inset:0;--cjr-white:#faf9f5;--cjr-text:#242322;--cjr-bg:#f2f0e9;--cjr-border:#cdc9be;--cjr-text-muted:#655f56}
  .search-head,.entry,.fields label,.switch{display:flex;align-items:center}
  .search-head{justify-content:space-between;gap:8px;margin-bottom:5px}
  output{font:13px/1.4 Arial,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.01em;color:#615b51}
  .switch{gap:12px}
  .switch button{border:0;border-bottom:2px solid transparent;padding:4px 1px;background:transparent;color:#635e56;font:12px/1.35 Arial,sans-serif;cursor:pointer}
  .switch button:hover{color:#25231f}
  .switch button[aria-pressed=true]{border-bottom-color:#70695d;color:#28251f;font-weight:600}
  .entry{margin:0 0 4px;gap:6px;border:1px solid #c9c4ba;border-radius:5px;padding:3px 8px;color:#716b60;min-height:32px;background:#fffefa}
  .entry:focus-within{outline:2px solid #967052;outline-offset:2px}
  .entry input{flex:1;min-width:0;padding:0;font:15px/1.4 Arial,sans-serif;color:#242322;border:0;outline:none;background:none}
  .entry input::placeholder{color:#736f66}
  .fields{display:flex;flex-wrap:wrap;gap:2px 10px;margin-top:2px}
  .field-caption{align-self:center;font-size:12px;color:#625e56}
  .fields label{font-size:12px;gap:4px;cursor:pointer;min-height:22px}
  .fields input{appearance:none;display:grid;place-items:center;border:1px solid #a19b90;border-radius:3px;margin:0;width:15px;height:15px;flex:none;cursor:pointer}
  .fields input:checked{background:#faf9f5;border-color:#827b70}
  .fields input:checked::before{content:'';width:7px;height:4px;border:solid #514d45;border-width:0 0 1.6px 1.6px;transform:translateY(-1px) rotate(-45deg)}
  .fields label:hover input{border-color:#9e411e}
  .hint{font-size:12px;line-height:1.55;color:#6a645b;margin-top:4px}
  .hint:empty{display:none}
  @media(forced-colors:active){.fields input{appearance:auto}}
  .histogram{height:52px;margin:6px 8px 0;position:relative}
  .bin{position:absolute;bottom:0;height:100%;transform:translateX(-50%);display:flex;align-items:flex-end}
  .bin div{width:max(1px,calc(100% - 1px));margin:auto auto 0;background:#918879}
  .bin.muted div{background:#d7d3cb}
  .bin:hover div{background:#ae4724}
  .year-axis{position:relative;margin:5px 8px 0;height:15px;font:10px/15px Arial,sans-serif;color:#615e58}
  .year-axis span{position:absolute;width:max-content;white-space:nowrap;transform:translateX(-50%)}
  .year-axis span:first-child{transform:translateX(-8px)}
  .year-axis span:last-child{transform:translateX(calc(-100% + 8px))}
  .slider{position:relative;height:36px}
  .slider.shiftable{height:60px}
  .range-grip{position:absolute;top:32px;transform:translateX(-50%);width:44px;height:28px;display:grid;place-items:center;touch-action:none;user-select:none;cursor:grab;color:#504a40}
  .range-grip span{background:#ebe8df;border-radius:5px;width:32px;text-align:center;font:16px/20px system-ui}
  .range-grip.dragging{cursor:grabbing}
  .range-grip:focus-visible{outline:2px solid #967052}
  .track{position:absolute;inset:4px 8px auto;height:28px;touch-action:none;cursor:pointer}
  .track::before{content:'';position:absolute;inset:13px 0;background:#d7d3cb}
  .track div::before{content:'';position:absolute;inset:13px 0;background:#34332f}
  .track.dragging,.track.dragging div{cursor:grabbing}
  .track div{position:absolute;top:0;bottom:0;cursor:grab}
  .slider input{appearance:none;position:absolute;inset:0;width:100%;height:36px;margin:0;background:none;pointer-events:none}
  .slider input::-webkit-slider-thumb{appearance:none;width:16px;height:16px;border-radius:50%;box-sizing:border-box;border:2px solid #34332f;background:#faf9f5;pointer-events:auto;cursor:grab}
  .slider input::-moz-range-thumb{width:16px;height:16px;border-radius:50%;box-sizing:border-box;border:2px solid #34332f;background:#faf9f5;pointer-events:auto;cursor:grab}
  h2{font-size:clamp(22px,1.75vw,32px);margin:9px 0}
  small{display:block;font-weight:bold;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
  button{font:inherit;color:inherit;background:#faf9f5;border:1px solid #cfcac0;padding:7px 10px;cursor:pointer}
  p,details{color:#55514c}p{margin-top:26px}
  summary,a{cursor:pointer;color:#903a1d}
  details{margin-top:12px}summary{margin-bottom:8px}
  .tip{position:absolute;pointer-events:none;background:#faf9f5;padding:9px 11px;width:min(245px,80%);box-sizing:border-box;overflow-wrap:anywhere}
  header small{color:#635d54;font-size:11px;letter-spacing:.065em;line-height:1.45}
  .tip strong{display:block;font-size:14px;line-height:1.2;letter-spacing:-.015em}
  .tip span{display:block;margin-top:5px;color:#635d54;font-size:12px;line-height:1.3}
  aside{position:absolute;z-index:10;inset:0 0 0 auto;width:min(450px,48%);background:#faf9f5;border-left:1px solid #cec8bc;display:flex;flex-direction:column;overflow-wrap:anywhere;--pad:clamp(18px,2vw,32px);--font-body:Arial,sans-serif;--font-heading:Arial,sans-serif;--cjr-text:#242322;--cjr-text-muted:#66615a;--cjr-border:#ddd8ce;--cjr-accent:#923919;--cjr-blue:#514c45;--cjr-accent-hover:#702d14}
  header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:14px var(--pad);border-bottom:1px solid var(--cjr-border)}
  .paper-back{background:transparent;border:0;color:#923c19;text-decoration:underline;text-underline-offset:2px;white-space:nowrap;padding:5px 0;cursor:pointer}

  .content{padding:20px var(--pad) 48px;overflow:auto;overscroll-behavior:contain;font-size:14px;line-height:1.6}
  .content :global(.detail-card){height:auto;overflow:visible;gap:16px}
  .content :global(.detail-card h1),.content h2{font:700 clamp(22px,1.9vw,28px)/1.12 Arial,sans-serif;color:#22211f;letter-spacing:-.035em;margin:0 0 5px}
  .content :global(.pmid-date-line){justify-content:space-between;font-size:13px}
  .content :global(.pmid-link){color:var(--cjr-accent);text-underline-offset:3px}
  .content :global(.pmid-date-line .pmid-link)::after{content:' ↗'}
  .content :global(p),.content :global(ul){margin:0}
  .content :global(.section-label){margin:0 0 9px;color:#625c53;font:bold 11px/1.4 Arial;letter-spacing:.09em}
  .content :global(.author-tree){font-size:14px}
  .content :global(.author-node){margin-bottom:6px}
  .content :global(.mesh-tag){background:#eeeae2;border:0;color:#47423b;font-size:12px;padding:3px 7px}
  .content :global(.article-text-content){font-size:15px;line-height:1.65}
  .content :global(.reason){border-color:#c65a31;padding-left:12px}
  .content :global(.terms span){background:#f6e4d9;color:#823314;border-radius:2px}
  .content :global(details){margin:0;font-size:14px}
  .content :global(details:not(.reason)){border-top:1px solid var(--cjr-border);padding-top:13px}
  .content>details{margin-top:18px}
  .content :global(summary){cursor:pointer;color:#34312d;font-weight:600;margin:0}
  .content :global(summary::marker){color:#957968;font-size:11px}
  .content :global(details[open]>summary){margin-bottom:9px}
  pre{white-space:pre-wrap;font:12px/1.6 monospace;background:#eeeae2;padding:12px}
  .research-panel{position:relative;overflow:hidden;margin:0;height:100dvh;min-width:0}
  canvas{width:100%;height:100%;display:block;cursor:crosshair;touch-action:none}
  .research-panel [role=status]{position:absolute;left:40%;top:45%}
  @media(max-width:760px){
    main{display:flex;flex-direction:column}
    main>section{padding:18px 5vw;max-height:none}
    h1{font-size:20px;margin-top:0;margin-bottom:18px}
    .research-panel{height:100vw;order:1}.research-panel:has(.network){height:85dvh}
    aside{width:100%;box-sizing:border-box;border-left:0;border-top:1px solid #d7d3cb}
    section>p{order:2}
  }
</style>
