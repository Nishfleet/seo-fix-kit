import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import {
  disavow,
  hreflang,
  keywordDensity,
  llmsTxt,
  metaTags,
  openGraph,
  robotsTest,
  robotsTxt,
  schemaMarkup,
  serpPreview,
  sitemapXml,
  utmLink,
  wordCount,
  words
} from "../shared/free-tools/generators.js";
import {
  aiCrawlerCheck,
  headerCheck,
  indexabilityCheck,
  redirectCheck,
  structuredDataCheck,
  vitalsCheck
} from "../shared/free-tools/live.js";

const RUNS = { numRuns: 300 };

const awkward = fc.constantFrom(
  "",
  " ",
  "|",
  "#",
  "]",
  "(",
  '"',
  "<",
  "&",
  "</script>",
  "नमस्ते दुनिया",
  "東京の靴屋。",
  "مرحبا؟",
  "bücher.de",
  "a b",
  "%",
  "%zz",
  "\uD800",
  "\r",
  "https://",
  "x".repeat(3000)
);
const piece = fc.oneof(awkward, fc.string({ unit: "grapheme", maxLength: 12 }));
const text = fc.array(piece, { maxLength: 6 }).map((parts) => parts.join(""));
const address = fc.oneof(
  fc.webUrl({ withQueryParameters: true, withFragments: true }),
  fc.tuple(fc.webUrl(), text).map(([url, tail]) => `${url}/${tail}`),
  text
);
const rows = (row) => fc.array(row, { maxLength: 6 }).map((lines) => lines.join("\n"));
const pair = (left, right) => fc.tuple(left, right).map(([a, b]) => `${a} | ${b}`);

