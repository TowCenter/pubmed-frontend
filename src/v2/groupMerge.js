// Keep original node IDs so both graph and map can resolve the same sources.
export function mergeDraft(groups) {
  const first = groups[0];
  if (new Set(groups.map(g => g.id)).size < 2 || groups.some(g => g.label !== first.label)) {
    throw new Error('Choose at least two groups of the same type.');
  }
  return {
    label: first.label,
    name: first.name,
    members: [...new Set(groups.flatMap(g => g.members))],
    sources: groups,
    droppedMembers: groups.flatMap(g=>g.droppedMembers || []),
    absorbedSuggestions: [...new Set(groups.flatMap(g => [
      ...(g.id.startsWith('merge:er-') ? [g.id] : []),
      ...(g.priorIds || []), ...(g.absorbedSuggestions || [])
    ]))],
    replacedGroups: [...new Set(groups.flatMap(g => [
      ...(g.ungrouped || g.id.startsWith('merge:er-') ? [] : [g.id]), ...(g.replacedGroups || [])
    ]))]
  };
}
