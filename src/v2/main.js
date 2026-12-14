import { mount } from "svelte";
import App from "./App.svelte";
import { collections, currentDataset, loadCollections } from "./dataset.js";
import { selectedCollection } from "../stores/collectionFilter.js";

// Cache the two live views only after first use. Keeping the canvas sized
// prevents ResizeObserver from fitting the graph again on every switch.
const views = new Map();
const root = document.getElementById("app");
function activate() {
  const slug = currentDataset();
  selectedCollection.set(collections.get(slug));
  for (const [key, target] of views) {
    const inactive = key !== slug;
    if (inactive) for (const dialog of target.querySelectorAll("dialog[open]")) dialog.close();
    target.inert = inactive;
    target.style.cssText = inactive
      ? "position:fixed;inset:0;visibility:hidden;overflow:hidden;pointer-events:none"
      : "";
  }
  if (views.has(slug)) return;
  const target = document.createElement("div");
  root.appendChild(target);
  views.set(slug, target);
  mount(App, { target, props: { slug } });
}
loadCollections().then(() => {
  if (!collections.size) { root.textContent = 'No collections contain papers.'; return; }
  window.addEventListener("popstate", activate);
  window.addEventListener("datasetchange", activate);
  activate();
}).catch(error => { console.error(error); root.textContent = 'Could not open the dashboard. '+error.message; });
