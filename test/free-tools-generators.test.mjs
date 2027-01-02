import assert from "node:assert/strict";
import test from "node:test";
import { FREE_TOOLS, defaultValues, exampleValues } from "../shared/free-tools/catalog.js";
import { renderOutput } from "../shared/free-tools/render.js";
import {
  SERP_LIMITS,
  disavow,
  estimateTextWidth,
  keywordDensity,
  llmsTxt,
  metaTags,
  normalizeHreflang,
  openGraph,
  parseFaq,
  robotsTest,
  robotsTxt,
  schemaMarkup,
  hreflang,
  serpPreview,
  sitemapXml,
  truncateToWidth,
  utmLink,
  wordCount
} from "../shared/free-tools/generators.js";
import { redirects } from "../shared/free-tools/redirects.js";

const texts = (result, level) => result.notes.filter((note) => !level || note.level === level).map((note) => note.text);
const has = (result, level, pattern) => texts(result, level).some((text) => pattern.test(text));
const XSS = `"><img src=x onerror=alert(1)><script>alert(2)</script>`;

test("meta tags: a complete page gives one head block with canonical and share tags and nothing to fix", () => {
  const result = metaTags({
    title: "Trail Running Shoes for Wet Ground | Ridgeline",
    description:
      "Grippy, waterproof trail shoes tested on 40 km of wet hills. Free returns for 60 days and free delivery.",
    url: "https://ridgeline.example/shoes",
    image: "https://ridgeline.example/shoes.jpg",
    siteName: "Ridgeline",
    twitterHandle: "ridgeline"
  });
  assert.equal(result.filename, "meta-tags.html");
  assert.match(result.code, /^<title>Trail Running Shoes for Wet Ground \| Ridgeline<\/title>/);
  assert.match(result.code, /<link rel="canonical" href="https:\/\/ridgeline\.example\/shoes" \/>/);
  assert.match(result.code, /<meta name="robots" content="index, follow" \/>/);
  assert.match(result.code, /<meta name="twitter:card" content="summary_large_image" \/>/);
  assert.match(result.code, /<meta name="twitter:site" content="@ridgeline" \/>/);
  assert.deepEqual(texts(result, "error"), []);
  assert.deepEqual(texts(result, "warn"), []);
});

