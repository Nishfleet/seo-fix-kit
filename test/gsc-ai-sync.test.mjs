import assert from "node:assert/strict";
import test from "node:test";

test("Search Console API generative AI days win over imported ones, survive imports and clears, and respread periods", async () => {
  const { analyzeGscAiPerformance } = await import("../shared/ai-search-performance.js");
  const { saveAiSearchImport, clearAiSearchImports, aiSearchHistory } =
    await import("../worker/routes/ai-search-performance.js");
  const { syncGenerativeAiDays } = await import("../worker/lib/gsc-ai-sync.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  const owner = "o@acme.com";
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const read = (csv) => analyzeGscAiPerformance(csv, { today: "2026-12-10" });
  const stored = (from, to) =>
    db
      .rows(
        "SELECT day, impressions, clicks, estimated, origin FROM gsc_ai_history WHERE day >= ? AND day <= ? ORDER BY day",
        from,
        to
      )
      .map((row) => `${row.day.slice(5)}:${row.impressions}${row.estimated ? "~" : ""}${row.origin ? "@" : ""}`)
      .join(" ");
  await saveAiSearchImport(env, owner, "acme.com", "google", await read("Date,Clicks,Impressions\n2026-11-02,1,500\n"));
  await saveAiSearchImport(env, owner, "acme.com", "google", await read("Week,Clicks,Impressions\n2026-11-23,0,700\n"));
  assert.equal(stored("2026-11-23", "2026-11-24"), "11-23:100~ 11-24:100~");

  const requests = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const request = JSON.parse(String(init.body));
    requests.push({ url: String(url), ...request });
    return new Response(
      JSON.stringify({
        rows: [
          { keys: ["2026-11-02"], clicks: 4, impressions: 40 },
          { keys: ["2026-11-23"], clicks: 1, impressions: 210 },
          { keys: ["2026-11-24"], clicks: 0, impressions: 70 }
        ]
      }),
      { headers: { "content-type": "application/json" } }
    );
  };
  try {
    const site = { owner_email: owner, target_host: "www.acme.com", gsc_site_url: "sc-domain:acme.com" };
    const now = Date.parse("2026-11-28T20:00:00Z");
    const result = await syncGenerativeAiDays(env, site, "ya29", now);
    assert.deepEqual(result, { days: 192, from: "2026-05-18", to: "2026-11-25" });
    assert.equal(requests[0].scope, "GENERATIVE_AI", "the API's own scope value");
    assert.equal(requests[0].type, "web");
    assert.match(requests[0].url, /sites\/sc-domain%3Aacme\.com\/searchAnalytics\/query$/);
    assert.equal(stored("2026-11-02", "2026-11-02"), "11-02:40@", "the API day replaces the imported one");
    assert.equal(
      stored("2026-11-23", "2026-11-29"),
      "11-23:210@ 11-24:70@ 11-25:0@ 11-26:105~ 11-27:105~ 11-28:105~ 11-29:105~",
      "the imported week's total is spread again over the days the API has not reached"
    );

    await saveAiSearchImport(
      env,
      owner,
      "acme.com",
      "google",
      await read("Date,Clicks,Impressions\n2026-11-02,9,999\n")
    );
    assert.equal(stored("2026-11-02", "2026-11-02"), "11-02:40@", "a later import never overwrites an API day");

    const history = (await aiSearchHistory(env, owner, "acme.com")).google;
    assert.deepEqual(
      { days: history.api.days, first: history.api.first, last: history.api.last },
      { days: 192, first: "2026-05-18", last: "2026-11-25" }
    );

    await clearAiSearchImports(env, owner, "acme.com", { source: "google" });
    assert.equal(
      stored("2026-11-23", "2026-11-29"),
      "11-23:210@ 11-24:70@ 11-25:0@",
      "clearing imports keeps API days"
    );

    requests.length = 0;
    await syncGenerativeAiDays(env, site, "ya29", now + 86_400_000);
    assert.equal(
      requests[0].startDate,
      "2026-11-18",
      "later runs re-read the last week for Search Console corrections"
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("the query API takes the generative AI scope and lists social accounts as platform properties", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  const { app } = await import("../worker/index.js");
  const { saveGoogleConnection } = await import("../worker/lib/google.js");
  const { platformProperty } = await import("../shared/search-data.js");
  const { createTestD1 } = await import("./support/d1.mjs");
  assert.deepEqual(platformProperty("sc-creator-profile:tiktok.com/user/xyz"), {
    platform: "TikTok",
    handle: "tiktok.com/user/xyz"
  });
  assert.equal(platformProperty("sc-creator-profile:https://www.youtube.com/@acme").platform, "YouTube");
  assert.equal(platformProperty("sc-domain:x.com"), null);

  const owner = "owner@scope.example";
  const db = createTestD1();
  const stamp = new Date().toISOString();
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
    source: "dodo_subscription",
    created_at: stamp,
    updated_at: stamp
  });
  const env = {
    WAITLIST_DB: db,
    GOOGLE_OAUTH_CLIENT_ID: "client",
    GOOGLE_OAUTH_CLIENT_SECRET: "secret",
    GOOGLE_TOKEN_KEY: randomBytes(32).toString("base64url")
  };
  await saveGoogleConnection(env, owner, {
    refreshToken: "refresh",
    scope: "https://www.googleapis.com/auth/webmasters.readonly",
    googleEmail: "owner@gmail.example"
  });
  const asked = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    const reply = (value) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
    if (href.startsWith("https://oauth2.googleapis.com/token")) return reply({ access_token: "ya29" });
    if (href.endsWith("/sites"))
      return reply({
        siteEntry: [
          { siteUrl: "sc-domain:acme.com", permissionLevel: "siteOwner" },
          { siteUrl: "sc-creator-profile:tiktok.com/user/acme", permissionLevel: "siteOwner" }
        ]
      });
    if (href.includes("/searchAnalytics/query")) {
      asked.push(JSON.parse(String(init.body)));
      return reply({ rows: [{ keys: ["2026-11-20"], clicks: 3, impressions: 90, ctr: 0.0333, position: 1 }] });
    }
    throw new Error(`unexpected ${href}`);
  };
  const call = (path, body) =>
    app.fetch(
      new Request(`https://seofixkit.com${path}`, {
        method: body ? "POST" : "GET",
        headers: {
          authorization: `Bearer ${secret}`,
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined
      }),
      env,
      { waitUntil() {}, passThroughOnException() {} }
    );
  try {
    const properties = await (await call("/v1/search-console/properties")).json();
    assert.deepEqual(
      properties.properties.map((row) => [row.kind, row.platform || ""]),
      [
        ["website", ""],
        ["platform", "TikTok"]
      ]
    );

    const ai = await call("/v1/search-console/query", {
      site: "sc-domain:acme.com",
      scope: "generativeAi",
      startDate: "2026-01-01",
      endDate: "2026-11-30"
    });
    const body = await ai.json();
    assert.equal(ai.status, 200, JSON.stringify(body));
    assert.equal(asked[0].scope, "GENERATIVE_AI");
    assert.deepEqual(asked[0].dimensions, ["date"], "dates by default, since the scope has no query text");
    assert.equal(asked[0].startDate, "2026-05-18", "the range starts when Google's AI data does");
    assert.equal(body.scope, "generativeAi");
    assert.equal(body.rows[0].position, undefined, "no position for AI features");

    const withQuery = await call("/v1/search-console/query", {
      site: "sc-domain:acme.com",
      scope: "generativeAi",
      dimensions: ["query"]
    });
    assert.equal(withQuery.status, 400);
    assert.equal((await withQuery.json()).field, "dimensions");
    const images = await call("/v1/search-console/query", {
      site: "sc-domain:acme.com",
      scope: "generativeAi",
      searchType: "image"
    });
    assert.equal(images.status, 400);

    const platform = await call("/v1/search-console/query", {
      site: "sc-creator-profile:tiktok.com/user/acme",
      period: "28d"
    });
    assert.equal(platform.status, 200);
    assert.equal(asked.at(-1).scope, undefined, "the overall scope sends none");
  } finally {
    globalThis.fetch = realFetch;
  }
});
