import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { calendarIcs } from "../shared/competitor-playbook.js";
import { buildFixKitFiles, withMedia } from "../shared/fix-kit-files.js";
import { buildRedirectMap, legacyUrls, redirectExport } from "../shared/migration-kit.js";
import { buildGrowthPlaybook } from "../shared/playbook-files.js";
import { storeFeedFiles, storeMarkupFacts } from "../shared/store-markup.js";

const RUNS = { numRuns: 200 };

const piece = fc.constantFrom(
  "a",
  "Z",
  "7",
  " ",
  "é",
  "日本語",
  "עברית",
  "😀",
  '"',
  "'",
  "`",
  "\\",
  "$",
  ";",
  "{",
  "}",
  "(",
  ")",
  ":",
  "*",
  "+",
  "|",
  "^",
  "<",
  ">",
  "&",
  ",",
  "\n",
  "\r",
  "\u0001"
);
const awkward = fc.array(piece, { maxLength: 30 }).map((parts) => parts.join(""));
const segment = fc.array(piece, { minLength: 1, maxLength: 8 }).map((parts) => encodeURI(parts.join("")));
const address = fc
  .record({
    path: segment,
    query: fc.option(fc.tuple(fc.constantFrom("id", "q"), segment), { nil: null }),
    literal: fc.constantFrom("", "$1", "(x)", ":b", ";c", "|d", "'e")
  })
  .map(({ path, query, literal }) => {
    const url = new URL("https://old.example/");
    url.pathname = `/p/${path}${literal}`;
    if (query) url.search = `${query[0]}=${query[1]}${literal}`;
    return url;
  });