const attributesAreQuoted = (html) => {
  for (const line of html.split(/\n(?=<)/)) {
    if (!line.startsWith("<meta") && !line.startsWith("<link")) continue;
    assert.match(line, /^<(meta|link)( [a-z:-]+="[^"<>]*")+ \/>\n*$/);
  }
};

test("meta tags and Open Graph stay well-formed, with only real X handles and locales", () => {
  fc.assert(
    fc.property(
      fc.record({
        title: text,
        description: text,
        url: address,
        image: address,
        siteName: text,
        imageAlt: text,
        locale: fc.oneof(text, fc.constantFrom("en-us", "pt_BR", "english")),
        twitterHandle: fc.oneof(text, fc.constantFrom("@acme", "https://x.com/acme/"))
      }),
      (values) => {
        for (const output of [metaTags(values), openGraph({ ...values, twitterSite: values.twitterHandle })]) {
          attributesAreQuoted(output.code.replace(/<title>[^<]*<\/title>/, ""));
          for (const [, handle] of output.code.matchAll(/twitter:site" content="([^"]*)"/g))
            assert.match(handle, /^@\w{1,15}$/);
          for (const [, locale] of output.code.matchAll(/og:locale" content="([^"]*)"/g))
            assert.match(locale, /^[a-z]{2,3}_[A-Z]{2}$/);
        }
      }
    ),
    RUNS
  );
});

test("the SERP preview measures any text, counting full-width characters as wide", () => {
  fc.assert(
    fc.property(fc.record({ title: text, description: text, url: address }), (values) => {
      const [title] = serpPreview(values).preview.measurements;
      assert.match(title.value, /^\d+ characters? · ~\d+px/);
    }),
    RUNS
  );
  assert.match(serpPreview({ title: "東".repeat(40) }).notes[0].text, /px wide/);
  assert.match(serpPreview({ title: "🙂🙂" }).preview.measurements[0].value, /^2 characters/);
});

test("schema markup is always JSON with only ISO dates, plain prices and answered questions", () => {
  const date = fc.oneof(text, fc.constantFrom("2026-10-13", "2026-02-30", "10/13/2026", "2026-10-13 18:00"));
  fc.assert(
    fc.property(
      fc.record({
        schemaType: fc.constantFrom(
          "Organization",
          "LocalBusiness",
          "Article",
          "Product",
          "FAQPage",
          "BreadcrumbList",
          "Event",
          "Person",
          "SoftwareApplication",
          "WebSite"
        ),
        name: text,
        url: address,
        price: fc.oneof(text, fc.constantFrom("49", "$49", "49,00", "free")),
        datePublished: date,
        dateModified: date,
        startDate: date,
        endDate: date,
        faq: rows(piece),
        breadcrumbs: rows(pair(piece, address))
      }),
      (values) => {
        const { code, pending } = schemaMarkup(values);
        if (pending) return assert.equal(code, "");
        const json = JSON.parse(code.replace(/^<script[^>]*>\n|\n<\/script>$/g, ""));
        const flat = JSON.stringify(json);
        for (const [, value] of flat.matchAll(/"(?:datePublished|dateModified|startDate|endDate)":"([^"]*)"/g))
          assert.match(value, /^\d{4}-\d{2}-\d{2}(T.+)?$/);
        for (const [, value] of flat.matchAll(/"price":"([^"]*)"/g)) assert.match(value, /^\d+(\.\d+)?$/);
        assert.doesNotMatch(flat, /"acceptedAnswer":\{"@type":"Answer","text":""\}/);
      }
    ),
    RUNS
  );
});

test("every line of a generated robots.txt is a record crawlers read", () => {
  const rule = fc.oneof(address, text, fc.constantFrom("Disallow: /a", "a b", "/café"));
  fc.assert(
    fc.property(
      fc.record({
        allow: rows(rule),
        disallow: rows(rule),
        sitemaps: rows(address),
        customBlocked: rows(fc.constantFrom("User-agent: MJ12bot", "AhrefsBot", ""))
      }),
      (values) => {
        const { code } = robotsTxt(values);
        for (const line of code.split("\n")) {
          assert.match(line, /^$|^User-agent: .|^(Allow|Disallow):( [/*]\S*)?$|^Sitemap: /);
          assert.doesNotMatch(line, /^User-agent: User-agent:/i);
        }
      }
    ),
    RUNS
  );
});

test("the robots.txt tester reads any file and matches paths however they are encoded", () => {
  fc.assert(
    fc.property(fc.record({ robots: rows(text), userAgent: text, path: address }), (values) => {
      const { preview, notes } = robotsTest(values);
      if (preview) assert.equal(typeof preview.ok, "boolean");
      else assert.ok(notes.some((note) => note.field === "path"));
    }),
    RUNS
  );
  const allowed = (robots, path = "/private") => robotsTest({ robots, path }).preview.ok;
  assert.equal(allowed("User-agent: *\nDisallow: /café", "/caf%c3%a9"), false);
  assert.equal(allowed("User-agent: *\nDisallow: /caf%C3%A9", "https://example.com/café"), false);
  assert.equal(allowed("User-agent: *\rDisallow: /private"), false);
  assert.equal(allowed("User-agent: googlebot\nCrawl-delay: 5\nUser-agent: other\nDisallow: /private"), false);
  assert.equal(allowed("User-agent:\nDisallow: /private\nUser-agent: *\nDisallow:"), true);
});

test("llms.txt keeps one H1 and only working links, whatever is pasted", () => {
  const link = fc.oneof(pair(piece, address), address, text, fc.constant("- [Docs](https://example.com/a (1)): x"));
  fc.assert(
    fc.property(fc.record({ siteName: piece, details: rows(piece), links: rows(link) }), (values) => {
      const { code, pending } = llmsTxt({ ...values, siteName: values.siteName.replace(/\s/g, " ") });
      if (pending) return assert.equal(code, "");
      assert.equal(code.split("\n").filter((line) => line.startsWith("# ")).length, 1);
      for (const line of code.split("\n").filter((entry) => entry.startsWith("- [")))
        assert.doesNotMatch(line, /\]\(\)/);
    }),
    RUNS
  );
  const escaped = llmsTxt({ siteName: "A", links: "a\\] | https://example.com/x" }).code;
  assert.ok(escaped.includes("- [a\\\\\\]](https://example.com/x)"), escaped);
});

test("hreflang output holds only codes Google accepts and encoded addresses", () => {
  const code = fc.oneof(text, fc.constantFrom("en", "en-GB", "zh-Hant-TW", "fil", "es-419", "en-EU", "x-default"));
  fc.assert(
    fc.property(
      fc.record({ entries: rows(pair(code, address)), format: fc.constantFrom("html", "header", "sitemap") }),
      (values) => {
        const output = hreflang(values);
        for (const [, lang] of output.code.matchAll(/hreflang="([^"]*)"/g)) {
          assert.match(lang, /^(x-default|[a-z]{2}(-[A-Z][a-z]{3})?(-[A-Z]{2})?)$/);
          assert.notEqual(lang, "en-EU");
        }
        if (values.format === "header") assert.match(output.code, /^$|^Link: [\x20-\x7e]*$/);
        const pages = [...output.code.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, url]) => url);
        assert.equal(new Set(pages).size, pages.length);
      }
    ),
    RUNS
  );
});

test("a sitemap lists each address once, encoded, without fragments, with a W3C date or none", () => {
  const lastmod = fc.oneof(text, fc.constantFrom("2026-10-13", "10/13/2026", "2026-10-13T10:00"));
  fc.assert(
    fc.property(fc.record({ urls: rows(address), lastmod }), (values) => {
      const { code } = sitemapXml(values);
      const locs = [...code.matchAll(/<loc>([^<]*)<\/loc>/g)].map(([, url]) => url);
      assert.equal(new Set(locs).size, locs.length);
      for (const loc of locs) assert.match(loc, /^https?:\/\/[\x21-\x7e]+$/);
      for (const loc of locs) assert.ok(!loc.includes("#"));
      for (const [, date] of code.matchAll(/<lastmod>([^<]*)<\/lastmod>/g))
        assert.match(date, /^\d{4}(-\d{2}(-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2}))?)?)?$/);
    }),
    RUNS
  );
});

test("a UTM link keeps the address's own query and fragment exactly as written", () => {
  const own = fc.constantFrom("q=a%20b", "flag", "x=1+2", "list[]=a,b", "utm_term=kept");
  fc.assert(
    fc.property(
      fc.record({
        query: fc.uniqueArray(own, { maxLength: 4 }),
        source: text,
        medium: text,
        campaign: text
      }),
      ({ query, ...values }) => {
        const url = `https://example.com/p${query.length ? `?${query.join("&")}` : ""}#top`;
        const { code } = utmLink({ url, ...values });
        const built = new URL(code);
        assert.equal(built.hash, "#top");
        const pairs = built.search.slice(1).split("&");
        for (const part of query) assert.ok(pairs.includes(part), `${part} in ${code}`);
      }
    ),
    RUNS
  );
});

test("word counts work in scripts with vowel marks or without spaces", () => {
  fc.assert(
    fc.property(text, (value) => {
      const stats = Object.fromEntries(wordCount({ text: value }).preview.rows.map((row) => [row.label, row.value]));
      assert.equal(stats.Words, words(value).length.toLocaleString("en-US"));
    }),
    RUNS
  );
  assert.deepEqual(words("नमस्ते दुनिया"), ["नमस्ते", "दुनिया"]);
  assert.ok(words("東京の靴屋です").length > 1);
  assert.deepEqual(words("3.14 and 1,000 don't"), ["3.14", "and", "1,000", "don't"]);
  const sentences = (value) => wordCount({ text: value }).preview.rows[3].value;
  assert.equal(sentences("これは本です。あれは靴です。"), "2");
  assert.equal(sentences("Pi is 3.14 today. Really?"), "2");
});

test("keyword density finds the keyword in any script", () => {
  fc.assert(
    fc.property(piece, text, (keyword, body) => {
      assert.ok(keywordDensity({ keyword, text: `${body} ${keyword}` }).preview.tables.length === 3);
    }),
    RUNS
  );
  assert.match(
    keywordDensity({ keyword: "दुनिया", text: "नमस्ते दुनिया" }).preview.summary,
    /appears 1 time \(50\.0% of 2 words\)/
  );
});

test("a disavow file holds only full addresses and domain lines", () => {
  const entry = fc.oneof(
    address,
    text,
    fc.constantFrom("domain:https://www.spam.example/page", "bücher.de", "*.bad.example", "http://a.com http://b.com")
  );
  fc.assert(
    fc.property(fc.record({ entries: rows(entry), mode: fc.constantFrom("url", "domain") }), (values) => {
      for (const line of disavow(values).code.split("\n").filter(Boolean))
        assert.match(line, /^domain:[a-z0-9_-]+(\.[a-z0-9_-]+)+$|^https?:\/\/[^ ]+$/i);
    }),
    RUNS
  );
  assert.match(disavow({ entries: "domain:https://www.spam.example/page" }).code, /^domain:spam\.example\n$/);
  assert.match(disavow({ entries: "bücher.de" }).code, /^domain:xn--bcher-kva\.de\n$/);
});

test("the live checks report on any answer a site can give", () => {
  const data = fc.record({
    finalUrl: fc.webUrl(),
    status: fc.integer({ min: 100, max: 599 }),
    headers: fc.dictionary(fc.constantFrom("content-type", "x-robots-tag", "link", "cache-control"), text),
    robotsTxt: rows(text),
    page: fc.record({ canonical: address, title: text, metaRobots: text, rawWords: fc.nat() }),
    chain: fc.array(fc.record({ status: fc.constantFrom(301, 302), from: fc.webUrl(), to: fc.webUrl() })),
    crux: fc.record({
      metrics: fc.dictionary(fc.constantFrom("largest_contentful_paint", "cumulative_layout_shift"), fc.nat())
    })
  });
  fc.assert(
    fc.property(data, (answer) => {
      for (const check of [
        redirectCheck,
        headerCheck,
        indexabilityCheck,
        aiCrawlerCheck,
        structuredDataCheck,
        vitalsCheck
      ])
        assert.ok(Array.isArray(check({}, undefined, answer).notes));
    }),
    RUNS
  );
  const notes = indexabilityCheck({}, undefined, {
    finalUrl: "https://example.com/caf%C3%A9",
    status: 200,
    headers: { "content-type": "text/html" },
    page: { canonical: "https://EXAMPLE.com/caf%c3%a9#main", title: "Café" }
  }).notes;
  assert.deepEqual(notes, []);
});
