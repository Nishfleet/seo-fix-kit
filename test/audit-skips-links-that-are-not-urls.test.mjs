import test from "node:test";
import assert from "node:assert/strict";
import { extractStaticFacts } from "../shared/audit/static-facts.js";

test("a link whose href is not a URL is skipped instead of failing the whole check", () => {
  const html = `<html><head><title>Home</title></head><body>
    <a href="http://paolacantadore, paolacantadore2018">tagged</a>
    <a href="/about">About</a>
    <a href="https://example.com/">Elsewhere</a>
  </body></html>`;
  const facts = extractStaticFacts(html, "https://ma.tt/");
  assert.deepEqual(
    facts.internalLinks.map((link) => link.href),
    ["https://ma.tt/about"]
  );
  assert.deepEqual(
    facts.externalLinks.map((link) => link.href),
    ["https://example.com/"]
  );
});
