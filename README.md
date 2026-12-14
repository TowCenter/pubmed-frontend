# PubMed research dashboard

The dashboard has two linked views, Semantic Map and Network. Both use the same collection, author and organization filters. Edits in Combined nodes are stored in the current browser.

## Local development

Use Node 22.12 or later in the Node 22 series. Run `npm ci`, then `npm run dev`. Open http://127.0.0.1:5173/pubmed-frontend/ or the existing /pubmed-frontend/v2/ bookmark. Add `?dataset=creatine` to select a collection.

The local development server uses research snapshots in `public/`, including per-collection CSVs for search, paper details and citations. It also supports the development-only e-cigarette policy pilot. Keep this server on loopback. Never publish the contents of `public/` or `output/`.

## Production

Run `npm run build` to compile the client into `private-dist/`. Run `npm start` with the [private deployment configuration](docs/private-v2.md). The Dockerfile runs the same password-protected service.

The server reads map positions, network layouts, metadata, disclosures and suggested merges from private snapshot files. Search, paper details and citations use read-only Postgres queries. Changes in Postgres require a snapshot refresh to appear in the visualizations. The production bundle does not include local dataset files.

## Checks and research tools

Run `npm test` and `npm run lint`. The offline data preparation and review scripts live in `scripts/`. They are separate from the application build. See [research enrichment](docs/research-enrichment.md) for the supporting data workflows.
