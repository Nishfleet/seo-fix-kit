import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import { DAILY_DEPTH, DEEP_DEPTH, RANK_SHARE, rankPlan } from "../shared/rank-plan.js";
import { rankDrops } from "../shared/serp-insights.js";
import { collectRankTasks, queueDailyRankChecks, saveDailyRankSettings } from "../worker/lib/rank-queue.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";
import { rankDepthFor } from "../worker/routes/rank-depth.js";
import { createTestD1 } from "./support/d1.mjs";

const PLANS = ["fix_pack", "proof_monitoring", "agency_workspace"];

test("a rank plan never projects more than its share of the monthly allowance, and more budget never tracks less", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...PLANS),
      fc.double({ min: 0, max: 500, noNaN: true }),
      fc.double({ min: 0, max: 500, noNaN: true }),
      fc.constantFrom("dataforseo", "serper"),
      (plan, a, b, provider) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        const small = rankPlan(plan, { budgetUsd: low, provider });
        const big = rankPlan(plan, { budgetUsd: high, provider });
        assert.ok(small.monthlyUsd <= low * RANK_SHARE + 1e-6, `${plan} ${low} ${small.monthlyUsd}`);
        assert.ok(small.deep <= small.keywords && small.daily <= small.keywords);
        for (const field of ["keywords", "deep", "daily"]) assert.ok(big[field] >= small[field], field);
        if (provider === "serper") assert.equal(small.deep + small.daily, 0);
        if (plan === "fix_pack") assert.equal(small.daily, 0);
      }
    )
  );
  assert.deepEqual(rankPlan(""), { keywords: 0, deep: 0, daily: 0, depth: 10, monthlyUsd: 0 });
  assert.ok(rankPlan("proof_monitoring").keywords > 50, "Pro tracks more than the old cap of 50");
});

test("a keyword that was past the top 10 is not a drop when a top-10 check misses it", () => {
  const before = [{ keyword: "crm", position: 37, checkedAt: "2026-12-01T00:00:00Z" }];
  assert.deepEqual(rankDrops(before, [{ keyword: "crm", position: 0, depth: 10 }], 3), []);
  const lost = rankDrops(before, [{ keyword: "crm", position: 0, depth: 100 }], 3);
  assert.deepEqual(
    lost.map((row) => [row.from, row.to, row.depth]),
    [[37, 0, 100]]
  );
  assert.equal(rankDrops([{ ...before[0], position: 4 }], [{ keyword: "crm", position: 9, depth: 30 }], 3).length, 1);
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

const organic = (urls) => urls.map((url, index) => ({ type: "organic", rank_group: index + 1, url }));
const payload = (items, status = 20000) => ({ tasks: [{ status_code: status, result: [{ items }] }] });

test("keywords outside the top 10 are checked to 100 in the queue, daily checks follow, and both stay in the allowance", async () => {
  const db = createTestD1();
  const now = Date.parse("2026-12-05T10:00:00Z");
  db.insert("offer_entitlements", {
    id: "e1",
    owner_email: "pro@x.co",
    offer_key: "proof_monitoring",
    status: "active",
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const posted = [];
  const deepPosition = 37;
  const dailyPosition = 9;
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.endsWith("/organic/live/advanced")) {
      const [task] = JSON.parse(String(init.body));
      const urls =
        task.keyword === "best crm" ? ["https://site.com/crm", "https://rival.com/x"] : ["https://big.com/p"];
      return Response.json(payload(organic(urls)));
    }
    if (href.endsWith("/organic/task_post")) {
      const tasks = JSON.parse(String(init.body));
      posted.push(...tasks);
      return Response.json({
        tasks: tasks.map((task, index) => ({ id: `t-${posted.length - tasks.length + index}`, status_code: 20100 }))
      });
    }
    const id = href.split("/").pop();
    const task = posted[Number(id.split("-")[1])];
    const position = task.tag === "daily" ? dailyPosition : deepPosition;
    const urls = Array.from({ length: task.depth }, (_, i) =>
      i + 1 === position ? "https://site.com/landing" : `https://other${i}.com/`
    );
    return Response.json(payload(organic(urls)));
  };
  const job = { owner_email: "pro@x.co", target_url: "https://site.com/" };
  const result = await rankTrackingForAudit(env, job, {
    keywordRows: [{ keyword: "best crm" }, { keyword: "crm pricing" }],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher,
    now
  });
  assert.equal(result.depth.deepQueued, 1);
  assert.deepEqual(
    posted.map((task) => [task.keyword, task.depth, task.tag]),
    [["crm pricing", DEEP_DEPTH, "deep"]]
  );

  assert.deepEqual(await collectRankTasks(env, { fetcher, now: now + 30_000 }), { collected: 0 }, "too soon");
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: now + 120_000 }), { collected: 1 });
  const report = { url: "https://site.com/", rankTracking: result };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  let depth = await rankDepthFor(env, who, report, now + 180_000);
  const pricing = depth.rows.find((row) => row.keyword === "crm pricing");
  assert.deepEqual([pricing.position, pricing.depth, pricing.url], [37, DEEP_DEPTH, "https://site.com/landing"]);
  assert.equal(depth.plan.daily, rankPlan("proof_monitoring").daily);

  await saveDailyRankSettings(env, {
    ownerEmail: "pro@x.co",
    accessMode: "",
    domain: "site.com",
    market: "US",
    enabled: true,
    keywords: ["best crm", "crm pricing"]
  });
  const tomorrow = now + 86_400_000;
  assert.equal((await queueDailyRankChecks(env, { fetcher, now: tomorrow })).queued, 2);
  assert.equal((await queueDailyRankChecks(env, { fetcher, now: tomorrow + 3_600_000 })).sites, 0, "once a day");
  assert.ok(posted.slice(1).every((task) => task.depth === DAILY_DEPTH && task.tag === "daily"));
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: tomorrow + 120_000 }), { collected: 2 });
  depth = await rankDepthFor(env, who, report, tomorrow + 180_000);
  const best = depth.rows.find((row) => row.keyword === "best crm");
  assert.deepEqual([best.position, best.change, best.daily, best.history.length], [9, -8, true, 2]);

  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ?")
    .bind("pro@x.co")
    .first();
  const liveAndAiMode = 2 * 0.003 + 2 * 0.004;
  assert.ok(Math.abs(spent.usd - (liveAndAiMode + 0.006 + 2 * 0.0018)) < 1e-9, String(spent.usd));
});
