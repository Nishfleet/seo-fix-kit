import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import {
  CHATGPT_ADS_COST_USD,
  chatgptAdRollup,
  libraryCountries,
  metaArchiveQuery,
  parseChatgptAds,
  parseMetaAds,
  parseScMetaAds,
  parseScTiktokAds,
  pickMetaPage,
  SCRAPECREATORS_COST_USD,
  TIKTOK_OUTSIDE_LIBRARY,
  tiktokRegion
} from "../shared/ad-libraries.js";
import { recordSerpSnapshots } from "../worker/lib/serp-snapshots.js";
import { postCompetitorAds } from "../worker/routes/research.js";
import { createTestD1 } from "./support/d1.mjs";

const NOW = Date.parse("2026-12-07T12:00:00Z");
const OWNER = "pro@example.com";
const REPORT = "8b2c3d4e-5f6a-4b7c-8d9e-0f1a2b3c4d5e";

const META = {
  data: [
    {
      id: "111",
      page_name: "Rival",
      ad_creative_bodies: ["Desks that last."],
      ad_creative_link_titles: ["Shop desks"],
      ad_creative_link_captions: ["RIVAL.COM"],
      ad_delivery_start_time: "2026-11-01",
      publisher_platforms: ["facebook", "instagram"],
      ad_snapshot_url: "https://www.facebook.com/ads/archive/render_ad/?id=111"
    },
    {
      id: "222",
      page_name: "Rival Pizza",
      ad_creative_link_captions: ["rivalpizza.it"],
      ad_delivery_start_time: "2026-10-01"
    },
    {
      id: "333",
      page_name: "Rival",
      ad_creative_bodies: ["Old sale."],
      ad_delivery_start_time: "2026-01-01",
      ad_delivery_stop_time: "2026-02-01",
      ad_snapshot_url: "javascript:alert(1)"
    }
  ]
};

const SC_COMPANIES = {
  searchResults: [
    { page_id: "p9", name: "Rival Pizza", ig_followers: 900000 },
    { page_id: "p2", name: "Rival", ig_followers: 5000 },
    { page_id: "p3", name: "rival", ig_followers: 100, page_is_deleted: true }
  ]
};

const SC_META_ADS = {
  results: [
    {
      ad_archive_id: "m1",
      start_date: 1793491200,
      is_active: true,
      publisher_platform: ["FACEBOOK", "INSTAGRAM"],
      snapshot: { page_name: "Rival", body: { text: "Desks that last." }, title: "Shop desks" }
    },
    { ad_archive_id: "m2", start_date: 1767225600, end_date: 1769904000, is_active: false, snapshot: {} },
    { snapshot: { body: { text: "no id" } } }
  ]
};

const SC_TIKTOK = {
  ads: [
    {
      id: "t1",
      name: "Rival Ltd",
      first_shown_date: 1793491200000,
      last_shown_date: 1796515200000,
      estimated_audience: "10K-50K",
      url: "https://library.tiktok.com/ads/detail/?ad_id=t1"
    },
    { id: "t2", name: "Someone Else", first_shown_date: 1793491200000 }
  ]
};

const CHATGPT = {
  tasks: [
    {
      status_code: 20000,
      result: [
        {
          items: [
            { type: "chat_gpt_text", markdown: "Here are desks." },
            {
              type: "chat_gpt_ad",
              is_rendered: true,
              title: "Rival desks",
              snippet: "Free delivery",
              url: "https://www.rival.com/desks",
              advertiser: { name: "Rival", url: "https://rival.com" }
            },
            { type: "chat_gpt_ad", is_rendered: false, title: "Ours", url: "https://shop.example/" },
            { type: "chat_gpt_ad", title: "No link" }
          ]
        }
      ]
    }
  ]
};

test("Meta's own API searches the EU, where its brand ads are public", () => {
  assert.deepEqual(libraryCountries("DE"), { countries: ["DE"], euOnly: false });
  assert.equal(libraryCountries("US").euOnly, true);
  const url = new URL(metaArchiveQuery("rival.com", ["DE"], "tok"));
  assert.equal(url.hostname, "graph.facebook.com");
  assert.equal(url.searchParams.get("search_terms"), "rival");
  assert.equal(url.searchParams.get("ad_reached_countries"), '["DE"]');
  const ads = parseMetaAds(META, "rival.com", NOW);
  assert.deepEqual(
    ads.map((ad) => [ad.id, ad.started, ad.active, ad.snapshotUrl !== ""]),
    [
      ["111", "2026-11-01", true, true],
      ["333", "2026-01-01", false, false]
    ]
  );
});

