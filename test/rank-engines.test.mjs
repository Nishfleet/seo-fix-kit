import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { QUEUED_PAGE_COST_USD } from "../shared/rank-plan.js";
import { cleanEngines, engineMarket, engineOfMarket } from "../shared/rank-engines.js";
import { collectRankTasks, engineCost } from "../worker/lib/rank-queue.js";
import { resetLinkGraphCache } from "../worker/lib/link-graph.js";
import { rankEnginesFor, rankTrackingForAudit, saveRankDevices, saveRankEngines } from "../worker/lib/rank-tracking.js";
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

const organic = (urls) => ({
  tasks: [
    {
      status_code: 20000,
      result: [{ items: urls.map((url, index) => ({ type: "organic", rank_group: index + 1, url })) }]
    }
  ]
});

test("property: engine choices only keep Bing and Yahoo, and markets round-trip", () => {
  fc.assert(
    fc.property(fc.array(fc.constantFrom("bing", "yahoo", "google", "BING", " yahoo", "duck", "")), (list) => {
      const engines = cleanEngines(list);
      assert.ok(engines.every((engine) => ["bing", "yahoo"].includes(engine)));
      assert.equal(new Set(engines).size, engines.length);
      for (const engine of engines) assert.equal(engineOfMarket(engineMarket("US", engine)), engine);
    })
  );
  assert.equal(engineOfMarket("US:mobile"), "google");
  assert.equal(engineMarket("US", "google"), "US");
  assert.equal(engineCost("bing", 10), QUEUED_PAGE_COST_USD);
  assert.equal(engineCost("yahoo", 10), QUEUED_PAGE_COST_USD * 2, "Yahoo pages hold fewer than 10 results");
});

test("Bing positions are queued after an audit, kept apart from Google, shown in the report and alert on drops", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const now = Date.parse("2026-12-06T10:00:00Z");
  const emails = [];
  const env = {
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    AI_MODE_TRACKING: "false",
    REPORTS: memoryBucket(),
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (emails.push(message), { messageId: "m1" }) }
  };
  await saveRankDevices(env, "owner@site.com", "site.com", "mobile");
  await saveRankEngines(env, "owner@site.com", "site.com", ["bing"]);
  assert.deepEqual(await rankEnginesFor(env, "owner@site.com", "site.com"), ["bing"]);
  const posted = [];
  let bingPosition = 2;
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.includes("/serp/google/organic/live")) return Response.json(organic(["https://site.com/g"]));
    if (href.endsWith("/task_post")) {
      const tasks = JSON.parse(String(init.body));
      const engine = href.split("/serp/")[1].split("/")[0];
      tasks.forEach((task) => posted.push({ ...task, engine }));
      return Response.json({
        tasks: tasks.map((_, index) => ({ id: `t-${posted.length - tasks.length + index}`, status_code: 20100 }))
      });
    }
    assert.match(href, /\/serp\/bing\/organic\/task_get\/advanced\//);
    const urls = Array.from({ length: 10 }, (_, i) =>
      i + 1 === bingPosition ? "https://site.com/b" : `https://rival${i}.com/`
    );
    return Response.json(organic(urls));
  };
  const job = { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" };
  const input = { keywordRows: [{ keyword: "best crm" }], searchConsoleRows: [], competitorUrls: [], fetcher };
  const first = await rankTrackingForAudit(env, job, { ...input, now });
  assert.equal(first.depth.engineQueued, 1);
  assert.deepEqual(
    posted.map((task) => [task.engine, task.keyword, task.device, task.os, task.tag]),
    [["bing", "best crm", "desktop", undefined, "bing"]],
    "Bing checks go to the Bing endpoint on desktop, whatever the Google device"
  );
  assert.equal(first.engines[0].summary.waiting, 1);

  assert.deepEqual(await collectRankTasks(env, { fetcher, now: now + 120_000 }), { collected: 1 });
  const stored = (await db.prepare("SELECT market, position FROM serp_snapshots ORDER BY market").all()).results;
  assert.deepEqual(
    stored.map((row) => [row.market, row.position]),
    [
      ["US", 1],
      ["US:bing", 2]
    ]
  );
  assert.equal(emails.length, 0);

  bingPosition = 9;
  const later = now + 86_400_000;
  const second = await rankTrackingForAudit(env, job, { ...input, now: later });
  assert.equal(second.depth.engineQueued, 1);
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: later + 120_000 }), { collected: 1 });
  assert.equal(emails.length, 1, "a Bing drop emails the owner");
  assert.match(emails[0].subject, /on Bing for site\.com/);

  const third = await rankTrackingForAudit(env, job, { ...input, now: later + 7_200_000 });
  const [bing] = third.engines;
  assert.equal(bing.label, "Bing");
  assert.deepEqual([bing.rows[0].position, bing.rows[0].previousPosition, bing.rows[0].change], [9, 2, -7]);
  assert.equal(bing.summary.waiting, 0);
  assert.equal(third.keywords[0].position, 1, "Google positions stay Google's");
});

test("engines stay off without the queue and a cleared list stops them", async () => {
  resetLinkGraphCache();
  const db = createTestD1();
  const env = { SERPER_API_KEY: "key", REPORTS: memoryBucket(), WAITLIST_DB: db };
  await saveRankEngines(env, "owner@site.com", "site.com", ["bing", "yahoo"]);
  const fetcher = async () => Response.json({ organic: [{ link: "https://site.com/", position: 1 }] });
  const result = await rankTrackingForAudit(
    env,
    { owner_email: "owner@site.com", access_mode: "founder-override", target_url: "https://site.com/" },
    { keywordRows: [{ keyword: "best crm" }], searchConsoleRows: [], competitorUrls: [], fetcher }
  );
  assert.deepEqual(result.engines, []);
  await saveRankEngines(env, "owner@site.com", "site.com", []);
  assert.deepEqual(await rankEnginesFor(env, "owner@site.com", "site.com"), []);
});
