import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { chromium } from "playwright";
import { createAuditEngine } from "./audit-engine.js";
import {
  EXTRACTION_LIMITS,
  EXTRACTION_RULE_LIMIT,
  buildCustomExtraction,
  extractInDocument,
  extractionCsvRows,
  extractionRulesKey,
  parseExtractionRules,
  runPageExtraction
} from "./custom-extraction.js";
import { buildFixKitFiles } from "./fix-kit-files.js";
import { csvCell } from "./text.js";

test("one line per rule: CSS text, CSS attribute, and regex, named or not", () => {
  const parsed = parseExtractionRules(
    [
      "Price | .price",
      "SKU | [itemprop=sku] @content",
      "# a comment",
      "",
      "Analytics | /G-([A-Z0-9]+)/i",
      "/UA-\\d+|GTM-\\w+/",
      "h1"
    ].join("\n")
  );
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.rules, [
    { name: "Price", type: "css", selector: ".price", attribute: "" },
    { name: "SKU", type: "css", selector: "[itemprop=sku]", attribute: "content" },
    { name: "Analytics", type: "regex", pattern: "G-([A-Z0-9]+)", flags: "i" },
    { name: "/UA-\\d+|GTM-\\w+/", type: "regex", pattern: "UA-\\d+|GTM-\\w+", flags: "" },
    { name: "h1", type: "css", selector: "h1", attribute: "" }
  ]);
});

test("bad rules are refused with a message that names the rule", () => {
  assert.match(parseExtractionRules("Broken | /(/").error, /Rule 1 is not a valid regex/);
  assert.match(parseExtractionRules("h1\nX | /a/g").error, /Rule 2 uses regex flags/);
  assert.match(parseExtractionRules('X | a @on"click').error, /attribute name/);
  assert.match(parseExtractionRules("Name |").error, /Rule 1 is empty/);
  assert.match(parseExtractionRules(Array(EXTRACTION_RULE_LIMIT + 1).fill("h1")).error, /up to 10/);
  assert.match(parseExtractionRules(`/${"a".repeat(400)}/`).error, /longer than/);
});

const ruleLine = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc
    .tuple(fc.string({ maxLength: 12 }), fc.constantFrom(".price", "h1", "a[href]", "meta[name=x] @content"))
    .map(([name, rule]) => `${name.replace(/[|\n\r]/g, "")} | ${rule}`),
  fc
    .tuple(fc.constantFrom("G-\\w+", "(\\d+)", "a|b", "x*"), fc.constantFrom("", "i", "ms"))
    .map(([pattern, flags]) => `/${pattern}/${flags}`)
);

test("property: parsing never throws, never keeps more than 10 rules, and every kept regex compiles", () => {
  fc.assert(
    fc.property(fc.array(ruleLine, { maxLength: 14 }), (lines) => {
      const parsed = parseExtractionRules(lines.join("\n"));
      assert.ok(parsed.rules.length <= EXTRACTION_RULE_LIMIT);
      assert.equal(parsed.ok, typeof parsed.error !== "string");
      for (const rule of parsed.rules) {
        if (rule.type === "regex") new RegExp(rule.pattern, `${rule.flags}g`);
        else assert.ok(rule.selector.length > 0);
      }
    })
  );
});

test("property: saved rules parse back to themselves, so stored jobs and reruns keep the same rules", () => {
  fc.assert(
    fc.property(fc.array(ruleLine, { maxLength: 10 }), (lines) => {
      const parsed = parseExtractionRules(lines.join("\n"));
      if (!parsed.ok) return;
      const stored = JSON.parse(extractionRulesKey(lines.join("\n")));
      assert.deepEqual(parseExtractionRules(stored).rules, parsed.rules);
      const report = buildCustomExtraction(parsed.rules, []);
      if (report) assert.deepEqual(parseExtractionRules(report.rules).rules, parsed.rules);
    })
  );
});

test("property: extraction.csv has one row per page and two cells per rule, with formulas neutralised", () => {
  const value = fc.string({ maxLength: 20 });
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 4 }),
      fc.array(fc.array(value, { maxLength: 3 }), { maxLength: 6 }),
      (ruleCount, pageValues) => {
        const rules = Array.from({ length: ruleCount }, (_, index) => ({
          name: `R${index}`,
          type: "css",
          selector: `.r${index}`,
          attribute: ""
        }));
        const pages = pageValues.map((values, index) => ({
          url: `https://example.com/${index}`,
          extraction: rules.map(() => ({ count: values.length, values }))
        }));
        const rows = extractionCsvRows(buildCustomExtraction(rules, pages));
        if (!pages.length) return assert.deepEqual(rows, []);
        assert.equal(rows.length, pages.length + 1);
        for (const row of rows) assert.equal(row.length, 1 + ruleCount * 2);
        for (const row of rows.slice(1)) {
          for (const cell of row) assert.doesNotMatch(csvCell(cell), /^"?[=+@]/);
        }
      }
    )
  );
});

