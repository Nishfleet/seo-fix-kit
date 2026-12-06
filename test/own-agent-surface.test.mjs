import assert from "node:assert/strict";
import test from "node:test";
import { agentFormFacts, formKind } from "../shared/agent-jobs.js";
import { siteKind } from "../shared/agent-readiness.js";
import { nlwebAnswer } from "../shared/agent-readiness.js";
import { serviceDescUrl } from "../shared/agent-tool-quality.js";
import { articleMeta, schemaNodes } from "../shared/aeo-signals.js";
import { OFFER_KEYS } from "../shared/offers.js";
import { agenciesHtml, listedPriceLabel } from "../worker/routes/company-pages.js";
import { brandedTitle, fitDescription, fitTitle } from "../worker/routes/pages.js";
import { pageTypeOf } from "../shared/content-refresh.js";
import { CITABILITY_LIMITS, passageCitability, staticContentSignals } from "../shared/content-signals.js";
import { readability } from "../shared/readability.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ctx = { waitUntil() {}, passThroughOnException() {} };

test("a free tool's form is not mistaken for a checkout or a contact form", () => {
  const robotsTool = `<form class="tool-form"><label for="d">Paths to block</label><textarea id="d" name="disallow">/cart
/checkout</textarea><select name="access"><option>Block checkout pages</option></select><button>Make robots.txt</button></form>`;
  assert.equal(formKind(robotsTool), "");
  const metaTool = `<form><label for="t">Title</label><input id="t" name="title"><label for="m">Description</label><textarea id="m" name="message"></textarea><button>Preview</button></form>`;
  assert.equal(formKind(metaTool), "");
  const contact = `<form action="/contact"><label for="e">Email</label><input id="e" type="email" name="email"><label for="m">Message</label><textarea id="m" name="message"></textarea><button>Send</button></form>`;
  assert.equal(formKind(contact), "contact");
  assert.equal(agentFormFacts(contact).forms[0].submitNamed, true);
  const cart = `<form action="/cart/add"><input type="hidden" name="id" value="1"><button>Add to cart</button></form>`;
  assert.equal(formKind(cart), "buy");
});

test("a SaaS pricing page with Offer markup is a SaaS, not a store", () => {
  const page = (url, types, links = []) => ({ url, static: { schemaTypes: types, links } });
  const saas = [
    page("https://x.example/", ["Organization"], [{ href: "/docs" }, { href: "/pricing" }]),
    page("https://x.example/pricing", ["Offer"])
  ];
  assert.equal(siteKind(saas), "saas");
  assert.equal(siteKind([...saas, page("https://x.example/p/1", ["Product"])]), "store");
});

test("seofixkit.com serves the agent discovery files and answers agents from its own docs", async () => {
  const env = { WAITLIST_DB: createTestD1() };
  const get = (path, init) => app.fetch(new Request(`https://seofixkit.com${path}`, init), env, ctx);
  const catalog = await get("/.well-known/api-catalog");
  const catalogBody = await catalog.text();
  assert.equal(
    serviceDescUrl(
      { ok: true, status: 200, contentType: catalog.headers.get("content-type"), body: catalogBody },
      "https://seofixkit.com"
    ),
    "https://seofixkit.com/openapi.json"
  );
  const agents = await (await get("/.well-known/agents.json")).json();
  assert.deepEqual(
    agents.agents.map((agent) => agent.protocol),
    ["mcp", "a2a", "nlweb", "openapi"]
  );
  const card = await (await get("/.well-known/agent-card.json")).json();
  assert.equal(card.url, "https://seofixkit.com/a2a");
  const ask = await get(`/ask?query=${encodeURIComponent("How do I connect WordPress?")}&streaming=false`);
  const body = await ask.text();
  const answer = nlwebAnswer({ ok: true, status: 200, contentType: ask.headers.get("content-type"), body });
  assert.ok(answer.answers && answer.schemaOrg, "our /ask passes our own NLWeb probe");
  assert.match(JSON.parse(body).results[0].url, /\/docs\/cms-fixes$/);
  const pricing = await (await get(`/ask?query=${encodeURIComponent("What does the Fix Pack cost?")}`)).json();
  assert.equal(pricing.results[0].url, "https://seofixkit.com/pricing");
  const reply = await (
    await get("/a2a", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "message/send",
        params: { message: { role: "user", parts: [{ kind: "text", text: "How do I cancel Pro?" }] } }
      })
    })
  ).json();
  assert.equal(reply.id, 3);
  assert.match(reply.result.parts[0].text, /SEO Fix Kit/);
  assert.equal(
    env.WAITLIST_DB.rows("SELECT * FROM agent_desk_questions WHERE target_host = 'seofixkit.com'").length,
    3
  );
});