test("redirect files keep every rule in the syntax each host accepts", () => {
  fc.assert(
    fc.property(address, address, (from, to) => {
      const row = {
        from: `${from.pathname}${from.search}`,
        fromUrl: from.href,
        to: `/new${to.pathname}${to.search}`,
        toUrl: `https://new.example${to.pathname}${to.search}`
      };
      const map = { sameSite: false, rows: [row, { ...row, from: from.pathname, fromUrl: from.href.split("?")[0] }] };

      const cloudflare = redirectExport(map, "cloudflare").split("\n");
      for (const line of cloudflare) assert.doesNotMatch(line.split(",")[0], /\?/);
      assert.ok(!cloudflare[0].startsWith("source_url"));

      for (const line of redirectExport(map, "netlify").split("\n")) {
        const parts = line.split(" ");
        if (!line.startsWith("#")) assert.ok(!parts[0].includes("?"), line);
      }

      const apache = redirectExport(map, "apache");
      assert.doesNotMatch(apache, /\?[^ \n]*\? \[/);

      for (const line of redirectExport(map, "nginx").split("\n")) {
        const target = /return 301 (.*); \}$/.exec(line)?.[1];
        if (target === undefined) continue;
        assert.ok(!target.includes("$"), line);
        if (!target.startsWith('"')) assert.doesNotMatch(target, /[\s;{}'"]/);
      }

      const rules = JSON.parse(redirectExport(map, "vercel")).redirects;
      const values = [...from.searchParams.values()];
      if (values.length && values.every(Boolean)) assert.equal(rules[0].has?.[0].type, "query");
      for (const rule of rules) {
        const path = rule.destination.slice("https://new.example".length).split("?")[0];
        assert.doesNotMatch(path.replace(/\\./g, ""), /[(){}:*+]/);
      }
    }),
    RUNS
  );
});

test("a site move exports one Cloudflare line per address that has no query", () => {
  fc.assert(
    fc.property(fc.uniqueArray(address, { maxLength: 6, selector: (url) => url.pathname.toLowerCase() }), (urls) => {
      const report = {
        url: "https://old.example/",
        pageSummaries: urls.map((url) => ({ url: url.href, title: "Old" }))
      };
      const map = buildRedirectMap(legacyUrls(report), {
        url: "https://new.example/",
        pageSummaries: [{ url: "https://new.example/", title: "New" }]
      });
      const file = redirectExport(map, "cloudflare");
      const expected = map.rows.filter((row) => row.to && row.to !== row.from && !row.from.includes("?"));
      assert.equal(file ? file.split("\n").length : 0, expected.length);
    }),
    RUNS
  );
});

test("fix kit sitemap stays valid XML and keeps each page's images", () => {
  fc.assert(
    fc.property(awkward, awkward, (name, words) => {
      const url = new URL(`https://a.example/it's-${encodeURIComponent(name)}`).href;
      const loc = url.replaceAll("&", "&amp;").replaceAll("'", "&apos;");
      const out = withMedia(`<urlset>\n<loc>${loc}</loc></urlset>`, [
        {
          url,
          title: `${words}t`,
          description: `${words}${"d".repeat(3000)}`,
          images: ["https://a.example/i.png"],
          videos: ["https://www.youtube.com/embed/dQw4w9WgXcQ"]
        }
      ]);
      assert.match(out, /<image:loc>/);
      assert.doesNotMatch(out, /[\u0001]|\p{Cs}/u);
      const description = /<video:description>([\s\S]*?)<\/video:description>/.exec(out)?.[1] || "";
      assert.ok(description.replace(/&\w+;/g, "_").length <= 2048);
    }),
    RUNS
  );
});

test("fix kit llms.txt links every page to its whole address", () => {
  fc.assert(
    fc.property(segment, (path) => {
      const url = `https://a.example/x|${path}`;
      const file = buildFixKitFiles({
        url: "https://a.example/",
        pageSummaries: [{ url, status: 200, title: "Page" }]
      }).find((entry) => entry.path === "llms.txt");
      assert.ok(file.content.includes(`](https://a.example/x%7C`), file.content);
    }),
    RUNS
  );
});

test("growth playbook code fences stay paired whatever the page text says", () => {
  fc.assert(
    fc.property(awkward, awkward, (title, heading) => {
      const playbook = buildGrowthPlaybook({
        url: "https://a.example/",
        pageSummaries: [
          { url: "https://a.example/guide", status: 200, title, h1: heading, wordCount: 1200, indexable: true }
        ]
      });
      if (!playbook) return;
      assert.equal((playbook.content.match(/^```/gm) || []).length % 2, 0);
    }),
    RUNS
  );
});

test("product feeds give a price and availability each platform accepts", () => {
  const price = fc.constantFrom("19.99", "1,299.00", "1.299,00", "12,50", "$40", "");
  const stock = fc.constantFrom("InStock", "OutOfStock", "PreOrder", "BackOrder", "MadeToOrder", "Reserved", "");
  fc.assert(
    fc.property(price, stock, awkward, (amount, availability, words) => {
      const node = {
        "@type": "Product",
        name: `${"n".repeat(149)}😀${words}`,
        sku: "S1",
        offers: { "@type": "Offer", price: amount, priceCurrency: "USD", availability }
      };
      const files = storeFeedFiles({
        url: "https://a.example/",
        pages: [{ url: "https://a.example/p", storeFacts: storeMarkupFacts([JSON.stringify(node)]) }]
      });
      assert.equal(files.length, 2);
      for (const file of files) {
        assert.doesNotMatch(file.content, /\p{Cs}/u);
        const [header, row] = file.content.split("\n").map((line) => line.split("\t"));
        const cell = (name) => row[header.indexOf(name)];
        assert.match(cell("price"), /^$|^\d+(\.\d+)? USD$/);
        assert.match(
          cell("availability"),
          header[0] === "id"
            ? /^(in stock|out of stock|preorder|backorder)$/
            : /^(in_stock|out_of_stock|pre_order|backorder)$/
        );
      }
    }),
    RUNS
  );
});

test("calendar file lines stay within 75 bytes without splitting characters", () => {
  fc.assert(
    fc.property(fc.array(piece, { maxLength: 200 }), (parts) => {
      const text = parts.join("");
      const ics = calendarIcs(
        [{ weekOf: "2026-12-07", rank: 1, suggestedPath: "/a", workingTitle: text, reason: text, references: [] }],
        { domain: "a.example", now: 0 }
      );
      for (const line of ics.split("\r\n")) {
        assert.ok(Buffer.byteLength(line) <= 75, line);
        assert.doesNotMatch(line, /[\r\n\u0001]|\p{Cs}/u);
      }
    }),
    RUNS
  );
});
