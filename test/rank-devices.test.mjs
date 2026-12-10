import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { devicePlan, mobileMarket } from "../shared/rank-devices.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { rankTrackingForAudit, saveRankDevices } from "../worker/lib/rank-tracking.js";
import { queueDailyRankChecks, saveDailyRankSettings } from "../worker/lib/rank-queue.js";
import { createTestD1 } from "./support/d1.mjs";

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

const organic = (links) => ({
  tasks: [
    {
      status_code: 20000,
      result: [{ items: links.map((url, index) => ({ type: "organic", rank_group: index + 1, url, title: "t" })) }]
    }
  ]
});

test("property: device choices never spend more checks than the plan allows", () => {
  fc.assert(
    fc.property(
      fc.constantFrom("desktop", "mobile", "both", "tablet", ""),
      fc.integer({ min: 0, max: 2000 }),
      fc.boolean(),
      (devices, cap, ready) => {
        const plan = devicePlan(devices, cap, ready);
        assert.ok(plan.keywords + plan.mobile <= cap);
        assert.ok(plan.mobile <= plan.keywords);
        if (!ready || !["mobile", "both"].includes(devices))
          assert.deepEqual(plan, { devices: "desktop", primary: "desktop", keywords: cap, mobile: 0 });
        if (ready && devices === "both") assert.equal(plan.keywords + plan.mobile, cap);
      }
    )
  );
  assert.deepEqual(devicePlan("both", 50), { devices: "both", primary: "desktop", keywords: 25, mobile: 25 });
  assert.deepEqual(devicePlan("mobile", 20), { devices: "mobile", primary: "mobile", keywords: 20, mobile: 0 });
});

test("desktop and mobile positions are checked, priced and kept apart", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const calls = [];
  const fetcher = async (url, init) => {
    const [task] = JSON.parse(String(init.body));
    calls.push({ keyword: task.keyword, device: task.device, os: task.os });
    const own = task.device === "mobile" ? "https://site.com/m" : "https://site.com/d";
    const links = ["https://rival.com/1", "https://rival.com/2"];
    links.splice(task.device === "mobile" ? 0 : 1, 0, own);
    return Response.json(organic(task.keyword === "crm login" ? links.slice(1) : links));
  };
  const env = {
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    AI_MODE_TRACKING: "false",
    REPORTS: memoryBucket(),
    WAITLIST_DB: db
  };
  await saveRankDevices(env, "owner@site.com", "site.com", "both");
  const input = {
    keywordRows: [{ keyword: "best crm" }, { keyword: "crm login" }],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher
  };
  const job = { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" };
  const result = await rankTrackingForAudit(env, job, input);
  assert.equal(result.devices, "both");
  assert.deepEqual(calls.map((call) => `${call.keyword}/${call.device}/${call.os || ""}`).sort(), [
    "best crm/desktop/",
    "best crm/mobile/android",
    "crm login/desktop/",
    "crm login/mobile/android"
  ]);
  const best = result.keywords.find((row) => row.keyword === "best crm");
  assert.deepEqual([best.position, best.mobile.position, best.mobile.url], [2, 1, "https://site.com/m"]);
  assert.equal(result.cost.calls, 4);
  assert.deepEqual([result.mobileSummary.top3, result.mobileSummary.notInTop10], [1, 1]);
  const rows = (await db.prepare(`SELECT market, keyword, position FROM serp_snapshots ORDER BY market, keyword`).all())
    .results;
  assert.deepEqual(
    rows.map((row) => [row.market, row.keyword, row.position]),
    [
      ["US", "best crm", 2],
      ["US", "crm login", 1],
      [mobileMarket("US"), "best crm", 1],
      [mobileMarket("US"), "crm login", 0]
    ]
  );

  calls.length = 0;
  await saveRankDevices(env, "owner@site.com", "site.com", "mobile");
  const mobileOnly = await rankTrackingForAudit({ ...env, REPORTS: memoryBucket() }, job, input);
  assert.equal(mobileOnly.device, "mobile");
  assert.ok(calls.every((call) => call.device === "mobile"));
  assert.equal(mobileOnly.keywords[0].mobile, null);
});

test("without DataForSEO a mobile choice falls back to desktop and says so", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket(), WAITLIST_DB: db };
  await saveRankDevices(env, "owner@site.com", "site.com", "both");
  const fetcher = async () => Response.json({ organic: [{ link: "https://site.com/", position: 1 }] });
  const result = await rankTrackingForAudit(
    env,
    { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" },
    { keywordRows: [{ keyword: "best crm" }], searchConsoleRows: [], competitorUrls: [], fetcher }
  );
  assert.equal(result.devices, "desktop");
  assert.match(result.warnings.join(" "), /Mobile positions need the DataForSEO/);
  assert.equal(result.keywords[0].mobile, null);
});

test("with desktop and mobile, every busy keyword gets a Google check after the audit or each day", async () => {
  for (const devices of ["desktop", "both"]) {
    resetLinkGraphCache();
    const db = createTestD1();
    const env = {
      DATAFORSEO_LOGIN: "l",
      DATAFORSEO_PASSWORD: "p",
      AI_MODE_TRACKING: "false",
      REPORTS: memoryBucket(),
      WAITLIST_DB: db
    };
    const at = new Date().toISOString();
    db.insert("offer_entitlements", {
      id: "e1",
      owner_email: "owner@site.com",
      offer_key: "proof_monitoring",
      status: "active",
      created_at: at,
      updated_at: at
    });
    await saveRankDevices(env, "owner@site.com", "site.com", devices);
    const keywords = Array.from({ length: 120 }, (_, i) => `widget ${i}`);
    await saveDailyRankSettings(env, {
      ownerEmail: "owner@site.com",
      accessMode: "",
      domain: "site.com",
      market: "US",
      enabled: true,
      keywords
    });
    const live = new Set();
    const posted = [];
    const fetcher = async (url, init) => {
      const body = JSON.parse(String(init.body));
      if (String(url).includes("task_post")) {
        posted.push(...body);
        return Response.json({ tasks: body.map((_, i) => ({ status_code: 20100, id: `t${posted.length}-${i}` })) });
      }
      live.add(body[0].keyword);
      return Response.json(organic(["https://site.com/", "https://rival.com/"]));
    };
    await rankTrackingForAudit(
      env,
      { owner_email: "owner@site.com", access_mode: "", target_url: "https://site.com/" },
      {
        keywordRows: keywords.map((keyword, i) => ({ keyword, volume: 1000 - i })),
        searchConsoleRows: [],
        competitorUrls: [],
        fetcher
      }
    );
    await queueDailyRankChecks(env, { fetcher });
    const checked = new Set([...live, ...posted.map((task) => task.keyword)]);
    assert.deepEqual(
      keywords.filter((keyword) => !checked.has(keyword)),
      [],
      `${devices}: every tracked keyword is checked somewhere`
    );
  }
});