test("ScrapeCreators picks the rival's own Meta page and reads its ads", () => {
  assert.deepEqual(pickMetaPage(SC_COMPANIES, "rival.com"), { id: "p2", name: "Rival" });
  assert.equal(pickMetaPage({ searchResults: [{ page_id: "x", name: "Other" }] }, "rival.com"), null);
  const ads = parseScMetaAds(SC_META_ADS, { id: "p2", name: "Rival" }, NOW);
  assert.deepEqual(
    ads.map((ad) => [ad.id, ad.started, ad.stopped, ad.active]),
    [
      ["m1", "2026-11-01", "", true],
      ["m2", "2026-01-01", "2026-02-01", false]
    ]
  );
  assert.deepEqual(ads[0].platforms, ["facebook", "instagram"]);
  assert.equal(new URL(ads[0].snapshotUrl).searchParams.get("id"), "m1");
});

test("ScrapeCreators TikTok ads keep the rival's advertiser name and its audience", () => {
  const ads = parseScTiktokAds(SC_TIKTOK, "rival.com", NOW);
  assert.equal(ads.length, 1);
  assert.deepEqual(
    [ads[0].firstShown, ads[0].lastShown, ads[0].active, ads[0].reach],
    ["2026-11-01", "2026-12-06", true, "10K-50K"]
  );
});

