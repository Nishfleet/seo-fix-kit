import assert from "node:assert/strict";
import test from "node:test";
import { analyzeLogs } from "../shared/log-file-analysis.js";
import { headMetadata, platformFindings, platformHostsIn, platformProbeTargets } from "../shared/platform-rules.js";
import { hreflangProbeTargets, siteRuleFindings } from "../shared/site-audit-rules.js";

const home = (extra = {}) => ({
  url: "https://acme.example/",
  finalUrl: "https://acme.example/",
  status: 200,
  rendered: { links: [], ...extra.rendered },
  static: { links: [], ...extra.static }
});
const titles = (findings) => findings.map((finding) => finding.title);

test("platform default hosts are found in the page and only flagged when they serve a copy", () => {
  const html =
    '<link href="https://acme-site.pages.dev/app.css"><script>Shopify.shop = "acme-store.myshopify.com";</script>';
  assert.deepEqual(platformHostsIn(html, "acme.example"), ["acme-site.pages.dev", "acme-store.myshopify.com"]);
  assert.deepEqual(platformProbeTargets(`${html} cdn.shopify.com`, "acme.example").length, 2);
  const probes = {
    platformHosts: [
      {
        host: "acme-site.pages.dev",
        status: 200,
        finalUrl: "https://acme-site.pages.dev/",
        canonical: "",
        title: "Acme"
      },
      { host: "acme-store.myshopify.com", status: 200, finalUrl: "https://acme.example/", canonical: "" },
      {
        host: "acme.netlify.app",
        status: 200,
        finalUrl: "https://acme.netlify.app/",
        canonical: "https://acme.example/"
      },
      { host: "acme.vercel.app", status: 200, finalUrl: "https://acme.vercel.app/", robotsNoindex: true }
    ]
  };
  probes.platformHosts.push({
    host: "someone-else.vercel.app",
    status: 200,
    finalUrl: "https://someone-else.vercel.app/",
    title: "Other project"
  });
  const findings = platformFindings({ pages: [home({ rendered: { title: "Acme" } })], probes });
  const duplicate = findings.find(
    (finding) => finding.title === "The platform's default address still serves a copy of the site"
  );
  assert.match(duplicate.evidence, /acme-site\.pages\.dev \(Cloudflare Pages\)/);
  assert.doesNotMatch(duplicate.evidence, /myshopify|netlify|vercel/);
});

test("AI crawlers that get metadata streamed into the body are flagged, with the Next.js fix", () => {
  const streamed = headMetadata(
    '<html><head><script src="/_next/static/chunks/main.js"></script></head><body><title>Acme</title><meta name="description" content="x"></body></html>'
  );
  assert.deepEqual(streamed.head, { title: false, description: false, canonical: false });
  assert.equal(streamed.body.title, true);
  assert.equal(streamed.nextjs, true);
  const normal = headMetadata("<html><head><title>Acme</title></head><body>Hi</body></html>");
  const findings = platformFindings({
    pages: [home()],
    probes: {
      aiHeads: [
        { agent: "GPTBot", status: 200, ...streamed },
        { agent: "ClaudeBot", status: 200, ...normal }
      ]
    }
  });
  assert.deepEqual(titles(findings), ["AI crawlers get the title and meta tags outside the head"]);
  assert.match(findings[0].why, /Next\.js 15\.2/);
  assert.match(findings[0].evidence, /^GPTBot/);
});

test("Firebase Dynamic Links and off-domain newsletter archives are flagged", () => {
  const page = home({
    static: {
      links: [
        { href: "https://acme.page.link/get-app" },
        { href: "https://acme.substack.com/archive" },
        { href: "https://us21.campaign-archive.com/home/?u=1" },
        { href: "https://apps.apple.com/app/id123" }
      ]
    }
  });
  const findings = platformFindings({ pages: [page] });
  assert.deepEqual(titles(findings), [
    "Links use Firebase Dynamic Links, which no longer work",
    "The newsletter archive lives on another domain"
  ]);
  assert.match(findings[1].evidence, /Substack/);
  assert.match(findings[1].evidence, /Mailchimp/);
});

test("hreflang targets on other hosts are probed and checked for return links and indexability", () => {
  const en = {
    url: "https://acme.example/",
    finalUrl: "https://acme.example/",
    status: 200,
    rendered: {
      status: 200,
      hreflangs: [
        { hreflang: "en", href: "https://acme.example/" },
        { hreflang: "fr", href: "https://fr.acme.example/" },
        { hreflang: "de", href: "https://acme.de/" }
      ]
    },
    static: {}
  };
  assert.deepEqual(hreflangProbeTargets([en]), ["https://fr.acme.example/", "https://acme.de/"]);
  const probe = (url, facts) => ({ url, finalUrl: url, status: 200, headers: {}, static: facts, rendered: facts });
  const findings = siteRuleFindings({
    pages: [en],
    hreflangProbes: [
      probe("https://fr.acme.example/", { status: 200, canonical: "https://fr.acme.example/", hreflangs: [] }),
      probe("https://acme.de/", {
        status: 200,
        robots: "noindex",
        canonical: "https://acme.de/",
        hreflangs: [{ hreflang: "en", href: "https://acme.example/" }]
      })
    ]
  });
  const missing = findings.find((finding) => finding.title === "Hreflang annotations are missing return links");
  assert.match(missing.evidence, /fr\.acme\.example/);
  const blocked = findings.find((finding) => finding.title === "Hreflang points to pages that cannot be indexed");
  assert.match(blocked.evidence, /acme\.de/);
});

test("Next.js _rsc and dpl crawl waste gets its own label and robots fix", () => {
  const line = (path) =>
    `66.249.66.1 - - [05/Dec/2026:10:00:00 +0000] "GET ${path} HTTP/1.1" 200 512 "-" "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"`;
  const lines = [
    ...Array.from({ length: 15 }, (_, i) => line(`/products/${i}?_rsc=abc${i}`)),
    ...Array.from({ length: 15 }, (_, i) => line(`/page-${i}`))
  ];
  const result = analyzeLogs(lines.join("\n"), { report: { url: "https://acme.example/" } });
  const next = result.findings.find(
    (finding) => finding.title === "Googlebot spends crawls on Next.js _rsc and dpl variants"
  );
  assert.ok(next, titles(result.findings).join(" | "));
  assert.match(next.fix, /Disallow: \/\*\?_rsc=/);
  assert.ok(!titles(result.findings).includes("Googlebot spends crawls on parameter URLs"));
});
