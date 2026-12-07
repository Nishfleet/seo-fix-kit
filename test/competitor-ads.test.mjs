import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  ADS_TRANSPARENCY_COST_USD,
  adCopyHistory,
  adLibraryLinks,
  adRivals,
  creativeSummary,
  parseAdsTransparency
} from "../shared/competitor-ads.js";
import { parseDataForSeoFeatures, unpackFeatures } from "../shared/serp-features.js";
import { recordSerpSnapshots } from "../worker/lib/serp-snapshots.js";
import { postCompetitorAds } from "../worker/routes/research.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "pro@example.com";
const REPORT = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const NOW = Date.parse("2026-12-07T12:00:00Z");
const wrap = (items) => ({ tasks: [{ status_code: 20000, result: [{ items }] }] });

const paid = (domain, title, description) => ({
  type: "paid",
  rank_absolute: 1,
  domain: `www.${domain}`,
  url: `https://www.${domain}/landing?gclid=x`,
  title,
  description
});

function serpWith(ads) {
  return parseDataForSeoFeatures(
    wrap([...ads, { type: "organic", rank_group: 1, rank_absolute: 5, url: "https://shop.example/" }])
  );
}

const snapshot = (keyword, checkedAt, ads) => ({
  keyword,
  checkedAt,
  position: 3,
  url: "https://shop.example/",
  organic: [],
  features: serpWith(ads)
});

const SNAPSHOTS = [
  snapshot("standing desk", "2026-11-01T08:00:00.000Z", [paid("rival.com", "Desks From $199", "Free delivery.")]),
  snapshot("standing desk", "2026-12-01T08:00:00.000Z", [
    paid("rival.com", "Desks From $179", "Black Friday prices."),
    paid("other.io", "Other Desks", "Shop now."),
    paid("shop.example", "Our own ad", "Ours.")
  ]),
  snapshot("desk frame", "2026-12-02T08:00:00.000Z", [paid("rival.com", "Desks From $179", "Black Friday prices.")]),
  snapshot("desk lamp", "2026-12-02T08:00:00.000Z", [])
];

const TRANSPARENCY = wrap([
  {
    type: "ads_search",
    advertiser_id: "AR1",
    creative_id: "CR1",
    title: "Rival Ltd",
    verified: true,
    format: "text",
    preview_url: "https://adstransparency.google.com/advertiser/AR1/creative/CR1",
    first_shown: "2026-09-01 00:00:00 +00:00",
    last_shown: "2026-12-06 00:00:00 +00:00"
  },
  {
    type: "ads_search",
    advertiser_id: "AR1",
    creative_id: "CR2",
    title: "Rival Ltd",
    format: "video",
    preview_image: { url: "javascript:alert(1)" },
    first_shown: "2026-11-20 00:00:00 +00:00",
    last_shown: "2026-11-25 00:00:00 +00:00"
  },
  { type: "ads_search", title: "no creative id" }
]);

test("Google's paid results are kept on each rank check and survive storage", () => {
  const features = SNAPSHOTS[1].features;
  assert.deepEqual(
    features.ads.map((ad) => [ad.d, ad.t]),
    [
      ["rival.com", "Desks From $179"],
      ["other.io", "Other Desks"],
      ["shop.example", "Our own ad"]
    ]
  );
  assert.deepEqual(unpackFeatures(JSON.stringify(features)).ads, features.ads);
  assert.equal("ads" in serpWith([]), false);
  assert.equal("ads" in unpackFeatures(JSON.stringify(serpWith([]))), false);
});

test("advertisers on your keywords leave your own site out and count keywords and share of checks", () => {
  const rivals = adRivals(SNAPSHOTS, "shop.example");
  assert.deepEqual(
    rivals.map((row) => [row.domain, row.keywordCount, row.share, row.sample.title]),
    [
      ["rival.com", 2, 75, "Desks From $179"],
      ["other.io", 1, 25, "Other Desks"]
    ]
  );
});

test("a rival's ad copy history merges repeats and keeps first and last seen", () => {
  const history = adCopyHistory(SNAPSHOTS, "rival.com");
  assert.deepEqual(
    history.map((row) => [
      row.title,
      row.keywords,
      row.firstSeen.slice(0, 10),
      row.lastSeen.slice(0, 10),
      row.timesSeen
    ]),
    [
      ["Desks From $179", ["standing desk", "desk frame"], "2026-12-01", "2026-12-02", 2],
      ["Desks From $199", ["standing desk"], "2026-11-01", "2026-11-01", 1]
    ]
  );
});

