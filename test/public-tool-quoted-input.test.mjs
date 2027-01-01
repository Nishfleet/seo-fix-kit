import { csvCells } from "../shared/free-tools/columns.js";
import assert from "node:assert/strict";
import test from "node:test";
import { words } from "../shared/words.js";
import { FREE_TOOLS, defaultValues, toolBySlug } from "../shared/free-tools/catalog.js";

const run = (slug, values) => {
  const tool = toolBySlug(slug);
  return tool.generate({ ...defaultValues(tool), ...values }, undefined, null);
};
const messages = (result) => [...result.notes.map((note) => note.text), result.preview?.summary ?? ""];

test("a closing quote is not counted as part of a word", () => {
  assert.deepEqual(words("‘trail’ 'road' the dogs' bones, don't, rock'n'roll, ’90s"), [
    "trail",
    "road",
    "the",
    "dogs",
    "bones",
    "don't",
    "rock'n'roll",
    "90s"
  ]);
});

test("keyword density counts a phrase whose words are quoted", () => {
  const result = run("keyword-density", {
    text: "Buy ‘trail’ shoes. Our 'trail' shoes last. Trail shoes win.",
    keyword: "trail shoes"
  });
  assert.match(result.preview.summary, /^“trail shoes” appears 3 times/);
  assert.deepEqual(
    result.preview.tables[0].rows.filter((row) => row.phrase.startsWith("trail")).map((row) => [row.phrase, row.count]),
    [["trail", 3]]
  );
});

test("word counting leaves the quote off the longest word", () => {
  const rows = run("word-counter", { text: "A ‘waterproofing’ test." }).preview.rows;
  assert.equal(rows.find((row) => row.label === "Longest word").value, "waterproofing");
});

