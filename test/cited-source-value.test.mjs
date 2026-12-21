import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { citationHost } from "../shared/ai-visibility.js";
import {
  PAID_POST_ESTIMATE_USD,
  citedSourceDomains,
  rankCitedSources,
  salePagePrice
} from "../shared/cited-source-value.js";
import { sellsPostsSignals } from "../shared/backlink-audit.js";
import { checkCitedSources } from "../worker/lib/ai-visibility-alerts.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const cite = (url, title = "") => ({ url, title });
const samples = [
  {
    provider: "openai",
    prompt: "best crm for plumbers",
    mentioned: false,
    citations: [
      cite("https://www.toolsblog.com/best-crm-for-plumbers"),
      cite("https://toolsblog.com/best-crm-for-plumbers"),
      cite("https://newsdaily.org/crm-roundup"),
      cite("https://www.reddit.com/r/plumbing/comments/abc123/which_crm/"),
      cite("https://acme.dev/pricing"),
      cite("https://rival.io/blog")
    ]
  },
  {
    provider: "perplexity",
    prompt: "best crm for plumbers",
    mentioned: true,
    citations: [cite("https://toolsblog.com/best-crm-for-plumbers"), cite("https://newsdaily.org/crm-roundup")]
  },
  {
    provider: "gemini",
    prompt: "plumber job software",
    mentioned: false,
    citations: [cite("https://toolsblog.com/job-software"), cite("https://www.reddit.com/r/plumbing/comments/xyz/")]
  },
  { provider: "gemini", prompt: "plumber job software", error: "timeout", citations: [cite("https://skip.me/x")] }
];
const plan = { brand: { name: "Acme", host: "acme.dev" }, competitors: [{ name: "Rival", host: "rival.io" }] };
const options = { ownHost: "acme.dev", competitorHosts: ["rival.io"] };

test("cited domains count answers, questions and engines, and leave out the site, rivals and failed answers", () => {
  const rows = citedSourceDomains(samples, citationHost, options);
  assert.deepEqual(
    rows.map((row) => [row.domain, row.answers, row.prompts, row.engines.join(",")]),
    [
      ["toolsblog.com", 3, 2, "gemini,openai,perplexity"],
      ["reddit.com", 2, 2, "gemini,openai"],
      ["newsdaily.org", 2, 1, "openai,perplexity"]
    ]
  );
  assert.equal(rows[0].urls[0], "https://toolsblog.com/best-crm-for-plumbers");
  assert.equal(rows[1].platform, "reddit");
});

test("a price is read only next to post or sponsorship words", () => {
  assert.equal(salePagePrice("Sponsored posts cost $150. Banner ads from $1,200 per month."), 150);
  assert.equal(salePagePrice("Guest post: 90 USD including one dofollow link"), 90);
  assert.equal(salePagePrice("Our team of 12 has raised $5 million."), null);
});

test("free placements rank first and paid posts sort by cost per citation", () => {
  const ranked = rankCitedSources([
    { domain: "paid-big.com", answers: 6, prompts: 3, sellsPosts: ["sponsored-post page"], price: 600 },
    { domain: "paid-small.com", answers: 1, prompts: 1, sellsPosts: ["write-for-us page"] },
    { domain: "cheap.com", answers: 2, prompts: 1, sellsPosts: ["guest-post page"], price: 50 },
    { domain: "editorial.com", answers: 1, prompts: 1, sellsPosts: [], checked: true },
    { domain: "reddit.com", answers: 4, prompts: 2, sellsPosts: [], platform: "reddit" }
  ]);
  assert.deepEqual(
    ranked.map((row) => [row.domain, row.cost.tier, row.costPerCitation]),
    [
      ["reddit.com", "community", 0],
      ["editorial.com", "editorial", 0],
      ["cheap.com", "paid", 25],
      ["paid-big.com", "paid", 100],
      ["paid-small.com", "paid", PAID_POST_ESTIMATE_USD]
    ]
  );
  assert.equal(ranked[0].valueScore, 16);
  assert.equal(ranked[2].cost.costSource, "their page");
  assert.equal(ranked[4].cost.costSource, "estimate");
  assert.match(ranked[4].cost.basis, /write-for-us page; no price/);
});

