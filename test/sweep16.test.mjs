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

test("parallel paid calls reserve spend atomically and never pass the plan allowance or daily ceiling", async () => {
  const { createTestD1 } = await import("./support/d1.mjs");
  const { recordSpend } = await import("../worker/lib/spend-budget.js");
  const now = Date.parse("2026-12-06T09:00:00Z");
  const sum = (db, owner, period) =>
    db.sqlite
      .prepare("SELECT COALESCE(SUM(usd), 0) AS usd FROM vendor_spend WHERE owner_email = ? AND month = ?")
      .get(owner, period).usd;

  const db = createTestD1();
  const env = { WAITLIST_DB: db, DATA_SPEND_DAILY_USD: "100" };
  const allowances = await Promise.all(
    Array.from({ length: 20 }, () => monthlyAllowance(env, "agent@example.com", "proof_monitoring", now))
  );
  const granted = await Promise.all(allowances.map((allowance) => allowance.take(0.4)));
  assert.equal(granted.filter(Boolean).length, 12);
  await Promise.all(
    allowances.map((allowance) => recordSpend(env, "agent@example.com", "keyword_gap", allowance, now))
  );
  assert.ok(sum(db, "agent@example.com", "2026-12") <= 5 + 1e-9);
  assert.ok(Math.abs(sum(db, "*", "2026-12-06") - 4.8) < 1e-9);
  const rows = db.sqlite
    .prepare("SELECT vendor, calls, usd FROM vendor_spend WHERE owner_email = ?")
    .all("agent@example.com");
  const byVendor = Object.fromEntries(rows.map((row) => [row.vendor, row]));
  assert.equal(byVendor.keyword_gap.calls, 12);
  assert.ok(Math.abs(byVendor.keyword_gap.usd - 4.8) < 1e-9);
  assert.ok((byVendor.reserved?.usd || 0) < 1e-9);

  const shared = createTestD1();
  const capped = { WAITLIST_DB: shared, DATA_SPEND_DAILY_USD: "1" };
  const owners = Array.from({ length: 10 }, (_, index) => `owner${index}@example.com`);
  const open = await Promise.all(owners.map((owner) => monthlyAllowance(capped, owner, "founder", now)));
  const ok = await Promise.all(open.map((allowance) => allowance.take(0.25)));
  assert.equal(ok.filter(Boolean).length, 4);
  assert.ok(sum(shared, "*", "2026-12-06") <= 1 + 1e-9);

  const refunded = createTestD1();
  const refundEnv = { WAITLIST_DB: refunded };
  const allowance = await monthlyAllowance(refundEnv, "r@example.com", "proof_monitoring", now);
  assert.equal(await allowance.take(1), true);
  assert.equal(await allowance.take(1), true);
  allowance.refund(1);
  await recordSpend(refundEnv, "r@example.com", "serper", allowance, now);
  assert.ok(Math.abs(sum(refunded, "r@example.com", "2026-12") - 1) < 1e-9);
  assert.ok(Math.abs(sum(refunded, "*", "2026-12-06") - 1) < 1e-9);
});

test("every paid call in the worker waits for its spend reservation", async () => {
  const { readdir, readFile } = await import("node:fs/promises");
  const dir = new URL("../worker/lib/", import.meta.url);
  for (const name of await readdir(dir)) {
    if (!name.endsWith(".js")) continue;
    const source = await readFile(new URL(name, dir), "utf8");
    const bare = source.match(/(?<!await )allowance\.take\(/g) || [];
    assert.equal(bare.length, 0, `${name} calls allowance.take without await`);
  }
});
