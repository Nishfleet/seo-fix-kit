import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import fc from "fast-check";
import {
  DATA_ASSET_TYPES,
  LINK_SCHEME,
  buildDataAssetIdeas,
  dataAssetsTeaser,
  dataIntent,
  queryTopic
} from "../shared/data-assets.js";
import { app } from "../worker/index.js";
import { playbookKey } from "../worker/routes/competitor-playbook.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@example.com";
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-21T09:00:00Z");

const beds = Array.from({ length: 12 }, (_, index) => ({
  name: `Bamboo dog bed ${index + 1}`,
  sku: `bed-${index + 1}`,
  price: String(20 + index * 5),
  currency: "USD",
  hasOffer: true,
  category: "Dog beds > Bamboo"
}));

const pages = [
  { url: "https://www.pawshop.com/beds", storeFacts: { products: beds } },
  {
    url: "https://www.pawshop.com/locations/austin",
    localSchema: { areaServed: ["Austin", "Dallas", "Houston", "San Antonio"] }
  },
  {
    url: "https://www.pawshop.com/careers",
    verticalFacts: {
      jobs: [
        { title: "Dog groomer", salary: true },
        { title: "Store manager", salary: true },
        { title: "Vet nurse", salary: false }
      ]
    }
  }
];

const gscRows = [
  {
    query: "dog bed prices 2026",
    impressions: 900,
    clicks: 10,
    position: 8.2,
    pageUrl: "https://www.pawshop.com/beds"
  },
  { query: "how much does a dog bed cost", impressions: 400, clicks: 3, position: 12.4 },
  { query: "dog ownership statistics", impressions: 1500, clicks: 4, position: 18 },
  { query: "pet owner survey", impressions: 60, clicks: 0, position: 30 },
  { query: "pawshop prices", impressions: 3000, clicks: 900, position: 1 },
  { query: "dog collar", impressions: 5000, clicks: 40, position: 9 },
  { query: "buy backlinks cost", impressions: 5000, clicks: 2, position: 40 },
  { query: "link exchange statistics", impressions: 4000, clicks: 1, position: 33 }
];

const rivalPage = {
  url: "https://rival.com/blog/dog-ownership-statistics",
  title: "Dog ownership statistics",
  refDomains: 140
};

const allText = (idea) =>
  [
    idea.title,
    idea.topic,
    idea.signal,
    ...idea.linkers,
    ...idea.outline,
    ...idea.feeds.flatMap((feed) => [feed.label, ...feed.evidence])
  ].join(" \n ");

test("crawl facts and Search Console rows become ranked asset ideas with their own evidence", () => {
  const result = buildDataAssetIdeas({
    site: "https://www.pawshop.com/",
    pages,
    keywordRows: gscRows,
    competitorPages: [rivalPage],
    now: NOW
  });
  assert.equal(result.status, "ready");
  assert.equal(result.site, "pawshop.com");
  const byTitle = new Map(result.ideas.map((idea) => [idea.title, idea]));

  const index = byTitle.get("Dog beds price index 2026");
  assert.ok(index, "the product prices become a price index");
  assert.equal(result.ideas[0], index, "own prices plus search demand ranks first");
  assert.equal(index.type, "price-index");
  assert.match(index.feeds[0].evidence[0], /^12 price points .* from 20 to 75 USD, median 47\.5 USD$/);
  assert.deepEqual(
    index.demand.queries.map((row) => row.query),
    ["dog bed prices 2026", "how much does a dog bed cost"],
    "price and cost-of searches about the same products join the index"
  );
  assert.equal(index.demand.impressions, 1300);

  const stats = byTitle.get("Dog ownership statistics 2026");
  assert.equal(stats.type, "stats-page");
  assert.deepEqual(
    stats.feeds.map((feed) => feed.source),
    ["search-console"]
  );
  assert.deepEqual(
    stats.competitorProof.map((row) => [row.domain, row.refDomains]),
    [["rival.com", 140]]
  );
  assert.match(stats.linkers[0], /140 sites that link to https:\/\/rival\.com/);

  assert.equal(byTitle.get("Pet owner survey 2026")?.type, "annual-survey");
  assert.equal(byTitle.get("Pawshop salary benchmarks 2026")?.type, "benchmark-report");
  assert.equal(byTitle.get("Pawshop prices by area map 2026")?.type, "map");

  const queriesUsed = result.ideas.flatMap((idea) => idea.demand.queries.map((row) => row.query));
  assert.ok(!queriesUsed.includes("pawshop prices"), "brand searches are not demand for a data asset");
  assert.ok(!queriesUsed.includes("dog collar"), "searches that ask for no numbers are left out");
  assert.ok(!queriesUsed.some((query) => LINK_SCHEME.test(query)), "link-scheme searches are dropped");

  assert.deepEqual(
    result.ideas.map((idea) => idea.score),
    [...result.ideas.map((idea) => idea.score)].sort((a, b) => b - a)
  );
  for (const idea of result.ideas) {
    assert.ok(idea.type in DATA_ASSET_TYPES);
    assert.ok(idea.feeds.length >= 1, `${idea.title} is fed by the site's own data`);
    assert.ok(idea.linkers.length >= 3 && idea.outline.length >= 3);
    assert.equal(idea.earnedLinksOnly, true);
  }
  assert.deepEqual(
    buildDataAssetIdeas({
      site: "https://www.pawshop.com/",
      pages,
      keywordRows: gscRows,
      competitorPages: [rivalPage],
      now: NOW
    }),
    result,
    "ranking is deterministic"
  );
});