test("meta tags: a missing title, a long description, a relative canonical and noindex are each called out", () => {
  const result = metaTags({ description: "x".repeat(170), url: "/shoes", robots: "noindex, follow" });
  assert.ok(has(result, "error", /^Add a title\.$/));
  assert.ok(has(result, "warn", /description is 170 characters\. Over 160/));
  assert.ok(has(result, "error", /canonical URL must be a full address/));
  assert.ok(has(result, "warn", /noindex keeps this page out of Google/));
  assert.ok(has(result, "info", /Add a share image/));
  assert.match(result.code, /twitter:card" content="summary"/);
  assert.doesNotMatch(result.code, /twitter:site/);
});

test("meta tags: markup typed into a field comes out as text", () => {
  const result = metaTags({ title: XSS, description: XSS, url: XSS, image: XSS });
  assert.doesNotMatch(result.code, /<img|<script/);
  assert.match(result.code, /<title>&quot;&gt;&lt;img src=x onerror=alert\(1\)&gt;/);
});

test("SERP preview: a title wider than Google shows is warned about, and the widths are reported", () => {
  const measure = (text) => text.length * 10;
  const long = serpPreview(
    { title: "a".repeat(70), description: "b".repeat(50), url: "https://shop.example/" },
    measure
  );
  assert.ok(has(long, "warn", /title is about 700px wide/));
  assert.equal(long.preview.kind, "serp");
  assert.match(long.preview.measurements[0].value, /^70 characters · ~700px of \d+px$/);
  const empty = serpPreview({}, measure);
  assert.ok(has(empty, "error", /^Add a title\.$/));
  assert.ok(has(empty, "warn", /Google picks text from the page itself/));
  assert.ok(has(serpPreview({ title: "Shoes", url: "shop.example" }, measure), "error", /page URL must be a full/));
});

test("Open Graph: a full card lists og and twitter tags, and a missing image or alt text is noted", () => {
  const full = openGraph({
    title: "Trail shoes",
    description: "Waterproof",
    url: "https://shop.example/shoes",
    image: "https://shop.example/shoes.jpg",
    imageAlt: "A muddy shoe",
    twitterSite: "shop",
    locale: "en_GB"
  });
  assert.match(full.code, /<meta property="og:image:alt" content="A muddy shoe" \/>/);
  assert.match(full.code, /<meta property="og:locale" content="en_GB" \/>/);
  assert.match(full.code, /<meta name="twitter:site" content="@shop" \/>/);
  assert.equal(full.preview.large, true);
  assert.deepEqual(texts(full, "error"), []);
  const bare = openGraph({ title: "t".repeat(75) });
  assert.ok(has(bare, "warn", /title is 75 characters/));
  assert.ok(has(bare, "warn", /Add an image/));
  assert.ok(has(bare, "warn", /Add og:url/));
  assert.ok(has(openGraph({ title: "x", image: "https://shop.example/a.jpg" }), "info", /image alt text/));
  assert.doesNotMatch(openGraph({ title: XSS, description: XSS, imageAlt: XSS, image: XSS }).code, /<img|<script/);
});

test("FAQ text: a line ending in ? starts a question and the lines after it become its answer", () => {
  assert.deepEqual(parseFaq("Do you ship?\nYes, worldwide.\nIn 3 days.\n\nCan I return?\nWithin 60 days."), [
    { q: "Do you ship?", a: "Yes, worldwide. In 3 days." },
    { q: "Can I return?", a: "Within 60 days." }
  ]);
  assert.deepEqual(parseFaq("Opening hours\n9 to 5"), [{ q: "Opening hours", a: "9 to 5" }]);
  assert.deepEqual(parseFaq(""), []);
});

test("schema: an organization becomes JSON-LD with its profiles, and a missing name or bad profile is an error", () => {
  const result = schemaMarkup({
    schemaType: "Organization",
    name: "Ridgeline",
    url: "https://ridgeline.example/",
    sameAs: "https://x.com/ridgeline\nridgeline-on-insta"
  });
  const json = JSON.parse(result.code.replace(/^<script[^>]*>\n|\n<\/script>$/g, ""));
  assert.equal(json["@context"], "https://schema.org");
  assert.equal(json["@type"], "Organization");
  assert.deepEqual(json.sameAs, ["https://x.com/ridgeline"]);
  assert.equal(result.filename, "organization-schema.html");
  assert.ok(has(result, "error", /Profile link “ridgeline-on-insta” must be a full URL/));
  assert.ok(has(schemaMarkup({ schemaType: "Organization" }), "error", /Organization needs a name/));
});

test("schema: a product needs a plain-number price, and a FAQ page turns each question into a Question", () => {
  const product = schemaMarkup({ schemaType: "Product", name: "Shoe", price: "$49", currency: "eur" });
  assert.ok(has(product, "error", /plain number, like 49\.00/));
  assert.match(product.code, /"priceCurrency": "EUR"/);
  assert.ok(has(schemaMarkup({ schemaType: "Product", name: "Shoe" }), "error", /need a price/));
  const faq = schemaMarkup({ schemaType: "FAQPage", faq: "Do you ship?\nYes.\nCan I return?" });
  assert.match(faq.code, /"@type": "Question",\s+"name": "Do you ship\?"/);
  assert.ok(has(faq, "error", /“Can I return\?” has no answer/));
  assert.ok(has(schemaMarkup({ schemaType: "Article", name: "News", datePublished: "soon" }), "error", /not a date/));
});

test("schema: text that closes the script tag is escaped so the JSON-LD can't end early", () => {
  const result = schemaMarkup({ schemaType: "Organization", name: `Shop</script><script>alert(1)</script>` });
  assert.equal(result.code.match(/<\/script>/g).length, 1);
  assert.match(result.code, /Shop\\u003c\/script>\\u003cscript>/);
});

test("robots.txt: allow and disallow rules, AI bot blocks and the sitemap are written, and bad paths are flagged", () => {
  const result = robotsTxt({
    allow: "/public",
    disallow: "/admin\ncart",
    sitemaps: "https://shop.example/sitemap.xml",
    aiTraining: "block"
  });
  assert.match(result.code, /^User-agent: \*\nAllow: \/public\nDisallow: \/admin\nDisallow: \/cart\n\n/);
  assert.match(result.code, /User-agent: GPTBot\n[\s\S]*User-agent: Bytespider\nDisallow: \/\n/);
  assert.doesNotMatch(result.code, /OAI-SearchBot/);
  assert.match(result.code, /\n\nSitemap: https:\/\/shop\.example\/sitemap\.xml\n$/);
  assert.ok(has(result, "warn", /“cart” was written as “\/cart”/));
  const closed = robotsTxt({ access: "block", aiSearch: "block", disallow: "/assets/app.js" });
  assert.match(closed.code, /^User-agent: \*\nDisallow: \/\n/);
  assert.ok(has(closed, "error", /blocks every search engine/));
  assert.ok(has(closed, "warn", /keep your pages out of ChatGPT/));
  assert.ok(has(robotsTxt({}), "info", /Add your sitemap URL/));
  assert.match(robotsTxt({}).code, /^User-agent: \*\nDisallow:\n$/);
});

test("llms.txt: the name is the only H1, the summary a quote, and links are grouped under their sections", () => {
  const result = llmsTxt({
    siteName: "Ridgeline",
    summary: "Trail shoes\n for wet ground.",
    links: "Sizing | https://ridgeline.example/sizing | How to measure\n## Policies\nReturns | /returns"
  });
  assert.equal(
    result.code,
    "# Ridgeline\n\n> Trail shoes for wet ground.\n\n## Docs\n\n- [Sizing](https://ridgeline.example/sizing): How to measure\n"
  );
  assert.ok(has(result, "error", /“Returns” needs a full URL/));
  const empty = llmsTxt({});
  assert.match(empty.code, /^# Your site\n$/);
  assert.ok(has(empty, "error", /Add the site name/));
  assert.ok(has(empty, "warn", /Add the pages that matter most/));
});

test("Open Graph: a relative image is previewed against the page URL and a value that isn't an address is not loaded", () => {
  const relative = openGraph({ title: "x", url: "https://site.example/blog/post", image: "/relative.png" });
  assert.equal(relative.preview.image, "https://site.example/relative.png");
  assert.ok(
    has(
      relative,
      "error",
      /“\/relative\.png” is relative\. Apps need the full address: https:\/\/site\.example\/relative\.png/
    )
  );
  assert.match(renderOutput(relative), /data-src="https:\/\/site\.example\/relative\.png"/);
  for (const values of [
    { url: "https://site.example/", image: "not a url" },
    { url: "https://site.example/", image: "javascript:alert(1)" },
    { url: "", image: "/relative.png" }
  ]) {
    const bad = openGraph({ title: "x", ...values });
    assert.equal(bad.preview.image, "", values.image);
    assert.ok(has(bad, "error", /image URL must be a full address/), values.image);
    const html = renderOutput(bad);
    assert.doesNotMatch(html, /data-src/, values.image);
    assert.match(html, /Image URL isn’t a web address/, values.image);
  }
  assert.doesNotMatch(renderOutput(openGraph({ title: "x" })), /data-src|isn’t a web address/);
});

test("hreflang quotes codes exactly as typed, rewrites the case of valid ones and leaves invalid ones out", () => {
  const result = hreflang({
    entries:
      "english-version | https://site.example/\nen_gb | https://site.example/uk/\nEN-uk | https://site.example/x/\nZZ-us | https://a.example/"
  });
  assert.ok(has(result, "error", /^“english-version” is not a valid language code/));
  assert.ok(has(result, "error", /^“EN-uk” should be en-GB/));
  assert.ok(has(result, "error", /^“ZZ-us”: “ZZ” isn’t an ISO 639-1 language code/));
  assert.doesNotMatch(texts(result).join("\n"), /VERSION/);
  assert.equal(result.code, '<link rel="alternate" hreflang="en-GB" href="https://site.example/uk/" />');
  assert.ok(has(result, "warn", /^3 language versions left out/));
});

test("hreflang never writes a tag with a bad code or an empty address, in any format", () => {
  for (const format of ["html", "header", "sitemap"]) {
    const mixed = hreflang({
      entries: "english | https://site.example/\nen-gb\nde | https://site.example/de/",
      format
    });
    assert.doesNotMatch(mixed.code, /english|en-GB|href=""|<>/, format);
    assert.match(mixed.code, /https:\/\/site\.example\/de\//, format);
    assert.ok(has(mixed, "warn", /^2 language versions left out/), format);
    assert.equal(hreflang({ entries: "english | https://site.example/", format }).code, "", format);
  }
  assert.ok(has(hreflang({ entries: "en-gb" }), "warn", /^1 language version left out/));
});

test("a file built from lines that were all rejected cannot be copied or downloaded", () => {
  for (const output of [
    disavow({ entries: "not a domain" }),
    disavow({ entries: "not a domain", note: "cleanup" }),
    redirects({ rules: "old new", platform: "apache" }),
    redirects({ rules: "old new", platform: "vercel" })
  ]) {
    assert.equal(output.unusable, true);
    assert.doesNotMatch(renderOutput(output), /data-(copy|download="[^"]*")>/);
  }
  assert.equal(disavow({ entries: "spam.example" }).unusable, undefined);
  assert.equal(disavow({ entries: "" }).unusable, undefined);
});

test("counts in tool notes read as one line or several, never as line(s)", () => {
  assert.ok(has(redirects({ rules: "old /new\n/a /b" }), "warn", /^Left out 1 line with errors/));
  assert.ok(has(redirects({ rules: "old /new\nolder /newer" }), "warn", /^Left out 2 lines with errors/));
  const once = sitemapXml({ urls: "https://site.example/\nhttps://site.example/" });
  assert.ok(has(once, "warn", /^Removed 1 duplicate URL\./));
});

test("every note keeps its text in one element, so a clipped quote stays inside its sentence", () => {
  const html = renderOutput(robotsTxt({ sitemaps: `not-a-url-${"x".repeat(80)}` }));
  const notes = [...html.matchAll(/<li class="note-\w+"><span class="note-tag">[^<]*<\/span>(.*?)<\/li>/g)];
  assert.match(html, /class="note-clip"/);
  assert.ok(notes.length > 1);
  for (const [, body] of notes) assert.match(body, /^<span class="note-text">.*<\/span>$/);
});

test("the schema example fills in the chosen type and keeps every choice", () => {
  const tool = FREE_TOOLS.find((item) => item.slug === "schema");
  for (const { value } of tool.fields[0].options) {
    const values = exampleValues(tool, { ...defaultValues(tool), schemaType: value, eventMode: "online" });
    assert.equal(values.schemaType, value);
    assert.equal(values.eventMode, "online");
    const errors = tool.generate(values).notes.filter((note) => note.level === "error");
    assert.deepEqual(errors, [], value);
  }
});

test("the robots.txt tester says in words when no group or rule applies", () => {
  const result = robotsTest({ robots: "Sitemap: https://site.example/sitemap.xml", userAgent: "Googlebot", path: "/" });
  assert.deepEqual(
    result.preview.details.map((detail) => detail.value),
    ["No group applies", "No rule matched"]
  );
  const html = renderOutput(result);
  assert.match(html, /<dd>No group applies<\/dd>/);
  assert.match(html, /<dd>No rule matched<\/dd>/);
  assert.doesNotMatch(html, /None/);
  const matched = renderOutput(robotsTest({ robots: "User-agent: *\nDisallow: /a", path: "/a" }));
  assert.match(matched, /<dd><code>User-agent: \*<\/code><\/dd>/);
});

test("hreflang codes are normalized to language-Script-REGION form", () => {
  assert.equal(normalizeHreflang("EN_gb"), "en-GB");
  assert.equal(normalizeHreflang("zh-hant-tw"), "zh-Hant-TW");
  assert.equal(normalizeHreflang("X_Default"), "x-default");
  assert.equal(normalizeHreflang(" es-419 "), "es-419");
});

test("sitemap: duplicate URLs are dropped, a relative URL or a second host is an error, and lastmod is added", () => {
  const result = sitemapXml({
    urls: "https://shop.example/\nhttps://shop.example/\nhttps://shop.example/a?x=1&y=2",
    lastmod: "2026-12-01"
  });
  assert.ok(has(result, "warn", /Removed 1 duplicate/));
  assert.equal(result.code.match(/<url>/g).length, 2);
  assert.match(result.code, /<loc>https:\/\/shop\.example\/a\?x=1&amp;y=2<\/loc>\n {4}<lastmod>2026-12-01<\/lastmod>/);
  assert.deepEqual(texts(result, "error"), []);
  const mixed = sitemapXml({ urls: "/about\nhttps://a.example/\nhttps://b.example/", lastmod: "someday" });
  assert.ok(has(mixed, "error", /“\/about” must be a full URL/));
  assert.ok(has(mixed, "error", /URLs come from 2 hosts/));
  assert.ok(has(mixed, "error", /last-modified date must look like/));
});

test("sitemap: unsafe characters in an address are percent-encoded and XML-escaped, and lines that are not full URLs are left out and counted", () => {
  const result = sitemapXml({
    urls: "https://example.com/a page with spaces\nnot-a-url\nhttps://example.com/x{y}?q=a b&r='s'\nalso wrong"
  });
  assert.match(result.code, /<loc>https:\/\/example\.com\/a%20page%20with%20spaces<\/loc>/);
  assert.match(result.code, /<loc>https:\/\/example\.com\/x%7By%7D\?q=a%20b&amp;r=%27s%27<\/loc>/);
  assert.doesNotMatch(result.code, /not-a-url|also wrong|<loc>[^<]* [^<]*<\/loc>/);
  assert.equal(result.code.match(/<url>/g).length, 2);
  assert.ok(has(result, "warn", /^2 lines skipped\./));
  assert.ok(has(result, "error", /“not-a-url” must be a full URL, so it was left out/));
  assert.ok(has(result, "warn", /2 URLs have spaces or other unsafe characters, so they are percent-encoded/));
  const html = renderOutput(sitemapXml({ urls: "not-a-url\nalso wrong" }));
  assert.match(html, /data-copy disabled>Copy</);
  assert.match(html, /data-download="sitemap\.xml" disabled>Download</);
  assert.doesNotMatch(html, /Waiting for input/);
  assert.doesNotMatch(renderOutput(result), /disabled>Download</);
});

test("a search preview cuts a long title with no spaces by width and ends it with an ellipsis", () => {
  const title = `https://${"a".repeat(705)}`;
  const cut = truncateToWidth(title, SERP_LIMITS.titlePx, SERP_LIMITS.titleFont);
  assert.ok(cut.truncated);
  assert.match(cut.text, /^https:\/\/a{30,}\.\.\.$/);
  assert.ok(estimateTextWidth(cut.text, SERP_LIMITS.titleFont) <= SERP_LIMITS.titlePx);
  const words = truncateToWidth(
    "Trail Running Shoes for Wet Ground | Ridgeline extra words that go far beyond the limit here",
    SERP_LIMITS.titlePx,
    SERP_LIMITS.titleFont
  );
  assert.match(words.text, /^Trail Running Shoes .* \.\.\.$/);
  const html = renderOutput(serpPreview({ title }));
  assert.doesNotMatch(html, /https:\/\/ \.\.\./);
  assert.match(html, /<p class="serp-title">https:\/\/a{30,}\.\.\.<\/p>/);
});

test("UTM links: parameters are lowercased, spaces joined, existing tags replaced, and the required three asked for", () => {
  const result = utmLink({
    url: "https://shop.example/sale?utm_source=old",
    source: "Newsletter",
    medium: "email",
    campaign: "Winter Sale"
  });
  assert.equal(
    result.code,
    "https://shop.example/sale?utm_source=newsletter&utm_medium=email&utm_campaign=winter-sale"
  );
  assert.ok(has(result, "warn", /already had utm_source/));
  assert.equal(
    utmLink({ url: "https://shop.example/", source: "a b", medium: "m", campaign: "c", spaces: "underscore" }).code,
    "https://shop.example/?utm_source=a_b&utm_medium=m&utm_campaign=c"
  );
  const missing = utmLink({ url: "https://shop.example/", source: "x" });
  assert.ok(has(missing, "error", /Add the medium/));
  assert.ok(has(missing, "error", /Add the campaign/));
  const relative = utmLink({ url: "/sale", source: "x" });
  assert.equal(relative.code, "");
  assert.ok(has(relative, "error", /full page address/));
});

test("word counter: words, sentences, paragraphs and reading time are counted", () => {
  const result = wordCount({ text: "Shoes grip well. They dry fast!\n\nReturns are free." });
  const rows = Object.fromEntries(result.preview.rows.map((row) => [row.label, row.value]));
  assert.equal(rows.Words, "9");
  assert.equal(rows.Sentences, "3");
  assert.equal(rows.Paragraphs, "2");
  assert.equal(rows["Reading time"], "under 1 min");
  assert.ok(has(result, "info", /under about 300 words/));
});

test("keyword density: repeated phrases are ranked, the target is counted, and stuffing is warned about", () => {
  const filler = Array.from({ length: 70 }, (_, index) => `word${index}`).join(" ");
  const result = keywordDensity({
    text: `trail shoes for trail running. Trail shoes grip. The best trail shoes. ${filler}`,
    keyword: "Trail Shoes"
  });
  const [single, pairs] = result.preview.tables;
  assert.deepEqual(single.rows[0], { phrase: "trail", count: 4, density: "4.9%" });
  assert.equal(pairs.rows[0].phrase, "trail shoes");
  assert.equal(result.preview.summary, "“trail shoes” appears 3 times (7.3% of 82 words).");
  assert.ok(has(result, "warn", /The keyword makes up 7\.3% of the text/));
  assert.ok(has(keywordDensity({ text: "shoes", keyword: "boots" }), "warn", /The keyword never appears/));
  assert.ok(has(keywordDensity({ text: "" }), "info", /Paste the text of a page/));
});

test("keyword density names a long keyword once, cut to 60 characters, and does not judge a short text as stuffed", () => {
  const keyword = `https://${"a".repeat(700)}`;
  const result = keywordDensity({ text: `${keyword} one two three four five six seven eight nine ten`, keyword });
  assert.equal(
    result.preview.summary,
    `“https://${"a".repeat(21)}…${"a".repeat(30)}” appears 1 time (16.7% of 12 words).`
  );
  const echoed = [result.preview.summary, ...texts(result)].join(" ").match(/https:\/\/a+/g);
  assert.equal(echoed.length, 1);
  assert.ok(!has(result, "warn", /stuffed/));
  assert.ok(has(result, "info", /The text has 12 words\. Density is only judged from 80 words up/));
});

test("disavow: domains are normalized and deduplicated, URLs kept, and junk lines refused", () => {
  const result = disavow({
    entries: "domain:WWW.Spam.example\nspam.example\nhttps://bad.example/page\nnot a link",
    note: "Paid links\nfrom 2024"
  });
  assert.equal(result.code, "# Paid links from 2024\ndomain:spam.example\nhttps://bad.example/page\n");
  assert.ok(has(result, "error", /“not a link” is not a URL or domain/));
  assert.equal(disavow({ entries: "https://www.bad.example/page", mode: "domain" }).code, "domain:bad.example\n");
});

test("every tool's rendered result shows markup typed into any field as text, never as live HTML", () => {
  const live = { url: XSS, finalUrl: XSS, status: 200, chain: [], headers: { "content-type": XSS, server: XSS } };
  for (const tool of FREE_TOOLS.filter((item) => item.generate)) {
    const values = Object.fromEntries(Object.keys(defaultValues(tool)).map((name) => [name, XSS]));
    const html = renderOutput(tool.generate(values, undefined, tool.live ? live : undefined));
    assert.doesNotMatch(html, /<img|<script/i, tool.slug);
  }
});

const CHOICES_ONLY = new Set(["robots-txt"]);

const blankValues = (tool) =>
  Object.fromEntries(
    tool.fields.map((field) => [
      field.name,
      field.type === "select" ? field.options[0].value : typeof field.value === "boolean" ? field.value : ""
    ])
  );

test("a tool with nothing typed in shows a neutral prompt, never a pass, and offers nothing to copy or download", () => {
  for (const tool of FREE_TOOLS.filter((item) => item.generate && !item.live && !CHOICES_ONLY.has(item.slug))) {
    const html = renderOutput(tool.generate(blankValues(tool)));
    const status = /<p class="tool-status[^"]*">([^<]*)<\/p>/.exec(html)[1];
    assert.doesNotMatch(status, /Ready to use|Checked/, tool.slug);
    assert.doesNotMatch(html, /No problems found|verdict-ok/, tool.slug);
    if (status === "Waiting for input") {
      assert.match(html, /<p class="tool-status is-waiting">/, tool.slug);
      assert.doesNotMatch(html, /data-(copy|download)(="[^"]*")?>/, tool.slug);
    }
  }
  for (const slug of ["word-counter", "sitemap-generator", "redirects", "keyword-density", "disavow", "hreflang"]) {
    const tool = FREE_TOOLS.find((item) => item.slug === slug);
    const html = renderOutput(tool.generate(blankValues(tool)));
    assert.match(html, /<p class="tool-status is-waiting">Waiting for input<\/p>/, slug);
    assert.match(html, /class="note-info"/, slug);
  }
  for (const empty of [sitemapXml({ urls: "" }), redirects({ rules: "" }), disavow({ entries: "" })])
    assert.doesNotMatch(renderOutput(empty), /data-copy|data-download|data-code/);
});

test("once something is typed in, the generators drop the waiting prompt and turn Download back on", () => {
  const html = renderOutput(sitemapXml({ urls: "https://ridgeline.example/" }));
  assert.match(html, /<p class="tool-status">Ready to use<\/p>/);
  assert.match(html, /data-download="sitemap\.xml">Download</);
  assert.match(renderOutput(wordCount({ text: "Two words." })), /<p class="tool-status">Ready to use<\/p>/);
});

test("meta tags and Open Graph leave a flagged address out of the code", () => {
  const values = { title: "Trail shoes", url: "notaurl", image: "also bad", imageAlt: "A shoe" };
  for (const result of [metaTags(values), openGraph(values)]) {
    assert.doesNotMatch(result.code, /notaurl|also bad|rel="canonical"|og:url|og:image|twitter:image/);
    assert.ok(has(result, "error", /image URL must be a full address/));
    assert.ok(has(result, "error", /(page|canonical) URL must be a full address/));
  }
  assert.match(metaTags(values).code, /<meta name="twitter:card" content="summary" \/>/);
  assert.doesNotMatch(
    openGraph({ title: "x", url: "https://site.example/a", image: "/relative.png" }).code,
    /og:image|twitter:image/
  );
});

test("schema leaves a flagged address or currency out of the JSON-LD", () => {
  const article = schemaMarkup({
    schemaType: "Article",
    name: "Head",
    url: "notaurl",
    image: "also bad",
    author: "Sam",
    authorUrl: "sam-page"
  });
  assert.doesNotMatch(article.code, /notaurl|also bad|sam-page/);
  assert.ok(has(article, "error", /author URL must be a full address/));
  const person = schemaMarkup({ schemaType: "Person", name: "Sam", sameAs: "insta\nhttps://social.example/sam" });
  assert.doesNotMatch(person.code, /"insta"/);
  assert.match(person.code, /https:\/\/social\.example\/sam/);
  const crumbs = schemaMarkup({ schemaType: "BreadcrumbList", breadcrumbs: "Home | /home\nShoes" });
  assert.doesNotMatch(crumbs.code, /\/home/);
  const product = schemaMarkup({ schemaType: "Product", name: "Shoe", price: "49", currency: "dollars" });
  assert.doesNotMatch(product.code, /DOLLARS|priceCurrency/);
  const site = schemaMarkup({ schemaType: "WebSite", name: "A", url: "notaurl" });
  assert.equal(texts(site, "error").length, 1);
});

test("robots.txt leaves a flagged sitemap line out of the file", () => {
  const result = robotsTxt({ sitemaps: "/sitemap.xml\nhttps://site.example/sitemap.xml" });
  assert.deepEqual(result.code.match(/^Sitemap: .*$/gm), ["Sitemap: https://site.example/sitemap.xml"]);
  assert.ok(has(result, "error", /“\/sitemap\.xml” must be a full URL/));
  assert.doesNotMatch(robotsTxt({ sitemaps: "/sitemap.xml" }).code, /Sitemap:/);
});

test("llms.txt leaves lines it flags out of the file and says how many", () => {
  const result = llmsTxt({
    siteName: "A",
    summary: "B",
    links: [
      "## Pages",
      "Home | https://site.example/",
      "Returns | /returns",
      "Pricing | example.com/pricing",
      "## Broken",
      "Bad | not a url",
      "[Run](javascript:alert(1))"
    ].join("\n")
  });
  assert.equal(result.code, "# A\n\n> B\n\n## Pages\n\n- [Home](https://site.example/)\n");
  assert.equal(texts(result, "error").length, 4);
  assert.ok(has(result, "warn", /^Left out 4 lines with errors/));
  const none = llmsTxt({ siteName: "A", links: "Returns | /returns" });
  assert.equal(none.code, "# A\n");
  assert.ok(has(none, "warn", /Add the pages that matter most/));
});

test("redirects: a bad line gets one message", () => {
  const result = redirects({ rules: "/has space/ /y\nbadline\nold new\n/ok /fine" });
  assert.equal(texts(result, "error").length, 3);
  assert.ok(has(result, "error", /“badline” has no destination/));
  assert.ok(has(result, "error", /has extra text: “\/y”/));
  assert.ok(has(result, "warn", /^Left out 3 lines/));
});

test("an empty robots.txt tester only asks for the file", () => {
  const empty = robotsTest({ robots: "", userAgent: "Googlebot", path: "/" });
  assert.deepEqual(
    empty.notes.map((note) => note.text),
    ["Paste your robots.txt to test it."]
  );
  assert.doesNotMatch(renderOutput(empty), /everything is allowed/);
});

test("the link builder's output is labelled as the tagged link, not a second Result", () => {
  const html = renderOutput(utmLink({ url: "https://shop.example/", source: "a", medium: "b", campaign: "c" }));
  assert.match(html, /<span>Tagged link<\/span>/);
  assert.doesNotMatch(html, /<span>Result<\/span>/);
});

test("hreflang names an unknown language code once", () => {
  const notes = hreflang({ entries: "zz | https://example.com/\nen-ZZ | https://example.com/uk/" }).notes;
  const texts = notes.map((note) => note.text);
  assert.ok(texts.includes(`“zz” isn’t an ISO 639-1 language code. Use codes like en or en-GB.`));
  assert.ok(texts.includes(`“en-ZZ”: “ZZ” isn’t an ISO 3166-1 country code. Use codes like en or en-GB.`));
});
