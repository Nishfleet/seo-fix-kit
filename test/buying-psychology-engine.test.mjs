import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { createAuditEngine, extractStaticFacts } from "../shared/audit-engine.js";
import { buyingPageFacts, buyingPageKind } from "../shared/buying-psychology.js";
import { apiReportResponse } from "../worker/lib/serializers.js";

const NOW = Date.UTC(2026, 11, 21);
let site = {};
let server;
let origin;

const page = (title, body) => `<!doctype html><html lang="en"><head><title>${title}</title>
<meta name="description" content="A small software site used to test the buying psychology review of landing and pricing pages.">
</head><body><nav><a href="/">Home</a> <a href="/pricing">Pricing</a> <a href="/about">About</a></nav>
<main>${body}</main><footer><a href="/about">About</a></footer></body></html>`;

const filler = `<p>${"We explain each step in plain words so your team can ship fixes without guesswork. ".repeat(12)}</p>`;

const GOOD = {
  "/": page(
    "Acme Audit",
    `<h1>Find and fix the SEO issues costing your store sales</h1>
<p>Acme crawls your shop, ranks every problem by lost revenue and hands you the exact fix in minutes.</p>
<a class="btn btn-primary" href="/signup">Start free audit</a> <a class="btn-secondary" href="/demo">See a sample report</a>
<p>Trusted by 2,400 stores. "We fixed 40 issues in a week" says Dana, founder of a shoe shop.</p>
<h2>How it works</h2>${filler}`
  ),
  "/pricing": page(
    "Pricing",
    `<h1>Simple pricing</h1><p>Pick the plan that fits the size of your store and switch whenever you need to.</p>
<h2>Plans</h2>
<div class="plan"><h3>Starter</h3><p>$19/month</p><ul><li>1 site</li><li>Weekly crawl</li><li>Email alerts</li></ul></div>
<div class="plan featured"><h3>Growth</h3><span>Most popular</span><p>$49/month</p><ul><li>5 sites</li><li>Daily crawl</li><li>Fix files</li></ul></div>
<div class="plan"><h3>Agency</h3><p>$99/month</p><ul><li>25 sites</li><li>White label</li><li>API</li></ul></div>
<p>14-day money-back guarantee. Cancel anytime.</p>
<p>Limited-time offer: the Growth price rises to $59/month on 1 March 2027.</p>
<div class="countdown" data-deadline="2027-03-01T00:00:00Z">Price rises in 70 days</div>
<blockquote><p>"Worth every cent." Lee, who runs three stores</p></blockquote>
<h2>Frequently asked questions</h2><details><summary>Can I cancel?</summary>Yes.</details><details><summary>Refunds?</summary>Yes.</details>
${filler}`
  ),
  "/about": page("About", `<h1>About Acme</h1>${filler}`)
};

const BAD = {
  "/": page(
    "Acme",
    `<h1>Welcome to Acme</h1><p>We are a company that does many things for many kinds of customers everywhere.</p>
<a class="btn" href="/signup">Sign up</a> <a class="btn" href="/demo">Demo</a> <a class="btn" href="/contact">Contact</a> <a class="btn" href="/tour">Tour</a> <a class="btn" href="/blog">Blog</a>
<p>Hurry, limited time offer! Only 3 spots left. Start your free trial today.</p>
<h2>Features</h2>${filler}`
  ),
  "/pricing": page(
    "Pricing",
    `<h1>Pricing</h1><p>Choose a plan below and get started with the product right away today.</p>
<h2>Plans</h2><p>Up to 5 users</p><p>$19/month</p><p>$49/month</p><p>$99/month</p>
<div id="offer-timer" class="countdown-timer">Offer ends in 00:14:59</div>
<script>var end = localStorage.getItem("countdown") || Date.now() + 15 * 60 * 1000; localStorage.setItem("countdown", end);</script>
<p>Offer ends 1 March 2025.</p>
<form><label><input type="checkbox" name="addon" checked> Add priority support (+$9/month)</label><input name="email" type="email"><button type="submit">Buy now</button></form>
<a href="/">No thanks, I hate saving money</a>
<small>Plans automatically renew each month.</small>
${filler}`
  ),
  "/about": page("About", `<h1>About Acme</h1>${filler}`)
};

