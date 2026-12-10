const normalize = value => String(value ?? "").normalize("NFD")
  .replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function searchNetwork(nodes, query, visible) {
  const term = normalize(query);
  if (!term) return [];
  const words = term.split(" ");
  const matches = [];
  for (const node of nodes) {
    if (!visible(node)) continue;
    let score = Infinity, alias;
    for (const name of [node.name, ...(node.memberNames || [])]) {
      const text = normalize(name);
      const rank = text === term ? 0 : text.startsWith(term) ? 1 :
        words.every(word => text.includes(word)) ? 2 : Infinity;
      if (rank < score) {
        score = rank;
        alias = name === node.name ? null : name;
      }
      if (!score) break;
    }
    if (score < Infinity) matches.push({ node, score, alias });
  }
  return matches.sort((a,b) => a.score - b.score ||
    (b.node.degree || 0) - (a.node.degree || 0)).slice(0, 8);
}
