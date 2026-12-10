import Papa from "papaparse";

// Keep only one decoded slice and the last incomplete (possibly multiline)
// record. Papa's cursor advances only past complete records.
export async function streamArticles(response, onRows, progress, size = 2 * 1024 * 1024) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new Papa.ParserHandle({
    dynamicTyping: false,
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  let buffer = "",
    received = 0,
    base = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      received += value?.byteLength || 0;
      buffer += decoder.decode(value, { stream: !done });
      if (!done && buffer.length < size) continue;
      const result = parser.parse(buffer, base, !done);
      buffer = buffer.slice(result.meta.cursor - base);
      base = result.meta.cursor;
      onRows(result);
      progress(received);
      if (done) break;
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    reader.releaseLock();
  }
}
