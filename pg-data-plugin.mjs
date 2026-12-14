import { policyPilot } from "./db-export.mjs";

function fail(res, status, error) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify({ error }));
}

function dataError(res, error) {
  if (res.headersSent || res.destroyed) return;
  console.error("[pg-data] request failed", error.code || "unknown");
  fail(res, 500, "Article data unavailable");
}

export function guardRequest(req, res, next) {
  const host = req.headers.host;
  const origin = req.headers.origin;
  if (
    !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host) ||
    (origin && origin !== "http://" + host && origin !== "https://" + host) ||
    req.headers["sec-fetch-site"] === "cross-site"
  ) {
    return fail(res, 403, "Forbidden");
  }
  if (req.url.startsWith("/api/")) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "private, no-cache");
    if (!["GET", "HEAD"].includes(req.method)) {
      res.setHeader("Allow", "GET, HEAD");
      return fail(res, 405, "Method not allowed");
    }
    if (req.url.split("?")[0] !== "/api/policy/e-cigs") {
      return fail(res, 404, "Unknown endpoint");
    }
  }
  next();
}

export default function pgDataPlugin() {
  return {
    name: "pg-article-data",
    apply: "serve",

    configureServer(server) {
      server.middlewares.use(guardRequest);
      server.middlewares.use("/api/policy/e-cigs", async (req, res) => {
        try {
          const sample = await policyPilot();
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "private, no-store");
          res.end(JSON.stringify(sample));
        } catch (e) {
          dataError(res, e);
        }
      });
    },
  };
}
