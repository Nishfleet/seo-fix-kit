import assert from "node:assert/strict";
import test from "node:test";

test("a Fix Pack pays for data only on its own report and that site's reruns", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { paidPlanKey } = await import("../worker/lib/spend-budget.js");
  const db = createTestD1();
  const owner = "buyer@example.com";
  const daysFromNow = (days) => new Date(Date.now() + days * 86_400_000).toISOString();
  const paidAt = daysFromNow(-10);
  await db
    .prepare(
      `INSERT INTO fix_requests (id, report_id, owner_email, target_url, target_host, status, paid_at, created_at,
        updated_at) VALUES ('fr1', 'r-paid', ?, 'https://shop.example.com/', 'shop.example.com', 'paid', ?, ?, ?)`
    )
    .bind(owner, paidAt, paidAt, paidAt)
    .run();
  const env = { WAITLIST_DB: db };
  assert.equal(await paidPlanKey(env, owner, ""), "");
  assert.equal(await paidPlanKey(env, owner, "", { reportId: "r-paid" }), "fix_pack");
  assert.equal(await paidPlanKey(env, owner, "", { reportId: "r-other" }), "");
  assert.equal(await paidPlanKey(env, owner, "", { host: "shop.example.com", at: daysFromNow(-1) }), "fix_pack");
  assert.equal(await paidPlanKey(env, owner, "", { host: "shop.example.com", at: daysFromNow(25) }), "");
  assert.equal(await paidPlanKey(env, owner, "", { host: "other.example.com", at: daysFromNow(-1) }), "");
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
