<script>
  import MultiSelect from './MultiSelect.svelte';
  import { institutionSearch, institutionOptions } from '../stores/sharedFilters.js';
  import { normalizeInstitution } from '../lib/institutionSearch.js';
</script>
{#each ['funding','affiliations'] as field (field)}
  <div class="institution">
    <MultiSelect label={field==='funding'?'Funding':'Affiliation'}
      items={$institutionOptions[field].items} aliases={$institutionOptions[field].aliases} meta={$institutionOptions[field].counts}
      selected={$institutionSearch[field]} normalize={normalizeInstitution} allowFreeText
      on:change={event=>institutionSearch.update(old=>({...old,[field]:event.detail}))}
      placeholder={$institutionOptions.loading?'Indexing names…':field==='funding'?'Search funders…':'Search institutions…'}
      color={field==='funding'?'#73518d':'#14736b'} />
  </div>
{/each}
<style>
  .institution { min-width:0; width:220px; max-width:100%; }
  .institution :global(.ms) { min-width:0; }
  .institution :global(.chip) { max-width:100%; overflow-wrap:anywhere; }
  .institution :global(.opt-name) { white-space:normal; overflow-wrap:anywhere; }
</style>
