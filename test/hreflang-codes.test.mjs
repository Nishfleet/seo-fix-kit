import assert from "node:assert/strict";
import test from "node:test";

test("hreflang country codes used as languages and en-uk are flagged with the right code", async () => {
  const { hreflangSlip } = await import("../shared/audit-engine.js");
  assert.match(hreflangSlip("en-uk"), /en-gb/);
  assert.match(hreflangSlip("jp"), /"ja"/);
  assert.match(hreflangSlip("de-eu"), /language alone/);
  assert.equal(hreflangSlip("en-gb"), "");
  assert.equal(hreflangSlip("se"), "");
});
