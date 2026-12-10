import { defineConfig, loadEnv } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import pgDataPlugin from "./pg-data-plugin.mjs";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ["DB_", "BASE_PATH"]);
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith("DB_")) process.env[key] = value;
  }

  const local = {
    host: "127.0.0.1",
    cors: false,
    headers: {
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    },
  };
  return {
    // Keep long-running graph sessions intact while editing any module.
    // Refresh manually for new code, or opt in with npm run dev -- --mode live.
    server: {
      ...local,
      hmr: mode === "live",
      fs: {
        strict: true,
        deny: [
          ".env",
          ".env.*",
          "*.{crt,pem,key,p12,ipynb,sql,py,csv}",
          "**/.git/**",
          "**/{output,.cache,entity_dedup_experiments,scripts,data,docs,.claude}/**",
          process.cwd() + "/dist/**",
          "**/{db-export,pg-data-plugin}.mjs",
        ],
      },
    },
    preview: local,
    plugins: [svelte(), pgDataPlugin()],
    // Must match GitHub repo name for Pages. Override with BASE_PATH=/ for
    // deploys served from a domain root (e.g. Railway) instead of a subpath.
    base: env.BASE_PATH || "/pubmed-frontend/",
    build: {
      rollupOptions: { input: ["index.html", "v2/index.html"] },
      outDir: "dist", // Use 'dist' since you're using the `gh-pages` branch
    },
  };
});
