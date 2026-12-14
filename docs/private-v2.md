# Private V2

Build with `docker build -t pubmed-private .`. This target excludes the public directory, local environment files and notebooks. Serve the container only behind an HTTPS proxy on a private port. The production build requires the Node server. GitHub Pages cannot run this service.

Mount the local collection snapshots read-only at `/data` and the trusted RDS CA bundle at `/certs/global-bundle.pem`. Keep both mounts outside the web root. Only the inventory, entity groups, and named V2 visualization JSON files for complete collections are served. Refresh those snapshots when the underlying collection changes. Search, individual paper details and citation highlights query Postgres at request time.

Set runtime secrets `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, optional `DB_PORT`, and `DASHBOARD_PASSWORD`. Use a dedicated SELECT-only database role and a randomly generated password of at least 20 characters. The browser prompts for username `research` and that shared password. Keep the origin private to the proxy, disable shared caching and rate-limit authentication failures at the proxy. Rotate the shared password to revoke access. Authorized browsers can save data they receive.

For local verification, run `npm run build:private` and then `PRIVATE_DATA_DIR=public node --env-file=.env private-server.mjs` with the password set in the environment. Open http://127.0.0.1:4173/v2/. The regular Vite development server remains loopback-only.
