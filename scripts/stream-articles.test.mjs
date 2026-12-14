import test from "node:test";
import assert from "node:assert/strict";
import { streamArticles } from "../src/lib/streamArticles.js";

test("keeps multiline records, escaped quotes and split UTF-8 characters intact", async () => {
  const bytes = new TextEncoder().encode(
    'PMID,title\r\n1,"a,b\r\nc"\r\n2,"café ""test"""\r\n3,final',
  );
  const body = new ReadableStream({
    start(c) {
      for (const byte of bytes) c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
  const rows = [];
  let total = 0;
  await streamArticles(
    new Response(body),
    (r) => rows.push(...r.data),
    (n) => (total = n),
    15,
  );
  assert.equal(total, bytes.length);
  assert.deepEqual(rows, [
    { pmid: "1", title: "a,b\r\nc" },
    { pmid: "2", title: 'café "test"' },
    { pmid: "3", title: "final" },
  ]);
});
