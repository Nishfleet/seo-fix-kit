import assert from "node:assert/strict";
import test from "node:test";
import { createAllowance, vendorCallBilled } from "../shared/spend-budget.js";
import { monthlyAllowance } from "../worker/lib/spend-budget.js";
import { googleSerp } from "../worker/lib/rank-tracking.js";

test("a failed paid call gives its cost back, but a timed-out one may have been billed", async () => {
  const allowance = createAllowance(1, 0);
  const env = { SERPER_API_KEY: "key" };
  const failing = async () => new Response("down", { status: 503 });
  await assert.rejects(googleSerp(env, "seo audit", "US", failing, Date.now(), allowance), /503/);
  assert.equal(allowance.calls, 0);
  assert.equal(allowance.left, 1);

  const timeout = async () => {
    throw Object.assign(new Error("timed out"), { name: "TimeoutError" });
  };
  await assert.rejects(googleSerp(env, "seo audit", "US", timeout, Date.now(), allowance));
  assert.equal(allowance.calls, 1);
  assert.ok(allowance.left < 1);
  assert.equal(vendorCallBilled({ name: "AbortError" }), true);
  assert.equal(vendorCallBilled(new Error("503")), false);
});

test("when spend can't be read, no paid calls are allowed", async () => {
  const broken = {
    prepare() {
      return {
        bind() {
          return this;
        },
        async first() {
          throw new Error("D1 unavailable");
        },
        async all() {
          throw new Error("D1 unavailable");
        }
      };
    }
  };
  const allowance = await monthlyAllowance({ WAITLIST_DB: broken }, "owner@example.com", "agency_workspace");
  assert.equal(allowance.left, 0);
  assert.equal(await allowance.take(0.01), false);
});

test("a Fix Pack pays for data only on its own report and that site's reruns", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { paidPlanKey } = await import("../worker/lib/spend-budget.js");
  const db = createTestD1();
  const owner = "buyer@example.com";
  await db
    .prepare(
      `INSERT INTO fix_requests (id, report_id, owner_email, target_url, target_host, status, paid_at, created_at,
        updated_at) VALUES ('fr1', 'r-paid', ?, 'https://shop.example.com/', 'shop.example.com', 'paid', ?, ?, ?)`
    )
    .bind(owner, "2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.000Z")
    .run();
  const env = { WAITLIST_DB: db };
  assert.equal(await paidPlanKey(env, owner, ""), "");
  assert.equal(await paidPlanKey(env, owner, "", { reportId: "r-paid" }), "fix_pack");
  assert.equal(await paidPlanKey(env, owner, "", { reportId: "r-other" }), "");
  assert.equal(
    await paidPlanKey(env, owner, "", { host: "shop.example.com", at: "2026-12-10T10:00:00.000Z" }),
    "fix_pack"
  );
  assert.equal(await paidPlanKey(env, owner, "", { host: "shop.example.com", at: "2027-01-05T10:00:00.000Z" }), "");
  assert.equal(await paidPlanKey(env, owner, "", { host: "other.example.com", at: "2026-12-10T10:00:00.000Z" }), "");
});

test("paid features running side by side share one budget", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { recordSpend } = await import("../worker/lib/spend-budget.js");
  const env = { WAITLIST_DB: createTestD1() };
  const owner = "pack@example.com";
  const now = Date.parse("2026-12-10T12:00:00.000Z");
  const [rank, volumes] = await Promise.all([
    monthlyAllowance(env, owner, "fix_pack", now),
    monthlyAllowance(env, owner, "fix_pack", now)
  ]);
  assert.equal(await rank.take(0.6, "serper"), true);
  assert.equal(await volumes.take(0.6, "dataforseo"), false, "the Fix Pack's $1 for one day is already mostly taken");
  assert.equal(await volumes.take(0.4, "dataforseo"), true);
  rank.refund(0.6, "serper");
  assert.equal(volumes.left, 0.6, "a refund goes back to every allowance sharing the budget");
  assert.equal(await rank.take(0.6, "serper"), true);
  await recordSpend(env, owner, "serper", rank, now);
  await recordSpend(env, owner, "dataforseo", volumes, now);
  const later = await monthlyAllowance(env, owner, "fix_pack", now + 1000);
  assert.equal(later.left, 0, "a feature started after the others finished sees the spend");
  const fresh = await monthlyAllowance(env, owner, "fix_pack", now + 600_000);
  assert.equal(fresh.left, 0, "after the pool expires, D1 holds the same total");

  const other = await monthlyAllowance(env, "agency@example.com", "agency_workspace", now);
  const another = await monthlyAllowance(env, "agency2@example.com", "agency_workspace", now);
  assert.equal(await other.take(15), true);
  assert.equal(await another.take(4), true);
  assert.equal(await another.take(0.5), true, "one customer's spend never limits another's");
});

