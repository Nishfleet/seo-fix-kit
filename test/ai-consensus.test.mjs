import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import { app } from "../worker/index.js";
import { createTestD1 } from "./support/d1.mjs";
import { claimMatches, consensusCheck, extractClaims } from "../shared/ai-consensus.js";

const page = (url, { title = "", h1 = "", description = "", bodyText = "" }) => ({
  url,
  finalUrl: url,
  static: { title, h1s: h1 ? [h1] : [], description, bodyText }
});

const report = {
  url: "https://bluefin.example/",
  pages: [
    page("https://bluefin.example/", {
      title: "Bluefin Sushi | Brighton",
      h1: "Bluefin Sushi",
      description: "Bluefin is the best sushi restaurant in Brighton, serving fresh omakase every night.",
      bodyText:
        "Bluefin is the best sushi restaurant in Brighton, serving fresh omakase every night. We use cookies to improve your visit. Perfect for date nights and small private dinners by the sea."
    }),
    page("https://bluefin.example/about", {
      title: "About",
      bodyText:
        "Founded in 2011 by chef Aiko Tan. Bluefin won the Sussex Food Award for best Japanese restaurant three years running. Our kitchen specializes in Edomae nigiri and aged fish."
    }),
    page("https://bluefin.example/menu", {
      title: "Menu",
      bodyText: "The omakase tasting menu costs £85 per person and changes with the daily catch."
    })
  ]
};

const site = { brand: { name: "Bluefin", aliases: [], host: "bluefin.example" }, facts: "" };

const sample = (prompt, excerpt, citations, extra = {}) => ({
  provider: "openai",
  prompt,
  excerpt,
  mentioned: true,
  citations: citations.map((url) => ({ url, title: "" })),
  ...extra
});

test("extracts the site's own claims from crawled pages, skipping noise", () => {
  const claims = extractClaims(report, site);
  const kinds = claims.map((claim) => claim.kind);
  assert.equal(kinds[0], "what");
  assert.ok(kinds.includes("best_for"));
  assert.ok(kinds.includes("award"));
  assert.ok(kinds.includes("price"));
  assert.ok(kinds.includes("specialty"));
  assert.ok(claims.every((claim) => !/cookies/i.test(claim.text)));
  const best = claims.filter((claim) => /best sushi restaurant/i.test(claim.text));
  assert.equal(best.length, 1, "the same claim on two lines is kept once");
  assert.ok(
    claims.every((claim) => !claim.key.includes("bluefin")),
    "the brand name is not part of the match key"
  );
});

test("prices must match exactly, words may be paraphrased", () => {
  const price = { key: ["omakase", "tasting", "menu", "cost", "85", "person"] };
  assert.equal(claimMatches(price, "Bluefin's omakase is £85 a head."), true);
  assert.equal(claimMatches(price, "Bluefin's omakase is £95 a head."), false);
  const best = extractClaims(report, site).find((claim) => claim.kind === "what");
  assert.deepEqual(best.key, ["sushi", "restaurant", "brighton"], "the match key comes from the main clause");
  assert.equal(claimMatches(best, "Many call Bluefin the best sushi restaurant in Brighton."), true);
  assert.equal(claimMatches(best, "Bluefin is a restaurant in Brighton."), false);
});

