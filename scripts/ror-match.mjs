import { normalizeInstitution as norm } from "../src/lib/institutionSearch.js";
const agencies = {
  NIH: "National Institutes of Health",
  NCI: "National Cancer Institute",
  NIDA: "National Institute on Drug Abuse",
  NHLBI: "National Heart, Lung, and Blood Institute",
  NIEHS: "National Institute of Environmental Health Sciences",
  NCATS: "National Center for Advancing Translational Sciences",
  NIGMS: "National Institute of General Medical Sciences",
  NIAAA: "National Institute on Alcohol Abuse and Alcoholism",
  NIMHD: "National Institute on Minority Health and Health Disparities",
  NICHD: "Eunice Kennedy Shriver National Institute of Child Health and Human Development",
  FIC: "Fogarty International Center",
  NIDDK: "National Institute of Diabetes and Digestive and Kidney Diseases",
  CDC: "Centers for Disease Control and Prevention",
  NIMH: "National Institute of Mental Health",
  FDA: "United States Food and Drug Administration",
  NIA: "National Institute on Aging",
  NIAID: "National Institute of Allergy and Infectious Diseases",
  NIDCR: "National Institute of Dental and Craniofacial Research",
};
export function buildIndex(rows) {
  const names = new Map(),
    orgs = new Map();
  for (const r of rows) {
    if (r.status !== "active") continue;
    const label = r.names.find((n) => n.types.includes("ror_display")).value;
    const org = {
      aliases: r.names.map((n) => norm(n.value)),
      id: r.id,
      label,
      types: r.types,
      parents: r.relationships.filter((x) => x.type === "parent").map((x) => x.id),
      countries: r.locations.map((l) => l.geonames_details.country_code),
      cities: r.locations.map((l) => norm(l.geonames_details.name)),
    };
    orgs.set(r.id, org);
    for (const n of r.names) {
      const k = norm(n.value);
      if (!k || n.types.includes("acronym")) continue;
      if (!names.has(k)) names.set(k, new Set());
      names.get(k).add(r.id);
    }
  }
  function match(raw, role) {
    const context = " " + norm(raw) + " ";
    const found = new Map(),
      possible = new Set();
    const code = role === "funding" && raw.match(/^(?:Intramural )?([A-Z]+)(?: NIH)? HHS$/)?.[1];
    function lookup(text, agency = false) {
      const k = norm(text);
      if (
        !agency &&
        (k.length < 6 ||
          (!k.includes(" ") && k.length < 8) ||
          (/^(department|school|faculty|division|college|center|centre|institute|laboratory|university hospital|medical center|medical school|hospital|ministry|office|national research council|medical research council|university of california)( |$)/.test(
            k,
          ) &&
            !k.includes(" university ")))
      )
        return;
      let ids = [...(names.get(k) || [])];
      if (agency) ids = ids.filter((id) => orgs.get(id).countries.includes("US"));
      if (!ids.length) return;
      let method = agency ? "us_agency_code" : "exact_name";
      if (ids.length > 1) {
        const local = ids.filter((id) =>
          orgs.get(id).cities.some((city) => city.length > 3 && context.includes(" " + city + " ")),
        );
        if (local.length !== 1) {
          ids.forEach((id) => possible.add(id));
          return;
        }
        ids = local;
        method = "name_and_city";
      }
      found.set(ids[0], method);
    }
    if (code && agencies[code]) lookup(agencies[code], true);
    if (
      ![
        "food and drug administration",
        "national institutes of health",
        "national cancer institute",
      ].includes(norm(raw))
    )
      lookup(raw);
    if (role === "funding" && raw === "CIHR") lookup("Canadian Institutes of Health Research");
    if (role === "affiliation") {
      const parts = raw.split(/[,;\n]/).map((s) => s.trim().replace(/^\d+\s*/, ""));
      for (let i = 0; i < parts.length; i++) {
        lookup(parts[i]);
        if (i + 1 < parts.length) lookup(parts[i] + " " + parts[i + 1]);
      }
    }
    return {
      matches: [...found].map(([id, method]) => ({ id, method })),
      possible: [...possible].filter((id) => !found.has(id)),
    };
  }
  return { orgs, match };
}
