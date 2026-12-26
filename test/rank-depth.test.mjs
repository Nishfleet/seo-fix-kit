import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {
  DAILY_DEPTH,
  RANK_ADDON_DAILY,
  RANK_ADDON_USD,
  RANK_SHARE,
  WEEKLY_DEPTH,
  queuedCost,
  rankCost,
  rankPlan,
  unitCosts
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

test("a rank plan stays inside its share, never tracks less with more budget, and keeps Pro near $3 a month", () => {
  fc.assert(
    fc.property(
      fc.constantFrom(...PLANS),
      fc.double({ min: 0, max: 500, noNaN: true }),
      fc.double({ min: 0, max: 500, noNaN: true }),
      fc.constantFrom("dataforseo", "serper"),
      fc.boolean(),
      (plan, a, b, provider, dailyAddon) => {
        const [low, high] = a <= b ? [a, b] : [b, a];
        const small = rankPlan(plan, { budgetUsd: low, provider, dailyAddon });
        const big = rankPlan(plan, { budgetUsd: high, provider, dailyAddon });
        const extra = dailyAddon && plan !== "fix_pack" && provider === "dataforseo" ? RANK_ADDON_USD : 0;
        const share = low > 0 ? low * RANK_SHARE + extra : 0;
        assert.ok(rankCost(small, unitCosts(plan, provider)) <= share + 1e-6, `${plan} ${provider} ${low}`);
        assert.ok(small.live <= small.keywords && small.daily <= small.keywords && small.deep <= small.keywords);
        for (const field of ["live", "keywords", "daily"]) assert.ok(big[field] >= small[field], field);
        if (provider === "serper") assert.equal(small.deep + small.daily, 0);
        if (plan === "fix_pack") assert.equal(small.daily, 0);
      }
    )
  );
  assert.deepEqual(rankPlan(""), { live: 0, keywords: 0, deep: 0, daily: 0, depth: 10, monthlyUsd: 0 });
  const pro = rankPlan("proof_monitoring");
  assert.deepEqual([pro.live, pro.keywords, pro.daily, pro.deep], [25, 300, 100, 0]);
  assert.ok(pro.monthlyUsd >= 2 && pro.monthlyUsd <= 3, `Pro costs ${pro.monthlyUsd} a month`);
  const addon = rankPlan("proof_monitoring", { dailyAddon: true });
  assert.equal(addon.daily, RANK_ADDON_DAILY);
  assert.ok(addon.monthlyUsd <= RANK_ADDON_USD + 5 * RANK_SHARE, "the add-on pays for its own checks");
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

test("Google rank checks ask DataForSEO not to re-fetch poisoned results, and other engines send no such flag", async () => {
  const db = createTestD1();
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", WAITLIST_DB: db };
  const bodies = {};
  const fetcher = async (url, init) => {
    const tasks = JSON.parse(String(init.body));
    bodies[String(url).split("/")[5]] = tasks;
    return Response.json({ tasks: tasks.map((_, index) => ({ id: `${index}`, status_code: 20100 })) });
  };
  for (const engine of ["google", "bing"]) {
    await queueRankChecks(
      env,
      {
        ownerEmail: "pro@x.co",
        domain: `${engine}.site.com`,
        market: "US",
        engine,
        keywords: ["one"],
        depth: DAILY_DEPTH,
        kind: "daily",
        allowance: createAllowance(1, 0)
      },
      { fetcher, now: Date.parse("2026-12-05T10:00:00Z") }
    );
  }
  assert.equal(bodies.google[0].resolve_poisoned_results, false);
  assert.equal("resolve_poisoned_results" in bodies.bing[0], false);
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

test("keywords past the live set are checked weekly in the queue, daily checks follow, and both stay in the allowance", async () => {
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
  const weeklyPosition = 7;
  let liveBest = 1;
  const dailyPosition = 9;
  const liveTasks = [];
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.endsWith("/organic/live/advanced")) {
      const [task] = JSON.parse(String(init.body));
      liveTasks.push(task);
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
    const position = task.tag === "daily" ? dailyPosition : weeklyPosition;
    const urls = Array.from({ length: task.depth }, (_, i) =>
      i + 1 === position ? "https://site.com/landing" : `https://other${i}.com/`
    );
    return Response.json(payload(organic(urls)));
  };
  const job = { owner_email: "pro@x.co", target_url: "https://site.com/" };
  const result = await rankTrackingForAudit(env, job, {
    keywordRows: [
      { keyword: "best crm" },
      ...Array.from({ length: 24 }, (_, i) => ({ keyword: `best crm ${i}` })),
      { keyword: "crm pricing" }
    ],
    searchConsoleRows: [],
    competitorUrls: [],
    fetcher,
    now
  });
  assert.equal(result.keywords.length, 25, "the busiest 25 are checked live");
  assert.ok(liveTasks.length > 0 && liveTasks.every((task) => task.resolve_poisoned_results === false));
  assert.equal(result.depth.weeklyQueued, 1);
  assert.deepEqual(
    posted.map((task) => [task.keyword, task.depth, task.tag]),
    [["crm pricing", WEEKLY_DEPTH, "weekly"]]
  );

  assert.deepEqual(await collectRankTasks(env, { fetcher, now: now + 30_000 }), { collected: 0 }, "too soon");
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: now + 120_000 }), { collected: 1 });
  const report = { url: "https://site.com/", rankTracking: result };
  const who = { ownerEmail: "pro@x.co", accessMode: "" };
  let depth = await rankDepthFor(env, who, report, now + 180_000);
  const pricing = depth.rows.find((row) => row.keyword === "crm pricing");
  assert.deepEqual([pricing.position, pricing.depth, pricing.url], [7, WEEKLY_DEPTH, "https://site.com/landing"]);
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

test("with desktop and mobile chosen, the daily lane checks both and mobile drops alert as mobile", async () => {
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
  db.insert("rank_device_sites", {
    owner_email: "pro@x.co",
    site_domain: "site.com",
    devices: "both",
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
  let mobilePosition = 2;
  const fetcher = async (url, init) => {
    const href = String(url);
    if (href.endsWith("/organic/task_post")) {
      const tasks = JSON.parse(String(init.body));
      posted.push(...tasks);
      return Response.json({
        tasks: tasks.map((task, index) => ({ id: `t-${posted.length - tasks.length + index}`, status_code: 20100 }))
      });
    }
    const task = posted[Number(href.split("/").pop().split("-")[1])];
    const position = task.device === "mobile" ? mobilePosition : 3;
    const urls = Array.from({ length: task.depth }, (_, i) =>
      i + 1 === position ? "https://site.com/landing" : `https://other${i}.com/`
    );
    return Response.json(payload(organic(urls)));
  };
  await saveDailyRankSettings(env, {
    ownerEmail: "pro@x.co",
    accessMode: "",
    domain: "site.com",
    market: "US",
    enabled: true,
    keywords: ["best crm", "crm pricing"]
  });
  const dayOne = now + 86_400_000;
  assert.equal((await queueDailyRankChecks(env, { fetcher, now: dayOne })).queued, 4);
  assert.deepEqual(
    posted.map((task) => [task.keyword, task.device, task.tag]),
    [
      ["best crm", "desktop", "daily"],
      ["crm pricing", "desktop", "daily"],
      ["best crm", "mobile", "daily-mobile"],
      ["crm pricing", "mobile", "daily-mobile"]
    ]
  );
  const markets = (await db.prepare("SELECT kind, market FROM rank_tasks ORDER BY task_id").all()).results;
  assert.deepEqual(
    markets.map((row) => [row.kind, row.market]),
    [
      ["daily", "US"],
      ["daily", "US"],
      ["daily-mobile", "US:mobile"],
      ["daily-mobile", "US:mobile"]
    ]
  );
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: dayOne + 120_000 }), { collected: 4 });
  assert.equal(emails.length, 0);

  mobilePosition = 9;
  const dayTwo = dayOne + 86_400_000;
  assert.equal((await queueDailyRankChecks(env, { fetcher, now: dayTwo })).queued, 4);
  assert.deepEqual(await collectRankTasks(env, { fetcher, now: dayTwo + 120_000 }), { collected: 4 });
  assert.equal(emails.length, 1, "only the mobile drop alerts");
  assert.match(JSON.stringify(emails[0]), /Google \(mobile\)/);

  const report = {
    url: "https://site.com/",
    rankTracking: { status: "ready", market: "US", keywords: [{ keyword: "best crm" }, { keyword: "crm pricing" }] }
  };
  const depth = await rankDepthFor(env, { ownerEmail: "pro@x.co", accessMode: "" }, report, dayTwo + 200_000);
  const [first] = depth.rows;
  assert.deepEqual([first.position, first.mobile.position, first.mobile.change], [3, 9, -7]);
  assert.deepEqual(first.dailyDevices, ["desktop", "mobile"]);
});

test("with desktop and mobile chosen, only keywords the daily run checks are marked daily", async () => {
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
  db.insert("rank_device_sites", {
    owner_email: "pro@x.co",
    site_domain: "site.com",
    devices: "both",
    updated_at: "2026-12-01T00:00:00Z"
  });
  const env = { DATAFORSEO_LOGIN: "l", DATAFORSEO_PASSWORD: "p", REPORTS: memoryBucket(), WAITLIST_DB: db };
  const posted = [];
  const fetcher = async (url, init) => {
    const tasks = JSON.parse(String(init.body));
    posted.push(...tasks);
    return Response.json({
      tasks: tasks.map((task, index) => ({ id: `t-${posted.length + index}`, status_code: 20100 }))
    });
  };
  const keywords = Array.from({ length: 300 }, (_, i) => `keyword ${i}`);
  await saveDailyRankSettings(env, {
    ownerEmail: "pro@x.co",
    accessMode: "",
    domain: "site.com",
    market: "US",
    enabled: true,
    keywords
  });
  await queueDailyRankChecks(env, { fetcher, now: now + 86_400_000 });
  const checked = (device) => new Set(posted.filter((task) => task.device === device).map((task) => task.keyword));
  assert.ok(checked("desktop").size > 0);
  const report = {
    url: "https://site.com/",
    rankTracking: { status: "ready", market: "US", keywords: keywords.map((keyword) => ({ keyword })) }
  };
  const depth = await rankDepthFor(env, { ownerEmail: "pro@x.co", accessMode: "" }, report, now + 90_000_000);
  const marked = depth.rows.filter((row) => row.daily).map((row) => row.keyword);
  assert.deepEqual(new Set(marked), checked("desktop"), "every keyword marked daily gets a desktop check");
  assert.deepEqual(new Set(marked), checked("mobile"), "and a mobile check");
  assert.equal(depth.plan.dailyKeywords, marked.length);
  assert.ok(depth.plan.dailyKeywords < depth.plan.daily);
});