test("flags claims only the site makes and suggests outside sites AI already cites", () => {
  const claims = extractClaims(report, site);
  const samples = [
    sample(
      "best sushi restaurant in Brighton",
      "Bluefin is often called the best sushi restaurant in Brighton. Other picks include Moshi Moshi.",
      [
        "https://www.timeout.com/brighton/restaurants/best-sushi-in-brighton",
        "https://bluefin.example/",
        "https://www.reddit.com/r/brighton/comments/abc123/sushi"
      ]
    ),
    sample(
      "where to eat sushi in Brighton",
      "Bluefin is the best sushi restaurant in Brighton according to local guides.",
      ["https://www.theargus.co.uk/news/best-sushi-brighton", "https://bluefin.example/"],
      { provider: "perplexity" }
    ),
    sample("omakase Brighton price", "Bluefin's omakase tasting menu is £85 per person.", [
      "https://bluefin.example/menu"
    ]),
    sample(
      "romantic dinner Brighton",
      "Try Riddle & Finns for a seaside dinner.",
      [
        "https://www.cntraveller.com/gallery/best-restaurants-brighton",
        "https://www.squaremeal.co.uk/restaurants/best-romantic-restaurants-brighton",
        "https://www.riddleandfinns.co.uk/"
      ],
      { mentioned: false }
    ),
    sample(
      "japanese restaurant awards sussex",
      "Sussex has many good Japanese restaurants.",
      [
        "https://www.sussexlife.co.uk/food-drink/top-10-japanese-restaurants",
        "https://www.yelp.com/biz/bluefin-brighton"
      ],
      { mentioned: false }
    ),
    sample("best Edomae nigiri", "Rival Sushi is known for nigiri.", ["https://rivalsushi.example/"], {
      mentioned: false
    }),
    { provider: "gemini", prompt: "x", error: "timeout", citations: [{ url: "https://lost.example/" }] }
  ];
  const result = consensusCheck({
    claims,
    samples,
    mentions: [
      {
        url: "https://www.brightonnews.example/2026/food-awards",
        title: "Sussex Food Award winners",
        snippet: "Bluefin won the Sussex Food Award for best Japanese restaurant again this year."
      }
    ],
    backlinks: [
      { source_url: "https://www.squaremeal.co.uk/x", source_host: "www.squaremeal.co.uk", anchor_text: "Bluefin" }
    ],
    host: "bluefin.example",
    brand: site.brand,
    competitors: [{ name: "Rival Sushi", host: "rivalsushi.example" }]
  });

  const byText = (pattern) => result.claims.find((claim) => pattern.test(claim.text));
  const best = byText(/best sushi restaurant/);
  assert.equal(best.status, "backed");
  assert.deepEqual(best.backers.map((row) => row.domain).sort(), ["reddit.com", "theargus.co.uk", "timeout.com"]);
  assert.deepEqual(best.ai.engines, ["openai", "perplexity"]);
  assert.deepEqual(best.pitch, []);

  const award = byText(/Sussex Food Award/);
  assert.equal(award.status, "thin");
  assert.equal(award.backers[0].via, "mention");

  const price = byText(/£85/);
  assert.equal(price.status, "only_you");
  assert.equal(price.label, "Only your site says this");
  assert.equal(price.ai.repeats, 1);
  assert.equal(price.ai.ownOnly, 1, "AI repeats it but only cites the site itself");

  const forDates = byText(/date nights/);
  assert.equal(forDates.status, "only_you");
  const picks = forDates.pitch.map((row) => row.domain);
  assert.ok(picks.length >= 3 && picks.length <= 5);
  const picked = new Set(picks);
  assert.ok(!picked.has("bluefin.example"));
  assert.ok(!picked.has("rivalsushi.example"), "competitors are never suggested");
  assert.ok(!picked.has("reddit.com"), "forums and social sites are not pitch targets");
  assert.ok(!picked.has("lost.example"), "failed answers are ignored");
  assert.ok(new Set(picks.slice(0, 2)).has("squaremeal.co.uk"), "a list page cited for a related question ranks high");
  assert.equal(forDates.pitch.find((row) => row.domain === "squaremeal.co.uk").linksToYou, true);
  assert.equal(forDates.pitch.find((row) => row.domain === "squaremeal.co.uk").kind, "list");

  assert.equal(result.claims[0].status, "only_you", "claims only the site makes come first");
  assert.equal(result.counts.claims, result.claims.length);
  assert.equal(result.counts.onlyYou + result.counts.thin + result.counts.backed, result.claims.length);
  assert.equal(result.checked.answers, 6);
});

test("works with nothing to compare against", () => {
  const result = consensusCheck({ claims: extractClaims({}, site), samples: [] });
  assert.deepEqual(result.claims, []);
  assert.equal(result.counts.claims, 0);
  const claims = extractClaims(report, site);
  const empty = consensusCheck({ claims, samples: [], host: "bluefin.example", brand: site.brand });
  assert.ok(empty.claims.every((claim) => claim.status === "only_you" && claim.pitch.length === 0));
});

