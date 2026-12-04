import assert from "node:assert/strict";
import test from "node:test";
import { entityFindings, lookupWikidataEntity, officialSiteVariants } from "../shared/entity-rules.js";
import { aiReferralSummary } from "../worker/lib/google.js";

const row = (host, source, page, sessions, events = 0) => ({
  dimensionValues: [{ value: host }, { value: source }, { value: page }],
  metricValues: [{ value: String(sessions) }, { value: String(events) }]
});

test("GA4 rows become AI assistant visits by source and landing page, for this host only", () => {
  const summary = aiReferralSummary(
    [
      row("shop.example", "chatgpt.com", "/guide?utm=x", 5, 1),
      row("www.shop.example", "perplexity.ai", "/guide", 2),
      row("shop.example", "gemini.google.com", "/", 1),
      row("other.example", "chatgpt.com", "/", 40),
      row("shop.example", "google", "/", 90)
    ],
    "shop.example"
  );
  assert.equal(summary.sessions, 8);
  assert.equal(summary.keyEvents, 1);
  assert.deepEqual(
    summary.sources.map((item) => item.source),
    ["ChatGPT", "Perplexity", "Gemini"]
  );
  assert.deepEqual(summary.pages[0], { path: "/guide", sessions: 7 });
});

test("Wikidata lookup asks for every official-website spelling and reads the first item", async () => {
  assert.equal(officialSiteVariants("www.shop.example").length, 8);
  let asked = "";
  const found = await lookupWikidataEntity(async (url) => {
    asked = new URL(url).searchParams.get("srsearch");
    return Response.json({ query: { search: [{ title: "Q42" }] } });
  }, "shop.example");
  assert.match(asked, /^haswbstatement:P856=https:\/\/shop\.example\|/);
  assert.deepEqual(found, { checked: true, item: "Q42" });
  assert.deepEqual(entityFindings({ wikidata: found, hostname: "shop.example" }), []);
  const none = await lookupWikidataEntity(async () => Response.json({ query: { search: [] } }), "shop.example");
  assert.equal(entityFindings({ wikidata: none, hostname: "shop.example" }).length, 1);
  assert.equal(await lookupWikidataEntity(async () => new Response("", { status: 503 }), "shop.example"), null);
  assert.deepEqual(entityFindings({ wikidata: null }), []);
});