before(async () => {
  server = http.createServer((request, response) => {
    const path = new URL(request.url, "http://x").pathname;
    if (!(path in site)) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("missing");
      return;
    }
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(site[path]);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

const engine = createAuditEngine({
  launchBrowser: async () => ({
    newPage: async () => {
      let body = "";
      let finalUrl = "";
      return {
        async goto(url) {
          const response = await fetch(url);
          body = await response.text();
          finalUrl = response.url;
          return { status: () => response.status };
        },
        async evaluate(fn, ...args) {
          if (args.length) return true;
          return { source: "rendered-dom", ...extractStaticFacts(body, finalUrl) };
        },
        async close() {}
      };
    },
    close: async () => {}
  }),
  pagespeedDisabled: true,
  allowLocalAudits: true,
  clock: { now: () => NOW, sleep: async () => {} }
});

const audit = async (pages) => {
  site = pages;
  const report = await engine.auditUrl(`${origin}/`, { maxPages: 5, skipSiteProbes: true, skipCompetitors: true });
  const findings = report.findings.filter((finding) => finding.source === "buying-psychology");
  return { report, findings, titles: findings.map((finding) => finding.title).sort() };
};

test("a landing and pricing page with clear offer, proof, risk reversal and a real dated price rise pass", async () => {
  const { report, titles } = await audit(GOOD);
  assert.deepEqual(titles, []);
  const summary = report.buyingPsychology;
  assert.deepEqual(summary.pages.map((row) => row.kind).sort(), ["home", "pricing"]);
  assert.equal(summary.darkPatterns, 0);
  for (const row of summary.pages) assert.ok(Object.values(row.checks).every(Boolean), row.url);
  const pricing = summary.pages.find((row) => row.kind === "pricing");
  assert.match(pricing.datedDeadlines[0], /1 March 2027/);
  assert.ok(report.pages.every((crawled) => !("buying" in crawled)));
});

test("missing proof, risk reversal and objection handling are flagged with fixes", async () => {
  const { titles, findings } = await audit(BAD);
  for (const title of [
    "No customer proof on home",
    "No customer proof on /pricing",
    "No risk reversal near the price on /pricing",
    "No recommended plan among several on /pricing",
    "No FAQ to answer buying objections on /pricing",
    "Headline doesn't say what you do on home",
    "Too many competing calls to action at the top on home",
    "Free trial doesn't say whether a card is needed on home"
  ])
    assert.ok(titles.includes(title), title);
  for (const finding of findings) {
    assert.ok(finding.fix.length > 20, finding.title);
    assert.equal(finding.affectedPages[0].url, finding.pageUrl, finding.title);
  }
});

test("fake countdowns, evergreen urgency, fake scarcity, pre-ticked add-ons, confirmshaming and hidden renewal are flagged", async () => {
  const { findings } = await audit(BAD);
  const kinds = new Set(findings.map((finding) => finding.darkPattern).filter(Boolean));
  assert.deepEqual(
    [...kinds].sort(),
    ["confirmshame", "countdown", "expired", "preticked", "renewal", "scarcity", "urgency"].sort()
  );
  const countdown = findings.find((finding) => finding.darkPattern === "countdown");
  assert.equal(countdown.severity, "warning");
  assert.match(countdown.evidence, /\/pricing/);
  for (const finding of findings) assert.doesNotMatch(finding.fix, /\b(add|show) (a )?(countdown|timer)\b/i);
});

test("the API and MCP report response carries the review and its findings", async () => {
  const { report, findings } = await audit(BAD);
  const api = apiReportResponse(report);
  assert.equal(api.buying_psychology.darkPatterns, report.buyingPsychology.darkPatterns);
  const served = api.findings.filter((finding) => finding.source === "buying-psychology");
  assert.equal(served.length, findings.length);
  assert.ok(served.every((finding) => finding.fix && finding.why && finding.evidence));
});

test("a dated price change and a countdown to a fixed future date are not flagged, but the same date once passed is", () => {
  const html = `<html><body><main><h1>Pricing for growing stores</h1><p>$49/month</p>
<p>Early-bird price: limited-time offer, rises to $59/month on 1 March 2027.</p>
<div class="countdown" data-deadline="2027-03-01">Price rises in 70 days</div></main></body></html>`;
  const before = buyingPageFacts(html, "https://shop.example/pricing", { now: NOW });
  assert.deepEqual(before.darkPatterns, []);
  assert.equal(before.datedDeadlines.length, 1);
  const later = buyingPageFacts(html, "https://shop.example/pricing", { now: Date.UTC(2027, 5, 1) });
  assert.ok(later.darkPatterns.length >= 1);
  assert.ok(later.darkPatterns.every((pattern) => pattern.kind === "expired"));
});

test("only the landing page and pricing pages are reviewed", () => {
  assert.equal(buyingPageKind("https://a.example/"), "home");
  assert.equal(buyingPageKind("https://a.example/en/"), "home");
  assert.equal(buyingPageKind("https://a.example/pricing"), "pricing");
  assert.equal(buyingPageKind("https://a.example/de/preise/"), "pricing");
  assert.equal(buyingPageKind("https://a.example/blog/pricing-strategy"), "");
  assert.equal(buyingPageFacts("<h1>x</h1>", "https://a.example/blog/post"), null);
});

test("our own pricing page passes the review, and its real early-bird end date is not treated as fake urgency", async () => {
  const { pricingHtml } = await import("../worker/routes/pages.js");
  const { publicPlans } = await import("../worker/lib/plan-pricing.js");
  const { earlyBirdOffer } = await import("../shared/early-bird.js");
  const pricing = publicPlans({
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
    DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
    DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency"
  });
  const offer = earlyBirdOffer("2026-12-10", new Date(NOW));
  pricing.plans = pricing.plans.map((plan) => (plan.key === "fix_pack" ? { ...plan, earlyBird: offer } : plan));
  const html = pricingHtml("https://seofixkit.com", pricing);
  const facts = buyingPageFacts(html, "https://seofixkit.com/pricing", { now: NOW });
  assert.deepEqual(facts.darkPatterns, []);
  for (const key of ["proof", "riskNearPrice", "faq", "recommended", "cardStated", "afterTrialStated"])
    assert.equal(facts[key], true, key);
  const stale = buyingPageFacts(html, "https://seofixkit.com/pricing", { now: Date.UTC(2027, 1, 1) });
  assert.deepEqual(
    stale.darkPatterns.map((pattern) => pattern.kind),
    ["expired"]
  );
});

test("renewal terms hidden in a fine-print or terms class are flagged like those in <small>", () => {
  const page = (fine) =>
    buyingPageFacts(
      `<html><body><main><h1>Pricing</h1><p>Pro plan $29/month.</p><a href="/signup">Start</a>${fine}</main></body></html>`,
      "https://shop.example/pricing",
      { now: NOW }
    );
  const kinds = (facts) => facts.darkPatterns.map((item) => item.kind);
  assert.ok(kinds(page("<small>Renews automatically until cancelled.</small>")).includes("renewal"));
  for (const tag of ['div class="fine-print"', 'p class="legal-note"', 'span class="terms"'])
    assert.ok(
      kinds(page(`<${tag}>Renews automatically until cancelled.</${tag.split(" ")[0]}>`)).includes("renewal"),
      tag
    );
  assert.ok(
    !kinds(page('<p>Renews automatically until cancelled.</p><div class="legal">Renews automatically.</div>')).includes(
      "renewal"
    ),
    "renewal stated in the body text is visible"
  );
});
