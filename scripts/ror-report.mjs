import { writeFileSync } from "node:fs";
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function writeReport(report, path) {
  const num = (n) => n.toLocaleString("en-US");
  const html = Object.entries(report.roles)
    .map(([role, { summary: s, rankings, review }]) => {
      const list = rankings
        .slice(0, 30)
        .map(
          (r, i) =>
            `<tr><td>${i + 1}</td><td><a href="${esc(r.id)}">${esc(r.label)}</a></td><td>${esc(r.types.join(", "))}</td><td>${num(r.papers)}</td></tr>`,
        )
        .join("");
      const pending = review
        .slice(0, 25)
        .map((r) => `<tr><td>${esc(r.name)}</td><td>${num(r.papers)}</td></tr>`)
        .join("");
      return `<section id="${role}"><h2>${role === "disclosure" ? "COI disclosures" : role === "funding" ? "Funding" : "Affiliations"}</h2>
 <b>${((100 * s.covered) / s.papers).toFixed(1)}% of papers covered</b> · ${num(s.covered)} of ${num(s.papers)} papers with this relationship
 <p>${num(s.matched)} of ${num(s.total)} source records matched. ${role === "disclosure" ? "COI uses extracted disclosure names only. Company suggestions are excluded from rankings." : num(s.pmidEvidence) + " papers had matching OpenAlex evidence. Additional matches use ROR names or agency codes."}</p>
 <details><summary>Review the leading unmatched records</summary><table><tr><th>Original name or address</th><th>Papers</th></tr>${pending}</table></details>
 <h3>Leading matched organizations</h3><table><tr><th>#</th><th>Organization</th><th>ROR types</th><th>Papers</th></tr>${list}</table></section>`;
    })
    .join("");
  writeFileSync(
    path,
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Organization coverage</title>
 <style>body{font:16px/1.55 system-ui;color:#193652;max-width:950px;margin:auto;padding:4vw}h1{font-size:2.1rem}section{margin-top:3rem;border-top:3px solid #184e65}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px;border-bottom:1px solid #dce6e9;overflow-wrap:anywhere}td:last-child,th:last-child{text-align:right;font-variant-numeric:tabular-nums}summary,a{color:#076b67;cursor:pointer}details{background:#eef6f5;padding:12px}nav a{margin-right:20px}p{color:#425869}</style>
 <h1>${esc(report.collection)} · Organization coverage</h1><nav><a href="#funding">Funding</a><a href="#affiliation">Affiliations</a><a href="#disclosure">COI disclosures</a></nav>
 <p>Each paper counts once per organization and role. Coverage means at least one organization on the paper matched. Rankings reflect automated matches, without parent rollups. A match does not establish a financial relationship. Registry labels may differ from names on the paper.</p>
 <a href="${report.source}">ROR ${report.version}</a> · OpenAlex works by PMID${html}`,
  );
}