test("a site with no data and no searches for numbers gets no ideas", () => {
  const result = buildDataAssetIdeas({
    site: "https://plain.com/",
    pages: [{ url: "https://plain.com/" }],
    keywordRows: [{ query: "plain shoes", impressions: 900 }],
    competitorPages: [rivalPage],
    now: NOW
  });
  assert.equal(result.status, "empty");
  assert.deepEqual(result.ideas, []);
  assert.deepEqual(dataAssetsTeaser(result), { status: "empty", found: 0, policy: result.policy });
});

test("a rival's linked page only becomes an idea when the site's own searches touch the topic", () => {
  const rival = { url: "https://rival.com/reports/coffee-trends", title: "Coffee trends report", refDomains: 60 };
  const without = buildDataAssetIdeas({
    site: "https://beans.com/",
    keywordRows: [{ query: "tea kettle", impressions: 500 }],
    competitorPages: [rival],
    now: NOW
  });
  assert.equal(without.ideas.length, 0);
  const withQuery = buildDataAssetIdeas({
    site: "https://beans.com/",
    keywordRows: [{ query: "best coffee grinder", impressions: 500, position: 14 }],
    competitorPages: [rival, { ...rival, url: "https://rival.com/tiny-report", refDomains: 2 }],
    now: NOW
  });
  assert.equal(withQuery.ideas.length, 1);
  const [idea] = withQuery.ideas;
  assert.equal(idea.type, "benchmark-report");
  assert.deepEqual(
    idea.demand.queries.map((row) => row.query),
    ["best coffee grinder"]
  );
  assert.deepEqual(
    idea.competitorProof.map((row) => row.url),
    ["https://rival.com/reports/coffee-trends"],
    "pages with few linking sites are not proof"
  );
  assert.deepEqual(dataAssetsTeaser(withQuery), { status: "locked", found: 1, policy: withQuery.policy });
});

test("recipes and events in the markup become dataset downloads", () => {
  const result = buildDataAssetIdeas({
    site: "https://cookery.org/",
    pages: [
      {
        url: "https://cookery.org/recipes",
        verticalFacts: {
          recipes: ["Pho", "Laksa", "Ramen", "Udon", "Soba"].map((name) => ({ name })),
          events: ["Noodle night", "Dumpling class", "Wok fair"].map((name) => ({ name }))
        }
      }
    ],
    now: NOW
  });
  assert.deepEqual(
    result.ideas.map((idea) => [idea.type, idea.title]),
    [
      ["dataset", "Cookery recipe dataset 2026 (free CSV)"],
      ["dataset", "Cookery events dataset 2026 (free CSV)"]
    ]
  );
});

test("search intent maps each kind of numbers question to an asset type", () => {
  assert.equal(dataIntent("average cost of dog grooming"), "calculator");
  assert.equal(dataIntent("dog grooming prices"), "price-index");
  assert.equal(dataIntent("dog grooming average"), "benchmark-report");
  assert.equal(dataIntent("pet industry trends 2026"), "benchmark-report");
  assert.equal(dataIntent("dog grooming survey"), "annual-survey");
  assert.equal(dataIntent("how many dogs in the us"), "stats-page");
  assert.equal(dataIntent("dog parks by state"), "map");
  assert.equal(dataIntent("dog breeds dataset"), "dataset");
  assert.equal(dataIntent("dog bed"), "");
  assert.equal(dataIntent("reciprocal link statistics"), "");
  assert.equal(queryTopic("average cost of dog grooming 2026"), "dog grooming");
});

