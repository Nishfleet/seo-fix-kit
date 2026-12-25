import assert from "node:assert/strict";
import test from "node:test";
import { parseKeywordRows } from "../shared/keyword-rank-audit.js";

test("keyword rows skip null and non-object entries instead of throwing", () => {
  const parsed = parseKeywordRows(
    { keywordRows: [null, 7, "seo audit", { query: "seo audit tool", clicks: 4, impressions: 90, position: 6 }] },
    "https://shop.example/"
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(
    parsed.rows.map((row) => row.query),
    ["seo audit tool"]
  );
});
