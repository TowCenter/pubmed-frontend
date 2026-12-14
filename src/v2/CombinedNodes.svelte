<script>
  import {combinedEntries,matchesEntry} from './entityCatalog.js';
  export let authors, organizations;
  let opened=false;
  function openDialog(){
    resetMerge();
    query=filter='';
    sharedOnly=possible=false;
    opened=true;
    dialog.showModal();
  }
  import {mergeDraft} from './groupMerge.js';
  import InfoTip from "./InfoTip.svelte";
  import {mergeGroups,splitSuggestions} from '../stores/merges.js';
  import {selectedCollection} from '../stores/collectionFilter.js';
  export let shared=new Map(),effective,papers,affiliations,options,people,orgs;
  let merging=false, chosen=[];
  function resetMerge(){
    merging=false;
    chosen=[];
    editing=null;
  }
  function toggleGroup(group){
    chosen=chosen.some(g=>g.id===group.id)
      ? chosen.filter(g=>g.id!==group.id) : [...chosen,group];
  }
  $: sourceIds=new Set(editing?.sources?.map(g=>g.id) || []);
  let limit=80, sharedOnly=false;
  $: if(query || filter || possible || results)limit=80;
  let dialog, editing=null, query='', filter='', possible=false, draft=[], name='', term='';
  function originals(papers,affiliations,funding){
    const ids=new Set();
    for(const {authors,orgs} of papers){
      for(const author of authors) ids.add('a:'+author);
      for(const org of orgs)ids.add('o:'+org);
    }
    for(const rows of Object.values(affiliations))for(const [,org] of rows)ids.add('o:'+org);
    for(const org of funding.papers.keys())ids.add('o:'+org);
    for(const names of funding.aliases.values())for(const org of names)ids.add('o:'+org);
    return ids;
  }
  $: raw=opened ? originals(papers,affiliations,options.funding) : null;
  $: groups=opened ? combinedEntries(effective,authors,organizations,raw) : [];
  $: search=query.trim().toLowerCase();
  $: results=!sharedOnly && !filter && !possible && !search ? groups : groups.filter(g=>
    (!sharedOnly || (g.label==="Org" && g.memberNames.some(n=>shared.has(n)))) &&
    (!filter || filter===g.label) && (!possible || g.provisional) &&
    (!search || matchesEntry(g,search,authors,organizations)));
  $: occupied=editing && editing.label==="Org" ? new Set() : editing && new Set(effective.filter(g=>!sourceIds.has(g.id)&&g.id!==editing?.id).flatMap(g=>g.members));
  $: prefix=editing?.label==='Author'?'a:':'o:';
  $: hits=editing && term.trim() ? [...raw].filter(id=>id.startsWith(prefix)&&!draft.includes(id)&&
    id.slice(2).toLowerCase().includes(term.trim().toLowerCase())).sort((a,b)=>Number(occupied.has(a))-Number(occupied.has(b))||a.length-b.length).slice(0,12):[];
  $: minimum=editing?.id && editing.label==='Org' ? 1 : 2;
  $: conflict=editing && ((raw.has(prefix+name.trim())&&!draft.includes(prefix+name.trim()))||
    effective.some(g=>!sourceIds.has(g.id)&&g.id!==editing.id&&g.label===editing.label&&g.name===name.trim()));
  function edit(group){
    editing=group.ungrouped ? {...group,id:undefined} : group;
    draft=[...group.members];
    if(group.label==='Org') {
      draft.sort((a,b)=>Number(shared.has(b.slice(2)))-Number(shared.has(a.slice(2))));
    }
    name=group.name;
    term='';
  }
  function drop(id){
    draft=draft.filter(m=>m!==id);
    if(name===id.slice(2))name=draft[0]?.slice(2)||'';
  }
  function save(split=false){
    const g=editing, auto=g.id?.startsWith('merge:er-');
    const blocked=auto?[g.id,...(g.priorIds||[])]:g.absorbedSuggestions||[];
    const members=draft.map(id=>id.slice(2));
    if(!split && (conflict||!name.trim()||draft.length<minimum||draft.some(id=>occupied.has(id))))return;
    if(blocked.length && (split || (!g.sources && !g.replacedGroups)))$splitSuggestions=new Set([...$splitSuggestions,...blocked]);
    const next=$mergeGroups.filter(x=>x.id!==g.id && !(sourceIds.has(x.id) && x.collection===$selectedCollection));
    const droppedMembers=[...new Set([...(g.droppedMembers||[]),...g.members])].filter(id=>!draft.includes(id));
    if(!split)next.push({droppedMembers,id:!g.id||auto?'merge:'+crypto.randomUUID():g.id,label:g.label,name:name.trim(),
      collection:g.id&&!auto?g.collection:$selectedCollection,members:[...draft],memberNames:members,absorbedSuggestions:blocked,replacedGroups:g.replacedGroups});
    $mergeGroups=next;
    const remap=values=>[...new Set(values.flatMap(v=>split ?
      (v===g.name?g.members.map(id=>id.slice(2)):[v]) :
      (v===g.name||g.sources?.some(s=>s.name===v)||members.includes(v)?[name.trim()]:[v])))];
    if(g.label==='Author')people=remap(people);else orgs=remap(orgs);
    resetMerge();possible=false;sharedOnly=false;filter=g.label;query=split?'':name.trim();
  }
