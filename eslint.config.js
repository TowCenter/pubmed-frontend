import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";

export default [
  js.configs.recommended,
  ...svelte.configs["flat/recommended"],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      // The codebase leans on unused destructured params / intentional no-ops
      // in a few places (event handlers, placeholder branches) — warn instead
      // of hard-erroring so lint stays useful without blocking on style calls.
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // These legacy components build temporary indexes and scratch sets in
    // hot loops. Changes reach the UI through reassignment. Tracking every
    // Map.set or Set.add would add subscriptions to the graph renderer.
    files: [
      "src/components/CoiNetwork.svelte",
      "src/components/DisclosureReasons.svelte",
      "src/v2/App.svelte",
      "src/v2/CombinedNodes.svelte",
      "src/v2/Explore.svelte",
      "src/v2/RelationshipKey.svelte",
    ],
    rules: { "svelte/prefer-svelte-reactivity": "off" },
  },
  {
    ignores: [
      ".cache/**",
      "output/**",
      "data/**",
      "dist/**",
      "private-dist/**",
      "node_modules/**",
      "public/**",
      "entity_dedup_experiments/**",
    ],
  },
];
