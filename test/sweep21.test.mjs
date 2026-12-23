import assert from "node:assert/strict";
import test from "node:test";
import { paidPlanKey } from "../worker/lib/spend-budget.js";
import { createTestD1 } from "./support/d1.mjs";

const DAY = 86_400_000;

function packWorld(paidAt) {
  const db = createTestD1();
  db.seed("fix_requests", {
    id: "fr_1",
    report_id: "rep_1",
    owner_email: "pack@x.co",
    target_url: "https://pack.com/",
    target_host: "pack.com",
    status: "paid",
    is_test: 0,
    paid_at: paidAt
  });
  db.seed("audit_reports", {
    id: "rep_1",
    owner_email: "pack@x.co",
    target_host: "pack.com",
    created_at: paidAt
  });
  return { WAITLIST_DB: db };
}

test("a Fix Pack's report scope only covers paid data for 30 days after purchase", async () => {
  const fresh = packWorld(new Date(Date.now() - 2 * DAY).toISOString());
  assert.equal(await paidPlanKey(fresh, "pack@x.co", "", { reportId: "rep_1" }), "fix_pack");
  assert.equal(await paidPlanKey(fresh, "other@x.co", "", { reportId: "rep_1" }), "");
  const old = packWorld(new Date(Date.now() - 45 * DAY).toISOString());
  assert.equal(await paidPlanKey(old, "pack@x.co", "", { reportId: "rep_1" }), "");
});