</script>
<button class="launch" on:click={openDialog}>Combined nodes · {effective.length.toLocaleString()}</button>
<dialog on:close={()=>{resetMerge();opened=false}} bind:this={dialog} aria-label="Combined nodes">
  <header><strong>Combined nodes <InfoTip label="Combined nodes help">Edits are saved in this browser. Original names stay in the data.</InfoTip></strong><button on:click={()=>dialog.close()}>Close</button></header>
  {#if editing}
    <button on:click={()=>editing=null}>← Groups</button>
    <p>{editing.label==='Author'?'Author':'Organization'} · {draft.length} names</p>
    {#if editing.sources}
      <p>Merging {editing.sources.map(g=>g.name).join(' · ')}</p>
    {/if}
    {#if editing.reason}<p>{editing.reason}</p>{/if}
    <label>Display name<input bind:value={name}/></label>
    {#if conflict}<p>That name already belongs to a different node.</p>{/if}
    {#each draft as id (id)}
      <div class="row"><span>{id.slice(2)}
        {#if editing.label==='Org' && shared.has(id.slice(2))}
          <small>Shared across {shared.get(id.slice(2)).join(' · ')}</small>
        {/if}
      </span><button on:click={()=>drop(id)}>Drop</button></div>
    {/each}
    <label>Add an original name<input type="search" bind:value={term} placeholder="Search variants…"/></label>
    {#each hits as id (id)}
      <div class="row"><span>{id.slice(2)}</span><button disabled={occupied.has(id)} on:click={()=>{draft=[...draft,id];if(!name)name=id.slice(2);term=''}}>{occupied.has(id)?'Already grouped':'Add'}</button></div>
    {:else}
      {#if term.trim()}<p>No matching names.</p>{/if}
    {/each}
    <footer>
      <button class="save" disabled={draft.length<minimum||!name.trim()||conflict} on:click={()=>save()}>{editing.sources?'Merge '+editing.sources.length+' groups':'Save group'}</button>
      {#if editing.id}<button on:click={()=>save(true)}>Split into original names</button>{/if}
    </footer>
  {:else}

    <div class="actions">
      {#if merging}
        <button on:click={resetMerge}>Cancel</button>
        <button class="save" disabled={chosen.length<2} on:click={()=>edit(mergeDraft(chosen))}>Review merge ({chosen.length})</button>
      {:else}
      <button on:click={()=>edit({label:'Author',members:[],name:''})}>Combine authors</button>
      <button on:click={()=>edit({label:'Org',members:[],name:''})}>Combine organizations</button>
      <button on:click={()=>merging=true}>Merge groups</button>
      {/if}
    </div>
    {#if merging}
      <p>Select authors or organizations. You can mix groups and individual names.</p>
      <div class="actions">
        {#each chosen as g (g.id)}
          <button aria-label={'Remove '+g.name} on:click={()=>toggleGroup(g)}>{g.name} ×</button>
        {/each}
      </div>
    {/if}
    <input type="search" aria-label="Find a group or variant" placeholder="Search all names and groups…" bind:value={query}/>
    <div class="actions">
      <select aria-label="Node type" bind:value={filter}><option value="">All types</option><option value="Author">Authors</option><option value="Org">Organizations</option></select>
      {#if shared.size}<label><input type="checkbox" bind:checked={sharedOnly}/> Shared names ({shared.size})</label>{/if}
      <label><input type="checkbox" bind:checked={possible}/> Possible matches only</label>
    </div>
    <p>{results.length.toLocaleString()} {results.length===1?'entry':'entries'}</p>
    {#each results.slice(0,limit) as g (g)}
      <button class="row group" disabled={merging && chosen.length>0 && chosen[0].label!==g.label}
        aria-pressed={merging ? chosen.some(item=>item.id===g.id) : undefined}
        on:click={()=>merging?toggleGroup(g):edit(g)}>
        {#if merging}<b aria-hidden="true">{chosen.some(item=>item.id===g.id)?'✓':'+'}</b>{/if}<span>{g.name}{#if g.label==='Org' && g.memberNames.some(n=>shared.has(n))} <strong class="flag">Shared name</strong>{/if}<small>{g.label==='Org'?'Organization':'Author'} · {g.ungrouped?'Ungrouped':g.provisional?'Possible match':g.id.startsWith('merge:er-')?'Automatic':'Manual'}</small></span>{g.members.length} {g.members.length===1?'name':'names'} {merging?'':'›'}</button>
    {/each}
    {#if results.length>limit}<button on:click={()=>limit+=80}>Show more</button>{/if}
  {/if}
</dialog>
<style>
  .group[aria-pressed=true]{background:#e4edf4;color:#183651}
  .flag{color:#924316;font-size:12px}
  dialog{width:min(520px,85vw);max-height:78dvh;border:1px solid #ccc7bc;border-radius:9px;padding:20px;background:#faf9f5;color:#242322;font:14px Arial,sans-serif}
  dialog::backdrop{background:#24232240}
  button,select,input{font:inherit;color:inherit;background:#fffefa;padding:7px 10px;border:1px solid #cdc9be;border-radius:5px;cursor:pointer}
  button:hover{background:#eeeae1}button:disabled{opacity:.5;cursor:default}
  .launch{font-size:13px;margin:5px 0 12px;font-weight:bold}
  header,.actions,footer,.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  header,.row{justify-content:space-between}header{font-size:17px;margin-bottom:14px}
  header button,small,p{font-size:13px;color:#655f56}small{display:block;margin-top:4px}
  input:not([type=checkbox]){display:block;box-sizing:border-box;width:100%;margin:8px 0 12px;cursor:text}
  .row{width:100%;box-sizing:border-box;border:0;border-top:1px solid #ded9d0;border-radius:0;text-align:left;padding:10px 0}
  .group{background:transparent}.row span{flex:1;overflow-wrap:anywhere}
  footer{position:sticky;bottom:-20px;padding:14px 0;background:#faf9f5}.save{background:#254c6f;color:white}.save:hover{background:#183651}
</style>