test("Ads Transparency rows become dated creatives with safe links and a summary", () => {
  const parsed = parseAdsTransparency(TRANSPARENCY, NOW);
  assert.deepEqual(parsed.advertisers, [{ id: "AR1", name: "Rival Ltd", verified: true }]);
  assert.deepEqual(
    parsed.ads.map((ad) => [ad.creativeId, ad.format, ad.firstShown, ad.lastShown, ad.daysRunning, ad.active]),
    [
      ["CR1", "text", "2026-09-01", "2026-12-06", 97, true],
      ["CR2", "video", "2026-11-20", "2026-11-25", 6, false]
    ]
  );
  assert.equal(parsed.ads[1].imageUrl, "");
  assert.deepEqual(creativeSummary(parsed.ads, NOW), {
    total: 2,
    active: 1,
    newLast30Days: 1,
    byFormat: { text: 1, image: 0, video: 1, other: 0 },
    longestRunning: { creativeId: "CR1", days: 97 }
  });
});

test("ad library links search Meta by name and Google by domain", () => {
  const links = adLibraryLinks("rival.com");
  assert.equal(new URL(links.meta).searchParams.get("q"), "rival");
  assert.equal(new URL(links.google).searchParams.get("domain"), "rival.com");
});

function memoryBucket() {
  const objects = new Map();
  return {
    async get(key) {
      return objects.has(key) ? { json: async () => JSON.parse(objects.get(key)) } : null;
    },
    async put(key, value) {
      objects.set(key, String(value));
    }
  };
}

async function world({ provider = true } = {}) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  const stamp = new Date(NOW).toISOString();
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: stamp,
    expires_at: "2099-01-01T00:00:00.000Z",
    last_seen_at: stamp,
    access_mode: "self-serve"
  });
  db.insert("audit_reports", {
    id: REPORT,
    url: "https://shop.example/",
    origin: "https://shop.example",
    score: 80,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://shop.example/" }),
    created_at: stamp,
    updated_at: stamp,
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "shop.example"
  });
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = {
    WAITLIST_DB: db,
    REPORTS: memoryBucket(),
    ...(provider ? { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p" } : {})
  };
  await recordSerpSnapshots(env, OWNER, "shop.example", "US", SNAPSHOTS);
  const posted = [];
  const fetcher = async (url, init) => {
    posted.push({ url: String(url), task: JSON.parse(String(init.body))[0] });
    return Response.json(TRANSPARENCY);
  };
  const call = async (body) =>
    postCompetitorAds(
      new Request(`https://seofixkit.com/api/reports/${REPORT}/competitor-ads`, {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      { fetcher, now: NOW }
    );
  return { db, posted, call };
}

test("the overview lists advertisers from stored rank checks without a paid call", async () => {
  const { posted, call } = await world();
  const response = await call({});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(posted.length, 0);
  assert.equal(body.competitorAds.site, "shop.example");
  assert.equal(body.competitorAds.keywordsChecked, 3);
  assert.deepEqual(
    body.competitorAds.rivals.map((row) => row.domain),
    ["rival.com", "other.io"]
  );
  assert.match(body.competitorAds.rivals[0].links.google, /adstransparency\.google\.com/);
});

test("one rival's ads are one paid Transparency call, cached, with its copy history", async () => {
  const { db, posted, call } = await world();
  const first = (await (await call({ competitor: "https://www.rival.com/desks", country: "US" })).json()).competitorAds;
  const again = (await (await call({ competitor: "rival.com" })).json()).competitorAds;
  assert.equal(posted.length, 1);
  assert.match(posted[0].url, /serp\/google\/ads_search\/live\/advanced$/);
  assert.equal(posted[0].task.target, "rival.com");
  assert.equal(first.competitor.domain, "rival.com");
  assert.equal(first.competitor.serpCopy.length, 2);
  assert.equal(first.competitor.transparency.summary.total, 2);
  assert.equal(first.competitor.transparency.cached, false);
  assert.equal(again.competitor.transparency.cached, true);
  const spend = await db.prepare("SELECT usd FROM vendor_spend WHERE owner_email = ?").bind(OWNER).first();
  assert.ok(Math.abs(spend.usd - ADS_TRANSPARENCY_COST_USD) < 1e-9);
});

test("without the data provider the free copy history still shows, with a note instead of a call", async () => {
  const { posted, call } = await world({ provider: false });
  const body = await (await call({ competitor: "rival.com" })).json();
  assert.equal(posted.length, 0);
  assert.equal(body.competitorAds.transparencyAvailable, false);
  assert.equal(body.competitorAds.competitor.transparency, null);
  assert.match(body.competitorAds.competitor.transparencyNote, /data provider/);
  assert.equal(body.competitorAds.competitor.serpCopy[0].title, "Desks From $179");
});

test("your own domain is refused as a competitor", async () => {
  const { call } = await world();
  assert.equal((await call({ competitor: "shop.example" })).status, 400);
});
