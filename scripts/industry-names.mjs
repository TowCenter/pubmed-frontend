import { normalizeInstitution as norm } from "../src/lib/institutionSearch.js";

// A review vocabulary, not a legal-entity crosswalk. Use entire extracted
// names only. Separate brands, subsidiaries and ambiguous abbreviations.
const vocabulary = [
  ["Red Bull GmbH", "Red Bull", "Red Bull GmB"],
  ["Novartis", "Novartis Pharma", "Novartis Pharmaceuticals"],
  ["Pfizer"],
  ["Roche", "F Hoffmann La Roche", "Hoffmann La Roche"],
  ["AstraZeneca", "Astra Zeneca"],
  ["Sanofi", "Sanofi-Aventis"],
  ["Amgen"],
  ["Boehringer Ingelheim"],
  ["Janssen", "Janssen Pharmaceuticals"],
  ["Merck"],
  ["Eli Lilly", "Eli Lilly and Company", "Lilly"],
  ["Bayer"],
  ["AbbVie"],
  ["Takeda"],
  ["Biogen"],
  ["GlaxoSmithKline", "GSK"],
  ["Bristol Myers Squibb", "BMS"],
  ["MSD", "Merck Sharp & Dohme", "Merck Sharp and Dohme"],
  ["Abbott", "Abbott Laboratories"],
  ["Servier"],
  ["Daiichi Sankyo"],
  ["Eisai"],
  ["Regeneron", "Regeneron Pharmaceuticals"],
  ["Celgene"],
  ["UCB"],
  ["Gilead Sciences", "Gilead"],
  ["AlzChem", "AlzChem Group", "AlzChem Trostberg"],
  ["Medtronic"],
  ["Astellas", "Astellas Pharma"],
  ["Otsuka"],
  ["Incyte"],
  ["Novo Nordisk"],
  ["CSL Behring"],
  ["Johnson & Johnson", "Johnson and Johnson"],
  ["Sanofi Genzyme"],
  ["Teva"],
  ["Sandoz"],
  ["Lundbeck"],
  ["Merck Serono"],
  ["Shire"],
  ["ThermoLife International"],
  ["Roche Diagnostics"],
  ["Alexion"],
  ["Vifor"],
  ["Allied Beverages Adriatic"],
  ["Ipsen"],
  ["Sun Pharma"],
  ["Allergan"],
  ["Biotronik"],
  ["Pierre Fabre"],
  ["Chugai"],
  ["IMLEK"],
  ["KW Pfannenschmidt"],
  ["PTC Therapeutics"],
  ["Siemens Healthineers"],
  ["Almirall"],
];
const clean = (s) =>
  norm(s).replace(
    /(?: (?:inc|incorporated|llc|ltd|limited|gmbh|ag|plc|corp|corporation|co))+$/,
    "",
  );
const names = new Map(
  vocabulary.flatMap((group) => group.map((alias) => [clean(alias), group[0]])),
);
export function industryName(raw) {
  return names.get(clean(raw));
}
export function inProof(raw, text) {
  const word = norm(raw);
  return word.length >= 3 && (" " + norm(text) + " ").includes(" " + word + " ");
}
