// Never treat dataset content as HTML or a search term as a regex program.
export function highlightParts(text, query) {
  const value = String(text ?? "");
  if (!query) return [value];
  const literal = String(query).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return value.split(new RegExp("(" + literal + ")", "gi"));
}

export function articleUrl(value) {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    // Keep the title readable even when the source link is malformed.
  }
  return null;
}