test("the consensus check is served over /v1 and MCP from stored answers, the report and imported links", async () => {
  const db = createTestD1();
  const owner = "pro@consensus.example";
  const stamp = new Date().toISOString();
  const site = "5b2c1d0e-3f4a-4b5c-8d6e-7f8091a2b3c4";
  const secret = `sfk_live_${randomBytes(24).toString("hex")}`;
  db.insert("api_tokens", {
    id: "t1",
    owner_email: owner,
    token_hash: createHash("sha256").update(secret).digest("hex"),
    token_prefix: secret.slice(0, 12),
    label: "agent",
    scopes_json: "[]",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("ai_visibility_sites", {
    id: site,
    owner_email: owner,
    target_host: "bluefin.example",
    brand_json: JSON.stringify({ name: "Bluefin", aliases: [] }),
    competitors_json: JSON.stringify([{ name: "Rival Sushi", host: "rivalsushi.example" }]),
    prompts_json: JSON.stringify([{ text: "best sushi restaurant in Brighton" }]),
    next_run_at: "2099-01-01T00:00:00.000Z",
    created_at: stamp,
    updated_at: stamp
  });
  db.insert("audit_reports", {
    id: "rep-consensus-1",
    url: "https://bluefin.example/",
    origin: "https://bluefin.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: owner,
    owner_session_hash: "s",
    target_host: "bluefin.example"
  });
  db.insert("ai_visibility_runs", {
    id: "run1",
    site_id: site,
    owner_email: owner,
    status: "done",
    plan_json: "{}",
    total: 2,
    cursor: 2,
    summary_json: "{}",
    started_at: stamp,
    finished_at: stamp
  });
  const samples = [
    [
      "best sushi restaurant in Brighton",
      "Bluefin is the best sushi restaurant in Brighton.",
      ["https://www.timeout.com/brighton/best-sushi", "https://www.theargus.co.uk/best-sushi-brighton"]
    ],
    [
      "romantic dinner Brighton",
      "Try the seafront spots.",
      [
        "https://www.squaremeal.co.uk/best-romantic-restaurants-brighton",
        "https://www.cntraveller.com/gallery/best-restaurants-brighton",
        "https://www.visitbrighton.com/food-and-drink/top-10-date-night"
      ]
    ]
  ];
  samples.forEach(([prompt, excerpt, urls], index) =>
    db.insert("ai_visibility_samples", {
      run_id: "run1",
      item_index: index,
      site_id: site,
      provider: "openai",
      prompt,
      answer_excerpt: excerpt,
      citations_json: JSON.stringify(urls.map((url) => ({ url, title: "" }))),
      mentioned: index === 0 ? 1 : 0,
      created_at: stamp
    })
  );
  db.insert("backlink_edges", {
    id: "b1",
    owner_email: owner,
    target_host: "bluefin.example",
    source_url: "https://www.squaremeal.co.uk/review",
    source_host: "www.squaremeal.co.uk",
    target_url: "https://bluefin.example/",
    anchor_text: "Bluefin",
    created_at: stamp,
    updated_at: stamp
  });
  const env = { WAITLIST_DB: db, AI_VISIBILITY_OPENAI_API_KEY: "k" };
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${secret}`,
          accept: "application/json, text/event-stream",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      ctx
    );

  const response = await call(`/v1/ai-visibility/sites/${site}/consensus`);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.hasReport, true);
  assert.equal(data.checkedAt, stamp);
  const best = data.claims.find((claim) => claim.kind === "what");
  assert.equal(best.status, "backed");
  const dates = data.claims.find((claim) => /date nights/.test(claim.text));
  assert.equal(dates.label, "Only your site says this");
  assert.equal(dates.pitch.length, 5);
  assert.deepEqual(
    dates.pitch
      .slice(0, 3)
      .map((row) => row.domain)
      .sort(),
    ["cntraveller.com", "squaremeal.co.uk", "visitbrighton.com"],
    "sites cited for the related question come first"
  );
  assert.equal(dates.pitch.find((row) => row.domain === "squaremeal.co.uk").linksToYou, true);
  assert.equal(data.coverage.rows.field, "claims");

  const missing = await call("/v1/ai-visibility/sites/00000000-0000-4000-8000-000000000000/consensus");
  assert.equal(missing.status, 404);

  const viaMcp = await call("/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_ai_consensus_check", arguments: { site_id: site } }
  });
  const text = await viaMcp.text();
  const payload = text
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("");
  const fromMcp = JSON.parse(JSON.parse(payload || text).result.content[0].text);
  assert.equal(fromMcp.counts.claims, data.counts.claims);
});
