<script>
  import { highlightParts } from "../lib/articleText.js";
  export let text;
  export let query;
</script>

{#each highlightParts(text, query) as part, index (index)}{#if index % 2}<mark>{part}</mark>{:else}{part}{/if}{/each}
