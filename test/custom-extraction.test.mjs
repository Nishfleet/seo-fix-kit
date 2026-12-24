import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  EXTRACTION_RULE_LIMIT,
  buildCustomExtraction,
  extractionCsvRows,
  extractionRuleLabel,
  parseExtractionRules
} from "../shared/custom-extraction.js";

describe("custom extraction rules", () => {
  test("lines become CSS or regex rules, with an optional name, and comments and blanks are skipped", () => {
    const parsed = parseExtractionRules("# prices\nPrice | .price\n\n/G-[A-Z0-9]+/i\nlink[rel=canonical] @href");
    assert.equal(parsed.ok, true);
    assert.deepEqual(parsed.rules, [
      { name: "Price", type: "css", selector: ".price", attribute: "" },
      { name: "/G-[A-Z0-9]+/i", type: "regex", pattern: "G-[A-Z0-9]+", flags: "i" },
      { name: "link[rel=canonical] @href", type: "css", selector: "link[rel=canonical]", attribute: "href" }
    ]);
    assert.equal(extractionRuleLabel(parsed.rules[2]), "link[rel=canonical] @href");
  });

  test("objects from the API parse the same way as typed lines", () => {
    const fromObjects = parseExtractionRules([
      { name: "Price", type: "css", selector: ".price" },
      { type: "regex", pattern: "G-[A-Z0-9]+", flags: "i" }
    ]);
    const fromLines = parseExtractionRules(["Price | .price", "/G-[A-Z0-9]+/i"]);
    assert.deepEqual(fromObjects, fromLines);
  });

  test("a bad regex, an unsupported flag, a bad attribute or too many rules rejects the whole list", () => {
    for (const input of ["/(/", "/a/g", ".price @bad=name", Array(EXTRACTION_RULE_LIMIT + 1).fill(".x")]) {
      const parsed = parseExtractionRules(input);
      assert.equal(parsed.ok, false, String(input));
      assert.deepEqual(parsed.rules, []);
      assert.ok(parsed.error);
    }
  });

  test("the report section counts matching pages per rule and the CSV has one row per page", () => {
    const { rules } = parseExtractionRules(["Price | .price", "Tag | /G-\\w+/"]);
    const section = buildCustomExtraction(rules, [
      {
        url: "https://example.com/a",
        extraction: [
          { count: 2, values: ["$5", "$6"] },
          { count: 0, values: [] }
        ]
      },
      { url: "https://example.com/b", extraction: [{ count: 0, values: [], error: "Timed out" }] },
      { url: "https://example.com/c" }
    ]);
    assert.deepEqual(
      section?.rules.map((rule) => [rule.name, rule.pagesMatched, rule.error]),
      [
        ["Price", 1, "Timed out"],
        ["Tag", 0, ""]
      ]
    );
    const rows = extractionCsvRows(section);
    assert.equal(rows.length, 3);
    assert.deepEqual(rows[1], ["https://example.com/a", "$5 | $6", 2, "", 0]);
  });
});
