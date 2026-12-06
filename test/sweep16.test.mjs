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
  assert.equal(allowance.take(0.01), false);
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
