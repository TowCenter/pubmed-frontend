<script>
  let {label, children}=$props();
  const id=$props.id();
  let trigger, note;

  function position() {
    if (!note?.matches(':popover-open')) return;
    const anchor=trigger.getBoundingClientRect();
    const gap=6, margin=10;
    const left=Math.max(margin,Math.min(anchor.left,window.innerWidth-note.offsetWidth-margin));
    const below=anchor.bottom+gap;
    const top=below+note.offsetHeight<=window.innerHeight-margin
      ? below : Math.max(margin,anchor.top-note.offsetHeight-gap);
    note.style.left=left+'px';
    note.style.top=top+'px';
  }
</script>

<button type="button" bind:this={trigger} popovertarget={id} aria-label={label} class="info">
  <span aria-hidden="true">i</span>
</button>
<div bind:this={note} id={id} popover="auto" ontoggle={position} class="note">{@render children()}</div>
<svelte:window onresize={position}/>
<svelte:document onscrollcapture={position}/>
<style>
  .info{display:inline-grid;place-items:center;vertical-align:middle;width:26px;height:26px;padding:0;border:0;border-radius:50%;color:#52615e;background:transparent;cursor:pointer}
  .info span{display:grid;place-items:center;width:16px;height:16px;border:1px solid #a4aeaa;border-radius:50%;background:#f1f3ef;font:italic 700 12px Georgia,serif}
  .info:hover span,.info:focus-visible span{background:#dde6e0;border-color:#6f8179}
  .info:focus-visible{outline:2px solid #456354;outline-offset:1px}
  .note{position:fixed;inset:auto;margin:0;box-sizing:border-box;width:max-content;max-width:min(255px,calc(100vw - 20px));padding:10px 13px;background:#fffefa;color:#353b37;border:1px solid #d9ddd5;border-radius:8px;box-shadow:0 4px 16px #27392e1a;font:normal 13px/1.5 Arial,sans-serif;text-align:left}
</style>