test("rules run in a real browser: text, attributes, regex groups, match caps and bad selectors", async () => {
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(`<!doctype html><html><head>
      <meta itemprop="sku" content="SKU-42">
      <script>gtag('config', 'G-ABC123'); gtag('config', 'G-XYZ789');</script>
      </head><body>
      <span class="price"> $19.99 </span>
      ${Array.from({ length: 8 }, (_, index) => `<li class="item">Item ${index}</li>`).join("")}
      <div id="late"></div>
      <script>document.getElementById("late").textContent = "Rendered by JS";</script>
      </body></html>`);
    const rules = parseExtractionRules(
      [
        "Price | .price",
        "SKU | [itemprop=sku] @content",
        "GA | /G-([A-Z0-9]+)/",
        "Items | li.item",
        "Late | #late",
        "Missing | .nope",
        "Broken | a[[["
      ].join("\n")
    ).rules;
    const results = await page.evaluate(extractInDocument, { rules, limits: EXTRACTION_LIMITS });
    assert.deepEqual(results[0], { count: 1, values: ["$19.99"] });
    assert.deepEqual(results[1], { count: 1, values: ["SKU-42"] });
    assert.deepEqual(results[2], { count: 2, values: ["ABC123", "XYZ789"] });
    assert.equal(results[3].count, 8);
    assert.equal(results[3].values.length, EXTRACTION_LIMITS.matches);
    assert.deepEqual(results[4], { count: 1, values: ["Rendered by JS"] });
    assert.deepEqual(results[5], { count: 0, values: [] });
    assert.equal(results[6].count, 0);
    assert.match(results[6].error, /not a valid selector/);
  } finally {
    await browser.close();
  }
});

test("a page that hangs during extraction gives each rule an error instead of stalling the audit", async () => {
  const rules = parseExtractionRules("A | h1\nB | /x/").rules;
  const hung = { evaluate: () => new Promise(() => {}) };
  const results = await runPageExtraction(hung, rules, 20);
  assert.equal(results.length, 2);
  for (const result of results) assert.match(result.error, /too long/);
  assert.equal(await runPageExtraction(hung, []), null);
});

function fakeEngine(seenArgs) {
  const origin = "https://shop.example";
  const site = { "/": ["/a"], "/a": [] };
  return createAuditEngine({
    pagespeedDisabled: true,
    launchBrowser: async () => ({
      async newPage() {
        let path = "/";
        return {
          async goto(url) {
            path = new URL(url).pathname;
            return { status: () => 200 };
          },
          async evaluate(fn, arg) {
            if (arg?.rules) {
              seenArgs.push(arg);
              return arg.rules.map(() => ({ count: 1, values: [`value on ${path}`] }));
            }
            if (typeof fn === "function" && fn.length > 0) return true;
            return {
              source: "rendered-dom",
              finalUrl: `${origin}${path}`,
              title: `Page ${path}`,
              h1s: [`Page ${path}`],
              headings: [],
              links: [],
              internalLinks: (site[path] || []).map((href) => ({ href: `${origin}${href}`, text: href })),
              externalLinks: [],
              images: [],
              imagesMissingAlt: [],
              scripts: [],
              stylesheets: [],
              openGraph: {},
              twitter: {},
              schemaTypes: [],
              schemaErrors: [],
              wordCount: 10,
              bodyText: "Some words."
            };
          },
          async close() {}
        };
      },
      async close() {}
    }),
    fetchImpl: async (url) => {
      const path = new URL(url).pathname;
      if (!site[path]) return new Response("", { status: 404, headers: { "content-type": "text/plain" } });
      return new Response(`<!doctype html><html><head><title>Page ${path}</title></head><body></body></html>`, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" }
      });
    }
  });
}

test("an audit with rules runs them on every rendered page and puts one table in the report and the fix files", async () => {
  const seen = [];
  const report = await fakeEngine(seen).auditUrl("https://shop.example/", {
    maxPages: 5,
    pageSpeed: false,
    crawlInventoryMaxUrls: 1,
    extractionRules: "Price | .price\nGA | /G-\\w+/"
  });
  assert.equal(seen.length, 2);
  assert.equal(report.customExtraction.rules.length, 2);
  assert.deepEqual(
    report.customExtraction.pages.map((row) => [row.url, row.results[0].values[0]]),
    [
      ["https://shop.example/", "value on /"],
      ["https://shop.example/a", "value on /a"]
    ]
  );
  assert.deepEqual(
    report.customExtraction.rules.map((rule) => rule.pagesMatched),
    [2, 2]
  );
  assert.ok(report.pages.every((page) => !("extraction" in page) && !("extraction" in page.rendered)));
  const file = buildFixKitFiles(report).find((item) => item.path === "extraction.csv");
  assert.equal(file.content.split("\n")[0], "URL,Price,Price (matches),GA,GA (matches)");
  assert.match(buildFixKitFiles(report)[0].content, /extraction\.csv/);
});

test("an audit without rules does no extra browser work and adds nothing to the report", async () => {
  const seen = [];
  const report = await fakeEngine(seen).auditUrl("https://shop.example/", {
    maxPages: 5,
    pageSpeed: false,
    crawlInventoryMaxUrls: 1
  });
  assert.equal(seen.length, 0);
  assert.equal(report.customExtraction, undefined);
  assert.ok(!buildFixKitFiles(report).some((item) => item.path === "extraction.csv"));
});