const doubled = /““|””|“["'‘]|["'’]”/;

const LINE_TOOLS = [
  ["keyword-density", "keyword", "trail shoes"],
  ["llms-txt", "links", "https://example.com/a"],
  ["robots-txt", "sitemaps", "example.com/a"],
  ["robots-txt", "disallow", "a b"],
  ["hreflang", "entries", "https://example.com/a"],
  ["redirects", "rules", "https://example.com/a"],
  ["sitemap-generator", "urls", "example.com/a"],
  ["disavow", "entries", "not a domain"],
  ["schema", "sameAs", "example.com/a"]
];

for (const [slug, field, typed] of LINE_TOOLS)
  test(`${slug} messages about ${field} do not double the quote marks around a quoted value`, () => {
    for (const [open, close] of ["“”", '""', "‘’", "''"]) {
      const value = `${open}${typed}${close}`;
      assert.deepEqual(
        messages(run(slug, { [field]: value })).filter((text) => doubled.test(text)),
        [],
        value
      );
    }
    for (const [open, close] of ["“”", '""'])
      for (const value of [`${open}${typed}${close} | ‘Title’ — desc`, `Guide | ${open}${typed}${close}`])
        assert.deepEqual(
          messages(run(slug, { [field]: value })).filter((text) => doubled.test(text)),
          [],
          value
        );
  });

test("a message keeps the quote marks a value needs in its middle", () => {
  const [note] = run("sitemap-generator", { urls: 'the "best" shoes' }).notes;
  assert.match(note.text, /^“the "best" shoes” must be a full URL/);
  const [half] = run("sitemap-generator", { urls: '"><img src=x' }).notes;
  assert.match(half.text, /^“"><img src=x” must be a full URL/);
});

const PAIRS = ["“”", '""', "‘’", "''", "``"];
const bare = (value) => value;
const A = "https://example.com/a";
const B = "https://example.com/b";

const one = (value) => (q) => q(value);
const barred =
  (...rows) =>
  (q) =>
    rows.map((cells) => cells.map(q).join(" | ")).join("\n");
const each =
  (...values) =>
  (q) =>
    values.map(q).join("\n");

const FIELD_CASES = {
  "meta-tags": {
    title: one("Trail shoes for wet ground"),
    description: one("Grippy shoes, tested on wet hills."),
    url: one(A),
    image: one(`${A}.png`),
    siteName: one("Ridgeline"),
    twitterHandle: one("@brand")
  },
  "serp-preview": { title: one("Trail shoes"), description: one("Tested on wet hills."), url: one(A) },
  "open-graph": {
    title: one("Trail shoes"),
    description: one("Tested on wet hills."),
    url: one(A),
    image: one(`${A}.png`),
    imageAlt: one("A muddy shoe"),
    siteName: one("Ridgeline"),
    twitterSite: one("@brand"),
    locale: one("en_US")
  },
  schema: {
    name: one("Ridgeline Running"),
    url: one(A),
    image: one(`${A}.png`),
    description: one("Shoes fitted in store."),
    alternateName: one("Ridgeline"),
    email: one("hello@example.com"),
    phone: one("+1 503 555 0142"),
    priceRange: one("$$"),
    venue: one("The shop"),
    street: one("214 SE Water Ave"),
    city: one("Portland"),
    region: one("OR"),
    postalCode: one("97214"),
    country: one("US"),
    author: one("Sam Rivera"),
    authorUrl: one(B),
    publisher: one("Ridgeline Press"),
    datePublished: one("2026-09-14"),
    dateModified: one("not a date"),
    startDate: one("2027-05-08"),
    endDate: one("2027-05-09"),
    brand: one("Ridgeline"),
    sku: one("RL-1"),
    price: one("129.00"),
    currency: one("usd"),
    jobTitle: one("Shoe fitter"),
    appCategory: one("BusinessApplication"),
    operatingSystem: one("Web"),
    faq: each("Do you fit shoes?", "Yes, every pair."),
    breadcrumbs: barred(["Home", A], ["Shoes"]),
    sameAs: each(A, "example.com/profile")
  },
  "robots-txt": {
    disallow: (q) => `${q("/cart")}\nDisallow: ${q("/account")}\n${q("/a")}, ${q("/b")}`,
    allow: one("/cart/help"),
    customBlocked: (q) => `${q("BadBot")}\nUser-agent: ${q("OtherBot")}\n${q("OneBot")}, ${q("TwoBot")}`,
    sitemaps: (q) => `${q(A)}\nSitemap: ${q(B)}`
  },
  "robots-txt-tester": { path: one("/checkout/help") },
  "llms-txt": {
    siteName: one("Ridgeline Running"),
    summary: one("A running shoe shop."),
    details: one("We ship in the US only."),
    links: (q) => `## ${q("Shop")}\n${barred(["Road", A, "Grippy models"], ["Trail", "not a url"])(q)}`
  },
  hreflang: {
    entries: barred(["en-us", A], ["de", B], ["zz-zz", "not a url"]),
    xDefault: one(A)
  },
  redirects: { rules: (q) => `${q("/old")} ${q("/new")}\n${q("/sale /offers")}\n${q("nowhere")}` },
  "sitemap-generator": { urls: each(A, B, "example.com/c"), lastmod: one("2026-10-13") },
  "utm-builder": {
    url: one(A),
    source: (q) => `utm_source=${q("news")}`,
    medium: one("email"),
    campaign: one("autumn sale"),
    term: one("shoes"),
    content: one("top")
  },
  "keyword-density": { keyword: one("trail shoes") },
  disavow: {
    entries: (q) => `${q("spam.example")}\ndomain:${q("cheap.example")}\n${q(A)}\n${q("not a domain")}`,
    note: one("Paid links")
  }
};

const KEPT_AS_TYPED = ["robots-txt-tester robots", "word-counter text", "keyword-density text"];

const SCHEMA_VARIANTS = [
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
];

const variants = (slug) =>
  slug === "schema"
    ? SCHEMA_VARIANTS.map((schemaType) => ({ schemaType }))
    : slug === "hreflang"
      ? ["html", "header", "sitemap"].map((format) => ({ format }))
      : [{}];

test("every free tool field that takes typed text has a quoted input case", () => {
  const missing = FREE_TOOLS.filter((tool) => !tool.live).flatMap((tool) =>
    tool.fields
      .filter((field) => field.type !== "select")
      .map((field) => [tool.slug, field.name])
      .filter(([slug, name]) => !FIELD_CASES[slug]?.[name] && !KEPT_AS_TYPED.includes(`${slug} ${name}`))
  );
  assert.deepEqual(missing, []);
});

for (const [slug, fields] of Object.entries(FIELD_CASES))
  test(`${slug} reads a quoted value the same as a plain one`, () => {
    const typed = (q) => Object.fromEntries(Object.entries(fields).map(([name, make]) => [name, make(q)]));
    for (const variant of variants(slug)) {
      const plain = run(slug, { ...variant, ...typed(bare) });
      for (const [open, close] of PAIRS)
        assert.deepEqual(
          run(slug, { ...variant, ...typed((value) => `${open}${value}${close}`) }),
          plain,
          `${open}${close} ${JSON.stringify(variant)}`
        );
    }
  });

test("quotes inside a title, description or sentence are kept", () => {
  for (const value of [
    'The "best" shoes',
    "“Run” is the new “walk”",
    '"Trail" and "road"',
    "Sam's shoes",
    "The 5' 9\""
  ]) {
    const { preview } = run("serp-preview", { title: value, description: `We say ${value} here.` });
    assert.equal(preview.title, value);
    assert.equal(preview.description, `We say ${value} here.`);
  }
  assert.equal(run("serp-preview", { title: '“The "best" shoes”' }).preview.title, 'The "best" shoes');
  assert.equal(run("serp-preview", { title: "'Sam's shoes'" }).preview.title, "Sam's shoes");
  assert.match(
    run("schema", { schemaType: "FAQPage", faq: 'Is it "waterproof"?\nWe call it "wet ground" ready.' }).code,
    /"name": "Is it \\"waterproof\\"\?"[\s\S]*"text": "We call it \\"wet ground\\" ready\."/
  );
});

test("text pasted into the word counter is counted as typed", () => {
  const rows = run("word-counter", { text: '"Run."' }).preview.rows;
  assert.equal(rows.find((row) => row.label === "Characters").value, "6");
});

test("a comma separated row in curly quotes is read as cells, commas inside them kept", () => {
  assert.deepEqual(csvCells("“en-us”, “https://example.com/a,b”"), ["en-us", "https://example.com/a,b"]);
});

const BRACKETS = ["()", "[]", "<>"];
const BRACKETED_FIELDS = [
  ["robots-txt-tester", "path", "/checkout"],
  ["robots-txt-tester", "path", "https://example.com/checkout"],
  ["robots-txt", "disallow", "/checkout"],
  ["robots-txt", "disallow", "*.pdf"],
  ["robots-txt", "allow", "/checkout/help"],
  ["robots-txt", "sitemaps", A],
  ["robots-txt", "sitemaps", "example.com/sitemap.xml"],
  ["meta-tags", "url", A],
  ["meta-tags", "twitterHandle", "@brand"],
  ["open-graph", "image", `${A}.png`],
  ["open-graph", "locale", "en_US"],
  ["schema", "email", "Sam@Example.com"],
  ["schema", "currency", "usd"],
  ["schema", "country", "US"],
  ["hreflang", "entries", `de | ${A}`, (q) => `${q("de")} | ${q(A)}`],
  ["hreflang", "entries", `en-us | ${A}`, (q) => `${q("en-us")} | ${q(A)}`],
  ["hreflang", "xDefault", A],
  ["redirects", "rules", "/old /new", (q) => `${q("/old")} ${q("/new")}`],
  ["sitemap-generator", "urls", "example.com/c"],
  ["utm-builder", "url", A],
  ["disavow", "entries", "spam.example"],
  ["disavow", "entries", "domain:cheap.example", (q) => `domain:${q("cheap.example")}`]
];

for (const [slug, field, value, make = (q) => q(value)] of BRACKETED_FIELDS)
  test(`${slug} reads a bracketed ${field} of ${value} the same as a plain one`, () => {
    const extra = { schemaType: "LocalBusiness", price: "5", name: "Ridgeline", street: "1 Main St" };
    const values = (q) => ({ ...(slug === "schema" ? extra : {}), [field]: make(q) });
    for (const [open, close] of BRACKETS)
      assert.deepEqual(
        run(
          slug,
          values((typed) => `${open}${typed}${close}`)
        ),
        run(slug, values(bare)),
        `${open}${close}`
      );
  });

test("a bracketed path is blocked by the rule that blocks the path", () => {
  for (const path of ["</checkout>", "(/checkout)", "[/checkout]", '"[/checkout]"'])
    assert.match(
      run("robots-txt-tester", { robots: "User-agent: *\nDisallow: /checkout", path }).preview.headline,
      /^Blocked/,
      path
    );
});

test("brackets that are part of a title, description or note are kept", () => {
  for (const value of ["[Sale]", "(Beta) shoes", "<Button>", "[FAQ]", "(Node.js)", "(e.g.)", "(/old) and (/new)"]) {
    assert.equal(run("serp-preview", { title: value }).preview.title, value);
  }
  for (const typed of ["(https://example.com/a]", "[example.com>"])
    assert.equal(run("serp-preview", { title: typed }).preview.title, typed);
});
