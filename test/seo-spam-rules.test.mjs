import assert from "node:assert/strict";
import test from "node:test";
import { cloakView, seoSpamFindings, spamFacts, spamTerms } from "../shared/seo-spam-rules.js";

const BASE = "https://bakery.example/";
const filler = "Fresh sourdough bread baked every morning with organic flour and slow fermentation. ".repeat(20);

const page = (path, html, extra = {}) => ({
  url: `https://bakery.example${path}`,
  status: 200,
  rendered: { title: "Bakery Example, sourdough and pastries", description: "Fresh bread daily", h1s: ["Our bakery"] },
  static: { hygiene: { spam: spamFacts(html, `https://bakery.example${path}`) } },
  ...extra
});

const titles = (findings) => findings.map((finding) => finding.title);

test("hidden outbound links with pharma anchors are flagged as a hack", () => {
  const html = `<html lang="en"><body><p>${filler}</p>
    <div style="position:absolute; left:-9999px"><a href="https://pills.example/buy-viagra">buy viagra online</a>
    <a href="https://pills.example/cialis">cheap cialis</a></div>
    <a href="/menu">Menu</a></body></html>`;
  const facts = spamFacts(html, BASE);
  assert.equal(facts.hiddenLinkCount, 2);
  assert.ok(facts.hiddenSpam.pharma);
  const findings = seoSpamFindings({ pages: [page("/", html)] });
  assert.ok(titles(findings).includes("Hidden links to spam sites, a sign the site was hacked"));
  assert.equal(findings[0].severity, "critical");
});

test("hidden links without spam words are a warning, and visible links or own links are ignored", () => {
  const hidden = ["a", "b", "c"].map((name) => `<a href="https://${name}.example/">${name} partner</a>`).join("");
  const html = `<body><div style="display: none;">${hidden}</div><nav style="display:none"><a href="https://facebook.com/bakery">Facebook</a></nav><div hidden><a href="https://menu.example/">menu</a></div><span style="display:none"><a href="/own">own</a></span>
    <a href="https://visible.example/">visible</a><p>${filler}</p></body>`;
  const facts = spamFacts(html, BASE);
  assert.equal(facts.hiddenLinkCount, 3);
  const findings = seoSpamFindings({ pages: [page("/", html)] });
  assert.deepEqual(titles(findings), ["Pages carry outbound links hidden from visitors"]);
  assert.equal(findings[0].severity, "warning");
});

test("injected casino text is critical on a bakery, but not on a casino review site", () => {
  const html = `<html lang="en"><head><title>Bakery</title></head><body><p>${filler}</p>
    <p>Situs slot gacor terpercaya, daftar slot online maxwin hari ini, judi online.</p></body></html>`;
  assert.deepEqual(Object.keys(spamTerms("slot gacor maxwin")), ["gambling"]);
  const bakery = seoSpamFindings({ pages: [page("/blog/rye", html)] });
  assert.ok(titles(bakery).includes("Pages carry injected pharma, casino or loan spam"));
  const casino = seoSpamFindings({
    pages: [{ ...page("/", html), rendered: { title: "Best online casino reviews and slots" } }]
  });
  assert.ok(!titles(casino).includes("Pages carry injected pharma, casino or loan spam"));
});

test("a single passing mention is not enough to call a page hacked", () => {
  const html = `<body><p>${filler}</p><p>Our neighbour runs an online pharmacy.</p></body>`;
  assert.equal(seoSpamFindings({ pages: [page("/", html)] }).length, 0);
});

test("Japanese text in an English page is the Japanese keyword hack", () => {
  const japanese = "ブランドコピー財布激安通販専門店です。ルイヴィトンのバッグを格安で販売しています。".repeat(10);
  const html = `<html lang="en"><body><p>${japanese}</p><p>Bread</p></body></html>`;
  assert.equal(spamFacts(html, BASE).japanese, true);
  assert.equal(spamFacts(html.replace('lang="en"', 'lang="ja"'), BASE).japanese, false);
  assert.ok(
    titles(seoSpamFindings({ pages: [page("/", html)] })).includes(
      "Japanese text injected into pages in another language"
    )
  );
});

test("spam addresses in the sitemap are flagged", () => {
  const findings = seoSpamFindings({
    pages: [page("/", `<body>${filler}</body>`)],
    inventoryUrls: [
      "https://bakery.example/bread",
      "https://bakery.example/?p=buy-cheap-cialis-online",
      { url: "https://bakery.example/slot-gacor-maxwin/" }
    ]
  });
  const sitemap = findings.find((finding) => finding.title === "The sitemap lists spam pages");
  assert.ok(sitemap);
  assert.match(sitemap.evidence, /^2 addresses/);
});

const view = (html, extra = {}) =>
  cloakView({ status: 200, url: "https://bakery.example/", contentType: "text/html", body: html, ...extra });

test("spam shown only to Googlebot is critical cloaking", () => {
  const browser = view(`<title>Bakery</title><body>${filler}</body>`);
  const googlebot = view(`<title>Bakery</title><body>${filler} buy viagra, cheap cialis, tramadol</body>`);
  const findings = seoSpamFindings({
    pages: [page("/", `<body>${filler}</body>`)],
    probes: { cloak: [{ url: "https://bakery.example/", browser, googlebot, fromGoogle: browser }] }
  });
  const cloak = findings.find((finding) => finding.title === "Googlebot is shown spam that visitors never see");
  assert.equal(cloak?.severity, "critical");
});

test("a completely different page for Googlebot is a cloaking warning", () => {
  const browser = view(`<title>Bakery</title><body>${filler}</body>`);
  const other =
    "Industrial pumps valves hydraulic compressors pipelines engineering supplies warehouse logistics. ".repeat(15);
  const googlebot = view(`<title>Pump supplies</title><body>${other}</body>`);
  const findings = seoSpamFindings({
    pages: [page("/", `<body>${filler}</body>`)],
    probes: { cloak: [{ url: "https://bakery.example/", browser, googlebot, fromGoogle: browser }] }
  });
  assert.equal(
    findings.find((finding) => finding.title === "Googlebot gets a different page from visitors")?.severity,
    "warning"
  );
});

test("a visitor from Google sent off-site is a sneaky redirect; blocked Googlebot is not cloaking", () => {
  const browser = view(`<title>Bakery</title><body>${filler}</body>`);
  const fromGoogle = view("<title>Win</title><body>casino</body>", { url: "https://spam.example/landing" });
  const blocked = view("<title>Access denied</title><body>Forbidden</body>", { status: 403 });
  const findings = seoSpamFindings({
    pages: [page("/", `<body>${filler}</body>`)],
    probes: { cloak: [{ url: "https://bakery.example/", browser, googlebot: blocked, fromGoogle }] }
  });
  assert.deepEqual(titles(findings), ["Visitors from Google are redirected to another site"]);
  assert.match(findings[0].evidence, /spam\.example/);
});

test("a clean site raises nothing", () => {
  const html = `<html lang="en"><body><p>${filler}</p><a href="https://flour.example/">Our flour supplier</a></body></html>`;
  const browser = view(`<title>Bakery</title><body>${filler}</body>`);
  assert.deepEqual(
    seoSpamFindings({
      pages: [page("/", html)],
      inventoryUrls: ["https://bakery.example/bread"],
      probes: { cloak: [{ url: "https://bakery.example/", browser, googlebot: browser, fromGoogle: browser }] }
    }),
    []
  );
});
