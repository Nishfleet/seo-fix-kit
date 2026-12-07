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
  parseTiktokAds,
  tiktokAdQuery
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

const TIKTOK = {
  data: {
    ads: [
      {
        ad: {
          id: "t1",
          first_shown_date: "20261101",
          last_shown_date: "20261206",
          status: "active",
          reach: { unique_users_seen: "12000" },
          videos: [{ url: "https://p16.tiktokcdn.com/v.mp4" }]
        },
        advertiser: { business_name: "Rival Ltd" }
      },
      { ad: { id: "t2" }, advertiser: { business_name: "Someone Else" } }
    ]
  },
  error: { code: "ok" }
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

test("EU sites search their own country; others search the EU, where brand ads are public", () => {
  assert.deepEqual(libraryCountries("DE"), { countries: ["DE"], euOnly: false });
  assert.equal(libraryCountries("US").euOnly, true);
  const url = new URL(metaArchiveQuery("rival.com", ["DE"], "tok"));
  assert.equal(url.hostname, "graph.facebook.com");
  assert.equal(url.searchParams.get("search_terms"), "rival");
  assert.equal(url.searchParams.get("ad_reached_countries"), '["DE"]');
  const tiktok = tiktokAdQuery("rival.com", ["FR"], NOW);
  assert.deepEqual(tiktok.filters, {
    ad_published_date_range: { min: "20251207", max: "20261207" },
    country_code: "FR"
  });
});

test("Meta ads keep only the rival's own page or link, with dates and safe links", () => {
  const ads = parseMetaAds(META, "rival.com", NOW);
  assert.deepEqual(
    ads.map((ad) => [ad.id, ad.started, ad.active, ad.snapshotUrl !== ""]),
    [
      ["111", "2026-11-01", true, true],
      ["333", "2026-01-01", false, false]
    ]
  );
  assert.deepEqual(ads[0].platforms, ["facebook", "instagram"]);
});

test("TikTok ads keep the rival's advertiser name and its reach", () => {
  const ads = parseTiktokAds(TIKTOK, "rival.com");
  assert.equal(ads.length, 1);
  assert.deepEqual(
    [ads[0].firstShown, ads[0].lastShown, ads[0].active, ads[0].reach],
    ["2026-11-01", "2026-12-06", true, 12000]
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
    if (hostname === "open.tiktokapis.com" && pathname === "/v2/oauth/token/")
      return Response.json({ access_token: "tt", expires_in: 7200 });
    if (hostname === "open.tiktokapis.com" && pathname === "/v2/research/adlib/ad/query/") {
      assert.equal(init.headers.authorization, "Bearer tt");
      return Response.json(TIKTOK);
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

test("a rival lookup adds Meta and TikTok ads when those libraries are connected", async () => {
  const { calls, call } = await world({
    META_AD_LIBRARY_TOKEN: "meta",
    TIKTOK_ADLIB_CLIENT_KEY: "k",
    TIKTOK_ADLIB_CLIENT_SECRET: "s"
  });
  const body = (await (await call({ competitor: "rival.com" })).json()).competitorAds;
  assert.deepEqual(body.libraries, { meta: true, tiktok: true });
  assert.equal(body.competitor.libraries.meta.ads.length, 2);
  assert.equal(body.competitor.libraries.meta.euOnly, true);
  assert.equal(body.competitor.libraries.tiktok.ads[0].id, "t1");
  const before = calls.length;
  await call({ competitor: "rival.com" });
  assert.equal(calls.length, before, "a second lookup within a week is served from cache");
});

test("without library keys the rival lookup has no Meta or TikTok calls", async () => {
  const { calls, call } = await world();
  const body = (await (await call({ competitor: "rival.com" })).json()).competitorAds;
  assert.deepEqual(body.competitor.libraries, { meta: { on: false }, tiktok: { on: false } });
  assert.ok(!calls.some((url) => ["graph.facebook.com", "open.tiktokapis.com"].includes(new URL(url).hostname)));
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