test("agent checks still see schema facts after the raw JSON-LD is dropped from a saved report", async () => {
  const { agentJobsCheck, agentSchemaSignals } = await import("../shared/agent-jobs.js");
  const { deskIndex, orgSchemaFacts } = await import("../shared/agent-desk.js");
  const raw = [
    JSON.stringify({ "@type": "Organization", name: "Acme", email: "hi@acme.example", url: "https://acme.example/" }),
    JSON.stringify({ "@type": "Offer", price: "99", priceCurrency: "USD" })
  ];
  const page = {
    url: "https://acme.example/",
    status: 200,
    agentSchema: { signals: agentSchemaSignals(raw), org: orgSchemaFacts(raw) },
    static: {
      bodyText: "Acme audits. Terms of service apply.",
      links: [
        { href: "https://acme.example/support", text: "Support" },
        { href: "https://acme.example/#start", text: "Create a free account" }
      ]
    }
  };
  assert.deepEqual(page.agentSchema.signals, ["price", "contact"]);
  const jobs = agentJobsCheck({ pages: [page] }, { kind: "saas" }).jobs;
  const facts = (job) => jobs.find((row) => row.job === job).steps.find((step) => step.key === "facts").passed;
  assert.equal(facts("contact"), true);
  assert.equal(facts("signup"), true);
  assert.equal(jobs.find((row) => row.job === "signup").steps.find((step) => step.key === "linked").passed, true);
  assert.equal(deskIndex({ pages: [page] }).facts.email, "hi@acme.example");
});

test("articles listed inside a collection page do not make the page an article", () => {
  const collection = JSON.stringify({
    "@type": "CollectionPage",
    hasPart: [{ "@type": "TechArticle", headline: "Verify a site" }]
  });
  assert.equal(articleMeta(schemaNodes([collection])).isArticle, false);
  const article = JSON.stringify({ "@type": "TechArticle", headline: "Verify a site", author: { name: "Support" } });
  assert.deepEqual(articleMeta(schemaNodes([article])), { isArticle: true, author: true, newestDate: null });
});

test("the agencies page shows the price the checkout charges", () => {
  assert.equal(listedPriceLabel({ price: "$149.99", cadence: "Per month" }), "$149.99/mo");
  assert.equal(listedPriceLabel({ price: "$99", cadence: "One-time" }), "$99");
  assert.equal(listedPriceLabel(null), "");
  const html = agenciesHtml("https://seofixkit.com", {}, { [OFFER_KEYS.AGENCY_WORKSPACE]: "$149.99/mo" });
  assert.match(html, /Agency Workspace is \$149\.99\/mo/);
  assert.doesNotMatch(html, /\$249\/mo/);
});

test("public page titles and descriptions fit search results", () => {
  assert.equal(brandedTitle("Pricing"), "Pricing - SEO Fix Kit");
  assert.equal(brandedTitle("x".repeat(60)), `${"x".repeat(60)} - SEO Fix Kit`);
  assert.equal(fitTitle("x".repeat(70), "Short one", "y"), "Short one");
  const long = "First sentence names the subject clearly for a reader and a crawler. ".repeat(4);
  const fitted = fitDescription(long);
  assert.ok(fitted.length <= 165 && fitted.length >= 70 && fitted.endsWith("."));
  assert.equal(fitDescription("Short."), "Short.");
});