test("allowances in different workers reserve spend in the database, so together they never pass the budget", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { recordSpend } = await import("../worker/lib/spend-budget.js");
  const db = createTestD1();
  const isolate = () => ({ prepare: (sql) => db.prepare(sql), batch: (list) => db.batch(list) });
  const owner = "pack@example.com";
  const now = Date.parse("2026-12-10T12:00:00.000Z");
  const [a, b] = await Promise.all([
    monthlyAllowance({ WAITLIST_DB: isolate() }, owner, "fix_pack", now),
    monthlyAllowance({ WAITLIST_DB: isolate() }, owner, "fix_pack", now)
  ]);
  const raced = await Promise.all([a.take(0.6, "serper"), b.take(0.6, "dataforseo")]);
  assert.deepEqual(raced.filter(Boolean).length, 1, "only one of two parallel $0.60 calls fits the Fix Pack's $1 day");
  const [winner, loser, loserVendor] = raced[0] ? [a, b, "dataforseo"] : [b, a, "serper"];
  assert.equal(await loser.take(0.4, loserVendor), true);
  assert.equal(await loser.take(0.01, loserVendor), false, "the budget is fully reserved");
  winner.refund(0.6, raced[0] ? "serper" : "dataforseo");
  assert.equal(await loser.take(0.5, loserVendor), true, "a refund frees the reservation for other workers");
  await recordSpend({ WAITLIST_DB: db }, owner, "serper", a, now);
  await recordSpend({ WAITLIST_DB: db }, owner, "dataforseo", b, now);
  const rows = (
    await db
      .prepare(
        `SELECT owner_email, month, vendor, calls, ROUND(usd, 6) AS usd FROM vendor_spend ORDER BY owner_email, vendor`
      )
      .all()
  ).results;
  const ownerRows = rows.filter((row) => row.owner_email === owner && row.usd > 0 && row.month.length === 7);
  assert.ok(!ownerRows.some((row) => row.vendor === "reserved"), "settled spend leaves no reservation behind");
  assert.equal(Number(ownerRows.reduce((sum, row) => sum + row.usd, 0).toFixed(6)), 0.9);
  const global = rows.filter((row) => row.owner_email === "*").reduce((sum, row) => sum + row.usd, 0);
  assert.equal(Number(global.toFixed(6)), 0.9, "the daily total counts each call once");
});

test("connected Search Console, Bing, analytics and ads data follow a Fix Pack's one site and 30 days", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { paidDataCovers } = await import("../worker/lib/spend-budget.js");
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const recent = new Date(Date.now() - 10 * 86_400_000).toISOString();
  const old = new Date(Date.now() - 40 * 86_400_000).toISOString();
  for (const [id, owner, paidAt] of [
    ["fr-new", "recent@example.com", recent],
    ["fr-old", "lapsed@example.com", old]
  ])
    await db
      .prepare(
        `INSERT INTO fix_requests (id, report_id, owner_email, target_url, target_host, status, paid_at, created_at,
          updated_at) VALUES (?, ?, ?, 'https://shop.example.com/', 'shop.example.com', 'paid', ?, ?, ?)`
      )
      .bind(id, `r-${id}`, owner, paidAt, paidAt, paidAt)
      .run();
  assert.equal(await paidDataCovers(env, "recent@example.com"), true, "can connect inside the 30 days");
  assert.equal(await paidDataCovers(env, "recent@example.com", null, { host: "shop.example.com" }), true);
  assert.equal(await paidDataCovers(env, "recent@example.com", null, { host: "www.shop.example.com" }), true);
  assert.equal(await paidDataCovers(env, "recent@example.com", null, { host: "other.example.com" }), false);
  assert.equal(await paidDataCovers(env, "lapsed@example.com"), false, "stops after the 30 days");
  assert.equal(await paidDataCovers(env, "lapsed@example.com", null, { host: "shop.example.com" }), false);
  assert.equal(await paidDataCovers(env, "nobody@example.com", { accessMode: "founder-override" }), true);
});
