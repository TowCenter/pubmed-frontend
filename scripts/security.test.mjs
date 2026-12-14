import test from "node:test";
import assert from "node:assert/strict";
import { articleUrl, highlightParts } from "../src/lib/articleText.js";
import { guardRequest } from "../pg-data-plugin.mjs";

test("article links reject script, data and credential-bearing URLs", () => {
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,abc",
    "https://user@example.com",
    "???",
  ]) {
    assert.equal(articleUrl(url), null);
  }
  assert.equal(articleUrl("https://example.com/article"), "https://example.com/article");
});

test("highlighting preserves article text and matches literal punctuation", () => {
  const text = "<img src=x> A+B a+b";
  assert.deepEqual(highlightParts(text, "a+b"), ["<img src=x> ", "A+B", " ", "a+b", ""]);
  assert.deepEqual(highlightParts(text, "(a+)+$"), [text]);
});

function request(headers = {}, method = "GET", url = "/api/policy/e-cigs") {
  let status;
  const res = {
    setHeader() {},
    writeHead(code) {
      status = code;
    },
    end() {},
  };
  guardRequest({ headers: { host: "127.0.0.1:5173", ...headers }, method, url }, res, () => {
    status = 200;
  });
  return status;
}

test("the development API rejects cross-site requests and untrusted hosts", () => {
  assert.equal(request({ host: "localhost.evil.example" }), 403);
  assert.equal(request({ origin: "https://example.com" }), 403);
  assert.equal(request({ "sec-fetch-site": "cross-site" }), 403);
  assert.equal(request({ origin: "http://127.0.0.1:5173" }), 200);
});

test("the development API only accepts read methods on its data routes", () => {
  assert.equal(request({}, "POST"), 405);
  assert.equal(request({}, "GET", "/api/policy/e-cigs"), 200);
  assert.equal(request({}, "POST", "/api/policy/e-cigs"), 405);
  assert.equal(request({}, "GET", "/api/collections/extra"), 404);
  assert.equal(request({}, "HEAD", "/api/articles.csv?collection=e-cigs"), 404);
});
