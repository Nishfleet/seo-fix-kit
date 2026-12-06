import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  DAILY_DEPTH,
  DEEP_DEPTH,
  LIVE_COST_USD,
  QUEUED_DAILY_COST_USD,
  QUEUED_DEEP_COST_USD,
  RANK_SHARE,
  queuedCost,
  rankPlan
} from "../shared/rank-plan.js";
import { rankDrops } from "../shared/serp-insights.js";
import {
  collectRankTasks,
  queueDailyRankChecks,
  queueRankChecks,
  saveDailyRankSettings
} from "../worker/lib/rank-queue.js";
import { createAllowance } from "../shared/spend-budget.js";
import { rankTrackingForAudit } from "../worker/lib/rank-tracking.js";
import { rankDepthFor } from "../worker/routes/rank-depth.js";
import { createTestD1 } from "./support/d1.mjs";

const PLANS = ["fix_pack", "proof_monitoring", "agency_workspace"];

const CEILING_PROBE = 1e6;

function priced(plan, provider, counts) {
  const weeks = plan === "fix_pack" ? 1 : 4.35;
  const units = { keywords: LIVE_COST_USD[provider] * weeks };
  if (provider === "dataforseo") {
    units.deep = QUEUED_DEEP_COST_USD * weeks;
    if (plan !== "fix_pack") units.daily = QUEUED_DAILY_COST_USD * 31;
  }
  const usd = Object.entries(units).reduce((sum, [field, unit]) => sum + counts[field] * unit, 0);
  return { units, usd };
}

test("a rank plan stays inside its share, leaves less than one check unspent, and never tracks less with more budget", () => {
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
        const share = low * RANK_SHARE;
        const { units, usd } = priced(plan, provider, small);
        assert.ok(usd <= share + 1e-6, `${plan} ${provider} ${low}: ${usd} > ${share}`);
        const ceilings = rankPlan(plan, { budgetUsd: CEILING_PROBE, provider });
        for (const [field, unit] of Object.entries(units)) {
          const room = field === "keywords" ? ceilings.keywords : Math.min(ceilings[field], small.keywords);
          if (small[field] < room)
            assert.ok(share - usd < unit + 1e-6, `${plan} ${provider} ${low} wastes on ${field}`);
        }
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

test("a keyword the provider refuses is never charged, and only queued checks reach the spend row", async () => {
  const db = createTestD1();
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db };
  const allowance = createAllowance(1, 0);
  const fetcher = async (url, init) => {
    const tasks = JSON.parse(String(init.body));
    return Response.json({
      tasks: tasks.map((task, index) =>
        task.keyword === "refused" ? { status_code: 40501 } : { id: `ok-${index}`, status_code: 20100 }
      )
    });
  };
  const result = await queueRankChecks(
    env,
    {
      ownerEmail: "pro@x.co",
      domain: "site.com",
      market: "US",
      keywords: ["fine", "refused", "also fine"],
      depth: DAILY_DEPTH,
      kind: "daily",
      allowance
    },
    { fetcher, now: Date.parse("2026-12-05T10:00:00Z") }
  );
  const rows = (await db.prepare("SELECT keyword FROM rank_tasks").all()).results;
  assert.equal(result.queued, rows.length);
  assert.deepEqual(rows.map((row) => row.keyword).sort(), ["also fine", "fine"]);
  assert.equal(allowance.calls, rows.length);
  assert.ok(Math.abs(allowance.used - rows.length * queuedCost(DAILY_DEPTH)) < 1e-9);

  const down = createAllowance(1, 0);
  const offline = await queueRankChecks(
    env,
    {
      ownerEmail: "pro@x.co",
      domain: "other.com",
      market: "US",
      keywords: ["a"],
      depth: 100,
      kind: "deep",
      allowance: down
    },
    { fetcher: async () => new Response("down", { status: 503 }), now: Date.parse("2026-12-05T10:00:00Z") }
  );
  assert.deepEqual([offline.queued, down.calls, down.used], [0, 0, 0]);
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
  const emails = [];
  const env = {
    DATAFORSEO_LOGIN: "l",
    DATAFORSEO_PASSWORD: "p",
    REPORTS: memoryBucket(),
    WAITLIST_DB: db,
    SEOFIXKIT_EMAIL_FROM: "alerts@seofixkit.com",
    EMAIL: { send: async (message) => (emails.push(message), { messageId: "m1" }) }
  };
  const posted = [];
  const deepPosition = 37;
  let liveBest = 1;
  const dailyPosition = 9;
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.endsWith("/organic/live/advanced")) {
      const [task] = JSON.parse(String(init.body));
      const urls =
        task.keyword === "best crm"
          ? Array.from({ length: 10 }, (_, i) => (i + 1 === liveBest ? "https://site.com/crm" : `https://r${i}.com/`))
          : ["https://big.com/p"];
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
  assert.ok(depth.plan.daily > 0);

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
  assert.equal(emails.length, 1, "the daily drop emails the owner once");

  const spent = await db
    .prepare("SELECT SUM(usd) AS usd FROM vendor_spend WHERE owner_email = ?")
    .bind("pro@x.co")
    .first();
  const queuedRows = (await db.prepare("SELECT depth, kind FROM rank_tasks").all()).results;
  const dailySpend = await db
    .prepare("SELECT usd, calls FROM vendor_spend WHERE owner_email = ? AND vendor = 'dataforseo-rank-queue'")
    .bind("pro@x.co")
    .first();
  const dailyRows = queuedRows.filter((row) => row.kind === "daily");
  assert.equal(dailySpend.calls, dailyRows.length);
  assert.ok(Math.abs(dailySpend.usd - dailyRows.reduce((sum, row) => sum + queuedCost(row.depth), 0)) < 1e-9);
  assert.ok(spent.usd >= result.cost.usd + dailySpend.usd - 1e-9);
  assert.ok(spent.usd <= 5, "inside the Pro allowance");

  liveBest = 9;
  env.REPORTS = memoryBucket();
  const later = await rankTrackingForAudit(env, job, {
    keywordRows: [{ keyword: "best crm" }],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher,
    now: tomorrow + 7_200_000
  });
  assert.equal(later.status, "ready");
  assert.ok(Array.isArray(later.drops?.rows));
  assert.equal(later.keywords.find((row) => row.keyword === "best crm").position, 9);
  assert.ok(
    !(later.drops?.rows || []).some((row) => row.keyword === "best crm"),
    "a drop the daily check already reported is not reported again by the next audit"
  );
});