test("ChatGPT ads are read from chat_gpt_ad items and rolled up by advertiser", () => {
  const ads = parseChatgptAds(CHATGPT);
  assert.deepEqual(
    ads.map((ad) => [ad.domain, ad.rendered]),
    [
      ["rival.com", true],
      ["shop.example", false]
    ]
  );
  const rollup = chatgptAdRollup(
    [
      { keyword: "standing desk", ads },
      { keyword: "desk frame", ads: ads.slice(0, 1) }
    ],
    "shop.example"
  );
  assert.deepEqual(
    rollup.map((row) => [row.domain, row.keywordCount, row.own]),
    [
      ["rival.com", 2, false],
      ["shop.example", 1, true]
    ]
  );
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

async function world(extraEnv = {}) {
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
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    ...extraEnv
  };
  await recordSerpSnapshots(env, OWNER, "shop.example", "US", [
    { keyword: "standing desk", checkedAt: "2026-12-01T08:00:00.000Z", position: 3, organic: [], features: null },
    { keyword: "desk frame", checkedAt: "2026-12-01T08:00:00.000Z", position: 5, organic: [], features: null }
  ]);
  const calls = [];
  const fetcher = async (url, init = {}) => {
    const href = String(url);
    const { hostname, pathname } = new URL(href);
    calls.push(href);
    if (hostname === "api.dataforseo.com" && pathname.includes("/chat_gpt/")) return Response.json(CHATGPT);
    if (hostname === "api.dataforseo.com")
      return Response.json({ tasks: [{ status_code: 20000, result: [{ items: [] }] }] });
    if (hostname === "graph.facebook.com") return Response.json(META);
    if (hostname === "api.scrapecreators.com") {
      assert.equal(init.headers["x-api-key"], "sc");
      if (pathname === "/v1/facebook/adLibrary/search/companies") return Response.json(SC_COMPANIES);
      if (pathname === "/v1/facebook/adLibrary/company/ads") return Response.json(SC_META_ADS);
      if (pathname === "/v1/tiktok/ad-library/search") return Response.json(SC_TIKTOK);
    }
    throw new Error(`unexpected ${href}`);
  };
  const call = (body) =>
    postCompetitorAds(
      new Request(`https://seofixkit.com/api/reports/${REPORT}/competitor-ads`, {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }),
      env,
      { fetcher, now: NOW }
    );
  return { db, calls, call };
}

test("with a ScrapeCreators key a rival lookup adds Meta and TikTok ads, charged and cached", async () => {
  const { db, calls, call } = await world({ SCRAPECREATORS_API_KEY: "sc" });
  const body = (await (await call({ competitor: "rival.com", country: "GB" })).json()).competitorAds;
  assert.deepEqual(body.libraries, { meta: true, tiktok: true });
  assert.equal(body.competitor.libraries.meta.source, "scrapecreators");
  assert.equal(body.competitor.libraries.meta.ads.length, 2);
  assert.equal(body.competitor.libraries.tiktok.ads[0].id, "t1");
  const scCalls = () => calls.filter((url) => new URL(url).hostname === "api.scrapecreators.com");
  assert.equal(scCalls().length, 3);
  assert.equal(new URL(scCalls().find((url) => url.includes("company/ads"))).searchParams.get("country"), "GB");
  assert.equal(new URL(scCalls().find((url) => url.includes("/tiktok/"))).searchParams.get("region"), "GB");
  await call({ competitor: "rival.com", country: "GB" });
  assert.equal(scCalls().length, 3, "a second lookup within a week is served from cache");
  const spend = await db
    .prepare("SELECT usd FROM vendor_spend WHERE owner_email = ? AND vendor = 'scrapecreators'")
    .bind(OWNER)
    .first();
  assert.ok(Math.abs(spend.usd - 3 * SCRAPECREATORS_COST_USD) < 1e-9);
});

test("a site outside Europe and the UK skips the TikTok library instead of paying for an empty answer", async () => {
  assert.deepEqual(["UK", "ch", "de", "US", "", "br"].map(tiktokRegion), ["GB", "CH", "DE", "", "", ""]);
  const { db, calls, call } = await world({ SCRAPECREATORS_API_KEY: "sc" });
  const body = (await (await call({ competitor: "rival.com", country: "US" })).json()).competitorAds;
  assert.equal(body.competitor.libraries.tiktok.note, TIKTOK_OUTSIDE_LIBRARY);
  assert.deepEqual(body.competitor.libraries.tiktok.ads, []);
  assert.ok(!calls.some((url) => new URL(url).pathname.includes("/tiktok/")));
  const spend = await db
    .prepare("SELECT usd FROM vendor_spend WHERE owner_email = ? AND vendor = 'scrapecreators'")
    .bind(OWNER)
    .first();
  assert.ok(Math.abs(spend.usd - 2 * SCRAPECREATORS_COST_USD) < 1e-9, "only the two Meta calls are charged");
});

test("Meta's own API stays off without its switch, and the TikTok research API is never called", async () => {
  const { calls, call } = await world({ META_AD_LIBRARY_TOKEN: "meta", TIKTOK_ADLIB_CLIENT_KEY: "k" });
  const body = (await (await call({ competitor: "rival.com" })).json()).competitorAds;
  assert.deepEqual(body.competitor.libraries, { meta: { on: false }, tiktok: { on: false } });
  assert.ok(!calls.some((url) => ["graph.facebook.com", "open.tiktokapis.com"].includes(new URL(url).hostname)));
  const on = await world({ META_AD_LIBRARY_TOKEN: "meta", META_AD_LIBRARY_ENABLED: "true" });
  const official = (await (await on.call({ competitor: "rival.com" })).json()).competitorAds.competitor.libraries;
  assert.equal(official.meta.source, "meta");
  assert.equal(official.meta.euOnly, true);
  assert.deepEqual(official.tiktok, { on: false });
});

test("ChatGPT ad checks ask the tracked keywords once each and charge the allowance", async () => {
  const { db, calls, call } = await world();
  const body = (await (await call({ chatgpt: true })).json()).competitorAds;
  assert.deepEqual(body.chatgpt.sightings.map((row) => row.keyword).sort(), ["desk frame", "standing desk"]);
  assert.equal(body.chatgpt.advertisers[0].domain, "rival.com");
  assert.equal(calls.filter((url) => new URL(url).pathname.includes("/chat_gpt/")).length, 2);
  await call({ chatgpt: true });
  assert.equal(calls.filter((url) => new URL(url).pathname.includes("/chat_gpt/")).length, 2);
  const spend = await db.prepare("SELECT usd FROM vendor_spend WHERE owner_email = ?").bind(OWNER).first();
  assert.ok(Math.abs(spend.usd - 2 * CHATGPT_ADS_COST_USD) < 1e-9);
  assert.equal((await call({ chatgpt: true, keywords: ["a", "b", "c", "d", "e", "f"] })).status, 400);
});
