<script>
  import InfoTip from "./InfoTip.svelte";
  import {mergeGroups,splitSuggestions} from '../stores/merges.js';
  import {selectedCollection} from '../stores/collectionFilter.js';
  export let effective,source,options,people,orgs;
  let limit=80;
  $: if(query || filter || possible || results)limit=80;
  let dialog, editing=null, query='', filter='', possible=false, draft=[], name='', term='';
  function originals(data,funding){
    const ids=new Set();
    for(const team of Object.values(data.teams))for(const [author,companies] of team){
      ids.add('a:'+author);
      for(const org of companies)ids.add('o:'+org);
    }
    for(const rows of Object.values(data.affiliations))for(const [,org] of rows)ids.add('o:'+org);
    for(const org of funding.papers.keys())ids.add('o:'+org);
    return ids;
  }
  $: raw=originals(source,options.funding);
  $: groups=effective.filter(g=>g.members.some(id=>raw.has(id))).sort((a,b)=>b.members.length-a.members.length);
  $: results=!filter && !possible && !query.trim() ? groups : groups.filter(g=>(!filter||filter===g.label)&&(!possible||g.provisional)&&
    [g.name,...g.members.map(id=>id.slice(2))].some(n=>n.toLowerCase().includes(query.trim().toLowerCase())));
  $: occupied=editing && new Set(effective.filter(g=>g.id!==editing?.id).flatMap(g=>g.members));
  $: prefix=editing?.label==='Author'?'a:':'o:';
  $: hits=editing && term.trim() ? [...raw].filter(id=>id.startsWith(prefix)&&!draft.includes(id)&&
    id.slice(2).toLowerCase().includes(term.trim().toLowerCase())).sort((a,b)=>Number(occupied.has(a))-Number(occupied.has(b))||a.length-b.length).slice(0,12):[];
  $: conflict=editing && ((raw.has(prefix+name.trim())&&!draft.includes(prefix+name.trim()))||
    effective.some(g=>g.id!==editing.id&&g.label===editing.label&&g.name===name.trim()));
  function edit(group){
    editing=group; draft=[...group.members]; name=group.name; term='';
  }
  function drop(id){
    draft=draft.filter(m=>m!==id);
    if(name===id.slice(2))name=draft[0]?.slice(2)||'';
  }
  function save(split=false){
    const g=editing, auto=g.id?.startsWith('merge:er-');
    const blocked=auto?[g.id,...(g.priorIds||[])]:g.absorbedSuggestions||[];
    const members=draft.map(id=>id.slice(2));
    if(!split && (conflict||!name.trim()||draft.length<2||draft.some(id=>occupied.has(id))))return;
    if(blocked.length)$splitSuggestions=new Set([...$splitSuggestions,...blocked]);
    const next=$mergeGroups.filter(x=>x.id!==g.id);
    if(!split)next.push({id:!g.id||auto?'merge:'+crypto.randomUUID():g.id,label:g.label,name:name.trim(),
      collection:g.id&&!auto?g.collection:$selectedCollection,members:[...draft],memberNames:members,absorbedSuggestions:blocked});
    $mergeGroups=next;
    const remap=values=>[...new Set(values.flatMap(v=>split ?
      (v===g.name?g.members.map(id=>id.slice(2)):[v]) :
      (v===g.name||members.includes(v)?[name.trim()]:[v])))];
    if(g.label==='Author')people=remap(people);else orgs=remap(orgs);
    editing=null;possible=false;filter=g.label;query=split?'':name.trim();
  }
</script>
<button class="launch" on:click={()=>{editing=null;dialog.showModal()}}>Combined nodes · {groups.length.toLocaleString()}</button>
<dialog bind:this={dialog} aria-label="Combined nodes">
  <header><strong>Combined nodes <InfoTip label="Combined nodes help">Edits are saved in this browser. Original names stay in the data.</InfoTip></strong><button on:click={()=>dialog.close()}>Close</button></header>
  {#if editing}
    <button on:click={()=>editing=null}>← Groups</button>
    <p>{editing.label==='Author'?'Author':'Organization'} · {draft.length} names</p>
    {#if editing.reason}<p>{editing.reason}</p>{/if}
    <label>Display name<input bind:value={name}/></label>
    {#if conflict}<p>That name already belongs to a different node.</p>{/if}
    {#each draft as id (id)}
      <div class="row"><span>{id.slice(2)}</span><button on:click={()=>drop(id)}>Drop</button></div>
    {/each}
    <label>Add an original name<input type="search" bind:value={term} placeholder="Search variants…"/></label>
    {#each hits as id (id)}
      <div class="row"><span>{id.slice(2)}</span><button disabled={occupied.has(id)} on:click={()=>{draft=[...draft,id];if(!name)name=id.slice(2);term=''}}>{occupied.has(id)?'Already grouped':'Add'}</button></div>
    {:else}
      {#if term.trim()}<p>No matching names.</p>{/if}
    {/each}
    <footer>
      <button class="save" disabled={draft.length<2||!name.trim()||conflict} on:click={()=>save()}>Save group</button>
      {#if editing.id}<button on:click={()=>save(true)}>Split into original names</button>{/if}
    </footer>
  {:else}

    <div class="actions">
      <button on:click={()=>edit({label:'Author',members:[],name:''})}>Combine authors</button>
      <button on:click={()=>edit({label:'Org',members:[],name:''})}>Combine organizations</button>
    </div>
    <input type="search" aria-label="Find a group or variant" placeholder="Search groups and original names…" bind:value={query}/>
    <div class="actions">
      <select aria-label="Node type" bind:value={filter}><option value="">All types</option><option value="Author">Authors</option><option value="Org">Organizations</option></select>
      <label><input type="checkbox" bind:checked={possible}/> Possible matches only</label>
    </div>
    <p>{results.length} groups</p>
    {#each results.slice(0,limit) as g (g)}
      <button class="row group" on:click={()=>edit(g)}><span>{g.name}<small>{g.label==='Org'?'Organization':'Author'} · {g.provisional?'Possible match':g.id.startsWith('merge:er-')?'Automatic':'Manual'}</small></span>{g.members.length} names ›</button>
    {/each}
    {#if results.length>limit}<button on:click={()=>limit+=80}>Show more groups</button>{/if}
  {/if}
</dialog>
<style>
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