const html = (body) => new Response(`<html><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });

test("the most cited page of each editorial site is read once for sale pages, a price and the brand", async () => {
  const seen = [];
  const fetcher = async (url) => {
    seen.push(url);
    const { hostname, pathname } = new URL(url);
    if (pathname === "/robots.txt") return new Response("", { status: 404 });
    if (hostname === "toolsblog.com" && pathname === "/best-crm-for-plumbers")
      return html('<a href="/write-for-us">Write for us</a> <p>Top picks: Rival, Zap</p>');
    if (hostname === "toolsblog.com" && pathname === "/write-for-us")
      return html("<h1>Write for us</h1><p>A sponsored post costs $180 with one link.</p>");
    if (hostname === "newsdaily.org") return html("<p>Acme is a solid pick for small crews.</p>");
    return new Response("no", { status: 404 });
  };
  const rows = citedSourceDomains(samples, citationHost, options);
  assert.deepEqual(
    sellsPostsSignals([{ href: "https://toolsblog.com/write-for-us", anchorText: "" }], rows[0].urls[0]),
    ["write-for-us page"]
  );
  const ranked = await checkCitedSources(rows, plan, { fetcher, resolver: async () => false });
  const by = Object.fromEntries(ranked.map((row) => [row.domain, row]));
  assert.deepEqual(by["toolsblog.com"].sellsPosts, ["write-for-us page"]);
  assert.equal(by["toolsblog.com"].cost.costUsd, 180);
  assert.equal(by["toolsblog.com"].cost.costSource, "their page");
  assert.equal(by["toolsblog.com"].youMentioned, false);
  assert.equal(by["newsdaily.org"].youMentioned, true);
  assert.equal(by["newsdaily.org"].cost.tier, "editorial");
  assert.equal(by["reddit.com"].checked, false);
  assert.equal(by["reddit.com"].cost.tier, "community");
  assert.ok(!seen.some((url) => /(^|\.)reddit\.com$/.test(new URL(url).hostname)));
  assert.deepEqual(
    ranked.map((row) => row.domain),
    ["reddit.com", "newsdaily.org", "toolsblog.com"]
  );
  const offline = await checkCitedSources(rows, plan, {});
  assert.ok(offline.every((row) => row.checked === false && row.youMentioned === null));
});

test("the API serves the ranked list from the latest full check, only to the owner on a paid plan", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const at = new Date().toISOString();
  const key = (owner) => {
    const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
    db.insert("api_tokens", {
      id: crypto.randomUUID(),
      owner_email: owner,
      token_hash: createHash("sha256").update(secret).digest("hex"),
      token_prefix: secret.slice(0, 12),
      label: "agent",
      scopes_json: "[]",
      status: "active",
      created_at: at,
      updated_at: at
    });
    return secret;
  };
  const call = (path, secret, init = {}) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: init.method || "GET",
        headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
        body: init.body ? JSON.stringify(init.body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  const owner = "pro@acme.dev";
  const mine = key(owner);
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    provider: "dodo",
    status: "active",
    created_at: at,
    updated_at: at
  });
  const created = await call("/v1/ai-visibility/sites", mine, {
    method: "POST",
    body: { url: "acme.dev", competitors: ["rival.io"], prompts: ["best crm for plumbers"] }
  });
  const { site } = await created.json();
  const empty = await (await call(`/v1/ai-visibility/sites/${site.id}/cited-sources`, mine)).json();
  assert.deepEqual(empty.sources, []);
  const sources = rankCitedSources(citedSourceDomains(samples, citationHost, options));
  db.insert("ai_visibility_runs", {
    id: "run-1",
    site_id: site.id,
    owner_email: owner,
    status: "done",
    plan_json: "{}",
    total: 1,
    cursor: 1,
    summary_json: JSON.stringify({ answers: 3, citedSources: sources }),
    started_at: "2026-12-01T00:00:00.000Z",
    finished_at: "2026-12-01T00:10:00.000Z"
  });
  const body = await (await call(`/v1/ai-visibility/sites/${site.id}/cited-sources`, mine)).json();
  assert.equal(body.checkedAt, "2026-12-01T00:10:00.000Z");
  assert.deepEqual(
    body.sources.map((row) => row.domain),
    sources.map((row) => row.domain)
  );
  assert.match(body.method.valueScore, /\$25/);
  assert.equal((await call(`/v1/ai-visibility/sites/${site.id}/cited-sources`, key("x@else.dev"))).status, 402);
});
