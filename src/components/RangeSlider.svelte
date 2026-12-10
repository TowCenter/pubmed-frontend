<script>
  import { createEventDispatcher } from "svelte";

  export let min = 0;
  export let max = 100;
  export let startValue;
  export let endValue;
  export let startText;
  export let endText;

  const dispatch = createEventDispatcher();

  let slider;
  let drag;
  $: startPercent = max > min ? ((startValue - min) / (max - min)) * 100 : 0;
  $: endPercent = max > min ? ((endValue - min) / (max - min)) * 100 : 100;

  function begin(event, thumb) {
    if (drag || event.button !== 0 || max <= min) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag = {
      thumb,
      id: event.pointerId,
      x: event.clientX,
      start: startValue,
      width: endValue - startValue,
      rect: slider.getBoundingClientRect(),
    };
  }

  function update(thumb, value) {
    if (thumb === "range") {
      startValue = Math.max(min, Math.min(max - drag.width, value));
      endValue = startValue + drag.width;
    } else if (thumb === "start") {
      startValue = Math.max(min, Math.min(value, endValue));
    } else {
      endValue = Math.min(max, Math.max(value, startValue));
    }
    if (thumb !== "end") dispatch("startChange", startValue);
    if (thumb !== "start") dispatch("endChange", endValue);
  }

  function move(event) {
    if (drag?.id !== event.pointerId || !drag.rect.width) return;
    const scale = (max - min) / drag.rect.width;
    const value =
      drag.thumb === "range"
        ? drag.start + (event.clientX - drag.x) * scale
        : min + (event.clientX - drag.rect.left) * scale;
    update(drag.thumb, Math.round(value));
  }

  function keydown(event, thumb, current) {
    const values = {
      ArrowLeft: current - 1,
      ArrowDown: current - 1,
      ArrowRight: current + 1,
      ArrowUp: current + 1,
      Home: min,
      End: max,
    };
    if (!Object.hasOwn(values, event.key)) return;
    event.preventDefault();
    update(thumb, values[event.key]);
  }
</script>

<div
  class="range-slider"
  bind:this={slider}
  style="--start-percent: {startPercent}%; --end-percent: {endPercent}%;"
  role="group"
  aria-label="Publication date range"
  on:pointermove={move}
  on:lostpointercapture={(event) => {
    if (drag?.id === event.pointerId) drag = null;
  }}
>
  <div class="track">
    <div
      class="track-inner"
      role="presentation"
      on:pointerdown={(event) => begin(event, "range")}
    ></div>
  </div>
  <div
    class="thumb start-thumb"
    style="left: {startPercent}%"
    role="slider"
    tabindex="0"
    aria-label="Start date"
    aria-valuemin={min}
    aria-valuemax={endValue}
    aria-valuenow={startValue}
    aria-valuetext={startText}
    on:keydown={(e) => keydown(e, "start", startValue)}
    on:pointerdown={(e) => begin(e, "start")}
  ></div>
  <div
    class="thumb end-thumb"
    style="left: {endPercent}%"
    role="slider"
    tabindex="0"
    aria-label="End date"
    aria-valuemin={startValue}
    aria-valuemax={max}
    aria-valuenow={endValue}
    aria-valuetext={endText}
    on:keydown={(e) => keydown(e, "end", endValue)}
    on:pointerdown={(e) => begin(e, "end")}
  ></div>
</div>

<style>
  .thumb,
  .track-inner {
    touch-action: none;
  }

  .range-slider {
    position: relative;
    height: 20px;
    padding: 4px 0;
    width: 100%;
    user-select: none;
  }

  .track {
    position: absolute;
    width: 100%;
    height: 5px;
    background: var(--cjr-border);
    border-radius: 3px;
    top: 50%;
    transform: translateY(-50%);
  }

  .track-inner {
    position: absolute;
    height: 100%;
    background: var(--cjr-blue);
    left: var(--start-percent);
    right: calc(100% - var(--end-percent));
    border-radius: 3px;
    cursor: grab;
  }

  .track-inner:active {
    cursor: grabbing;
  }

  .thumb {
    position: absolute;
    width: 12px;
    height: 12px;
    background: var(--cjr-white);
    border: 2px solid var(--cjr-blue);
    border-radius: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    cursor: pointer;
    z-index: 2;
  }

  .start-thumb {
    z-index: 3;
  }

  .end-thumb {
    z-index: 3;
  }

  .thumb:hover {
    box-shadow: 0 0 0 2px var(--cjr-blue-focus);
  }

  .thumb:focus {
    outline: none;
    box-shadow: 0 0 0 2px var(--cjr-blue-focus);
  }
</style>