const schemeQuery = fc
  .tuple(
    fc.constantFrom(
      "link exchange",
      "buy backlinks",
      "paid links",
      "reciprocal links",
      "pbn",
      "private blog network",
      "links for sale",
      "guest post service",
      "swap links"
    ),
    fc.constantFrom("statistics", "prices", "cost of", "average", "survey", "report 2026", "calculator", "index")
  )
  .map(([scheme, intent]) => `${scheme} ${intent}`);

test("link exchanges, bought links, PBNs and reciprocal links are never suggested", () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          query: fc.oneof(schemeQuery, fc.constantFrom("dog bed prices", "pet statistics", "vet cost of visit")),
          impressions: fc.integer({ min: 0, max: 50_000 }),
          position: fc.integer({ min: 1, max: 80 })
        }),
        { maxLength: 25 }
      ),
      fc.array(
        fc.record({
          url: fc.constantFrom(
            "https://rival.com/link-exchange-statistics",
            "https://rival.com/buy-backlinks-prices",
            "https://rival.com/pet-statistics"
          ),
          title: fc.constantFrom("Link exchange report", "PBN price index", "Pet statistics"),
          refDomains: fc.integer({ min: 0, max: 500 })
        }),
        { maxLength: 4 }
      ),
      (keywordRows, competitorPages) => {
        const result = buildDataAssetIdeas({
          site: "https://linkshop.com/",
          pages: [
            {
              url: "https://linkshop.com/shop",
              storeFacts: {
                products: Array.from({ length: 6 }, (_, index) => ({
                  name: `Buy backlinks pack ${index}`,
                  price: "99",
                  currency: "USD",
                  hasOffer: true,
                  category: "Link packages"
                }))
              }
            }
          ],
          keywordRows,
          competitorPages,
          now: NOW
        });
        for (const idea of result.ideas) {
          assert.doesNotMatch(allText(idea), LINK_SCHEME, idea.title);
          assert.ok(!idea.competitorProof.some((row) => LINK_SCHEME.test(`${row.url} ${row.title}`)));
          assert.equal(idea.earnedLinksOnly, true);
        }
        assert.equal(result.sources.pricePoints, 0, "link packages are not price data");
      }
    ),
    { numRuns: 150 }
  );
});

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      if (!objects.has(key)) return null;
      const text = objects.get(key);
      return { text: async () => text, json: async () => JSON.parse(text) };
    },
    async put(key, value) {
      objects.set(key, String(value));
    },
    async delete() {}
  };
}

function signIn(db, ownerEmail) {
  const token = randomBytes(32).toString("hex");
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: ownerEmail,
    created_at: now,
    expires_at: new Date(Date.now() + DAY).toISOString(),
    last_seen_at: now,
    access_mode: "founder-override"
  });
  return token;
}

async function call(env, path, session) {
  const headers = { "cf-connecting-ip": "203.0.113.7" };
  if (session) headers.cookie = `sfk_beta_session=${session}`;
  return app.fetch(new Request(`${ORIGIN}${path}`, { headers }), env, {
    waitUntil() {},
    passThroughOnException() {}
  });
}

test("the report route reads the saved crawl, Search Console rows and the competitor playbook", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db, REPORTS: memoryBucket() };
  const stamp = new Date().toISOString();
  const report = {
    id: "rep-data-assets-1",
    url: "https://www.pawshop.com/",
    origin: "https://www.pawshop.com",
    score: 80,
    summary: {},
    findings: [],
    pages,
    keywordRankAudit: { status: "ready", rows: gscRows }
  };
  db.insert("audit_reports", {
    id: report.id,
    url: report.url,
    origin: report.origin,
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "seeded",
    target_host: "www.pawshop.com",
    expires_at: new Date(Date.now() + 30 * DAY).toISOString()
  });
  await env.REPORTS.put(
    playbookKey(report.id),
    JSON.stringify({ status: "ready", competitors: [{ domain: "rival.com", topPages: [rivalPage] }], gaps: [] })
  );
  const session = signIn(db, OWNER);
  const response = await call(env, `/api/reports/${report.id}/data-assets`, session);
  assert.equal(response.status, 200);
  const { assets } = await response.json();
  assert.equal(assets.status, "ready");
  assert.equal(assets.ideas[0].title, `Dog beds price index ${new Date().getUTCFullYear()}`);
  const stats = assets.ideas.find((idea) => idea.type === "stats-page");
  assert.equal(stats.competitorProof[0].url, rivalPage.url, "the stored playbook adds rivals' linked pages");
  assert.equal(assets.sources.pricePoints, 12);

  assert.equal((await call(env, `/api/reports/${report.id}/data-assets`, signIn(db, "stranger@x.org"))).status, 404);
  assert.equal((await call(env, `/v1/audits/${report.id}/data-assets`)).status, 401);
});