test("a blog index or collection page is not an article", () => {
  assert.equal(pageTypeOf("https://x.com/blog", []), "category");
  assert.equal(pageTypeOf("https://x.com/blog/a-post", []), "article");
  assert.equal(pageTypeOf("https://x.com/docs", ["CollectionPage", "TechArticle"]), "category");
});

test("link cards and link lists are not quotable sections", () => {
  const markup = `<main><h2>Why canonical tags matter</h2><p>Canonical tags matter because duplicates split signals.</p>
    <h2>Related</h2><ul><li><a href="/a">Noindex</a></li><li><a href="/b">Robots.txt</a></li></ul>
    <div><a href="/c"><h3>Sitemaps</h3><p>A list of URLs.</p></a></div>
    <h2>Your details</h2><label>Page URL <input name="url"></label><button>Check</button></main>`;
  assert.deepEqual(
    staticContentSignals(markup).passages.map((passage) => passage.heading),
    ["Why canonical tags matter"]
  );
});

test("our glossary, issue and integration pages answer each heading first", async () => {
  const env = { DB: createTestD1() };
  const scores = [];
  for (const path of [
    "/glossary/lcp",
    "/glossary/backlinks",
    "/issues/noindex",
    "/integrations/slack",
    "/tools/meta-tags"
  ]) {
    const html = await (await app.fetch(new Request(`https://seofixkit.com${path}`), env, ctx)).text();
    const main = html.match(/<main\b[\s\S]*?<\/main>/i)[0];
    for (const passage of staticContentSignals(main).passages) scores.push(passageCitability(passage).score);
  }
  const weak = scores.filter((score) => score < CITABILITY_LIMITS.weakScore).length;
  assert.ok(weak / scores.length < 0.4, `${weak} of ${scores.length} sections are weak`);
});

test("the glossary index reads plainly", async () => {
  const html = await (
    await app.fetch(new Request("https://seofixkit.com/glossary"), { DB: createTestD1() }, ctx)
  ).text();
  const text = html
    .match(/<main\b[\s\S]*?<\/main>/i)[0]
    .replace(/<\/(li|p|h\d)>/g, "\n")
    .replace(/<[^>]+>/g, " ");
  assert.equal(readability(text, "en").hard, false);
});

test("every glossary, tool, integration and template page opens by naming its subject", async () => {
  const { contentTokens } = await import("../shared/aeo-signals.js");
  const { GLOSSARY } = await import("../shared/glossary.js");
  const { FREE_TOOLS } = await import("../shared/free-tools/catalog.js");
  const { INTEGRATIONS } = await import("../shared/integrations-catalog.js");
  const { TEMPLATES } = await import("../shared/templates.js");
  const { integrationHtml } = await import("../worker/routes/growth-pages.js");
  const misses = (heading, lead) => {
    const words = new Set(contentTokens(lead));
    const subject = contentTokens(heading);
    return subject.length > 0 && !subject.some((word) => words.has(word)) && !/\d/.test(lead);
  };
  const missing = [
    ...GLOSSARY.filter((entry) => misses(entry.term, entry.lead)).map((entry) => entry.slug),
    ...FREE_TOOLS.filter((tool) => misses(tool.title, tool.lead)).map((tool) => tool.slug),
    ...TEMPLATES.filter((item) => misses(item.title, item.summary)).map((item) => item.slug)
  ];
  assert.deepEqual(missing, []);
  assert.deepEqual(
    INTEGRATIONS.filter((item) => /^(A|An|The) /.test(item.summary)).map((item) => item.slug),
    [],
    "integration summaries start with a verb, so the lead reads “The X integration lets you …”"
  );
  assert.match(
    integrationHtml("https://seofixkit.com", "zapier"),
    /The Zapier integration will let you connect audits/
  );
});
