import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { checkRemixedSchema, sourceSchema } from "../shared/schema-from-url.js";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const SITE = "https://acme-widgets.example";
const SOURCE = "https://rival-shop.example/products/blue-widget";
const REPORT = "acme-schema-report";
const ctx = { waitUntil() {}, passThroughOnException() {} };
const iso = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString();

const SOURCE_HTML = `<html><head><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "BreadcrumbList",
  itemListElement: []
})}</script><script type="application/ld+json">${JSON.stringify({
  "@context": "https://schema.org",
  "@type": "Product",
  name: "Blue Widget",
  url: SOURCE,
  offers: { "@type": "Offer", price: "19.00", priceCurrency: "USD" }
})}</script></head><body></body></html>`;

const MICRODATA = `<div itemscope itemtype="https://schema.org/Recipe"><span itemprop="name">Soup</span></div>`;

test("Start from a URL: picks the richest block, keeps only the target site's facts", () => {
  const picked = sourceSchema(SOURCE_HTML);
  assert.deepEqual(picked.types, ["Product"], "a rich result type wins over a breadcrumb");
  assert.equal(picked.template.name, "Blue Widget");
  assert.equal(sourceSchema(MICRODATA).types[0], "Recipe", "microdata counts too");
  assert.equal(sourceSchema("<p>No markup</p>"), null);

  const opts = { pageUrl: `${SITE}/steel-widget`, sourceUrl: SOURCE };
  assert.equal(checkRemixedSchema({ json_ld: "{not json" }, opts).ok, false);
  const leaked = checkRemixedSchema(
    { json_ld: JSON.stringify({ "@context": "https://schema.org", "@type": "Product", name: "x", url: SOURCE }) },
    opts
  );
  assert.equal(leaked.ok, false);
  assert.match(leaked.error, /rival-shop\.example/);
  const ok = checkRemixedSchema(
    {
      json_ld: JSON.stringify({ "@context": "https://schema.org", "@type": "Product", url: `${SITE}/steel-widget` }),
      left_out: ["offers.price"]
    },
    opts
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.leftOut, ["offers.price"]);
  assert.ok(
    ok.problems.some((problem) => /^Product is missing/.test(problem)),
    JSON.stringify(ok.problems)
  );
});

test("Start from a URL: a rewrite that still points at the source site with or without www is refused", () => {
  const opts = { pageUrl: `${SITE}/steel-widget`, sourceUrl: "https://www.rival-shop.example/products/blue-widget" };
  const remix = (extra) =>
    checkRemixedSchema(
      {
        json_ld: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "Product",
          url: `${SITE}/steel-widget`,
          ...extra
        })
      },
      opts
    );
  assert.equal(remix({ image: "https://rival-shop.example/blue.png" }).ok, false, "bare host of a www source");
  assert.equal(remix({ image: "https://cdn.rival-shop.example/blue.png" }).ok, false, "a subdomain of the source");
  assert.equal(remix({ brand: { "@type": "Brand", url: "https://WWW.Rival-Shop.example/" } }).ok, false, "any case");
  assert.equal(
    remix({ image: "https://myrival-shop.example/blue.png" }).ok,
    true,
    "a different site that ends the same"
  );
  const ownWww = checkRemixedSchema(
    {
      json_ld: JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Product",
        url: "https://www.acme.example/a"
      })
    },
    { pageUrl: "https://acme.example/a", sourceUrl: "https://www.acme.example/b" }
  );
  assert.equal(ownWww.ok, true, "a source on the same site under www is not a leak");
});

test("Start from a URL: paid only, fetches the page, stores a schema draft, refuses a page outside the report", async (t) => {
  const calls = [];
  let reply = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: "Steel Widget",
    url: `${SITE}/steel-widget`
  };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    const host = new URL(url).hostname;
    if (host === "cloudflare-dns.com") return Response.json({ Answer: [{ type: 1, data: "93.184.215.14" }] });
    if (url === SOURCE) return new Response(SOURCE_HTML, { headers: { "content-type": "text/html" } });
    if (host === "api.anthropic.com") {
      calls.push(JSON.parse(init.body));
      const payload = { json_ld: JSON.stringify(reply), left_out: ["offers"] };
      return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(payload) }] });
    }
    throw new Error(`Unexpected fetch to ${url}`);
  };
  t.after(() => {
    globalThis.fetch = original;
  });
  const db = createTestD1();
  const env = { WAITLIST_DB: db, AI_VISIBILITY_ANTHROPIC_API_KEY: "sk-test" };
  const page = {
    url: `${SITE}/steel-widget`,
    finalUrl: `${SITE}/steel-widget`,
    ok: true,
    status: 200,
    static: {
      title: "Steel Widget | Acme",
      description: "A sturdy steel widget.",
      h1s: ["Steel Widget"],
      schemaTypes: []
    }
  };
  db.insert("audit_reports", {
    id: REPORT,
    url: `${SITE}/`,
    origin: SITE,
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ url: `${SITE}/`, pages: [page] }),
    created_at: iso(1),
    updated_at: iso(1),
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: iso(-29)
  });
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  const call = (body) =>
    app.fetch(
      new Request(`${ORIGIN}/api/reports/${REPORT}/ai-fixes/schema-from-url`, {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  const body = { pageUrl: `${SITE}/steel-widget`, sourceUrl: SOURCE };

  assert.equal((await call(body)).status, 402);
  assert.equal(calls.length, 0, "no model call before payment");
  db.insert("fix_requests", {
    id: "fr-1",
    report_id: REPORT,
    owner_email: OWNER,
    target_url: `${SITE}/`,
    target_host: "acme-widgets.example",
    status: "paid",
    paid_at: iso(0),
    created_at: iso(0),
    updated_at: iso(0)
  });
  assert.equal((await call({ ...body, pageUrl: "https://elsewhere.example/" })).status, 400);
  assert.equal((await call({ ...body, sourceUrl: "ftp://x" })).status, 400);

  const made = await call(body);
  assert.equal(made.status, 200, await made.clone().text());
  const result = await made.json();
  assert.deepEqual(result.types, ["Product"]);
  assert.deepEqual(result.leftOut, ["offers"]);
  const draft = result.drafts.find((row) => row.kind === "schema" && row.pageUrl === body.pageUrl);
  assert.equal(JSON.parse(draft.value).name, "Steel Widget");
  const prompt = calls[0].messages[0].content[0].text;
  assert.ok(prompt.includes("Blue Widget") && prompt.includes("Steel Widget | Acme"));

  reply = { ...reply, url: SOURCE };
  const rejected = await call(body);
  assert.equal(rejected.status, 422);
  assert.equal((await rejected.json()).code, "SCHEMA_REJECTED");
});
