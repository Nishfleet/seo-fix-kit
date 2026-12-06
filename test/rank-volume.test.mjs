import assert from "node:assert/strict";
import { test } from "node:test";
import { searchConsoleMoves } from "../worker/lib/google.js";
import { rankDailyAddonActive } from "../worker/lib/addons.js";
import { createTestD1 } from "./support/d1.mjs";

test("a keyword whose Search Console position moves by the threshold gets an extra check, biggest move first", () => {
  const recent = [
    { keys: ["crm pricing"], position: 14 },
    { keys: ["crm demo"], position: 8 },
    { keys: ["crm free"], position: 20.5 }
  ];
  const before = [
    { keys: ["crm pricing"], position: 22 },
    { keys: ["crm demo"], position: 9 },
    { keys: ["crm free"], position: 17 }
  ];
  const moves = searchConsoleMoves(recent, before, ["CRM pricing", "crm demo", "crm free", "crm new"], 3);
  assert.deepEqual(
    moves.map((row) => [row.keyword, row.move]),
    [
      ["CRM pricing", 8],
      ["crm free", 3.5]
    ]
  );
});

test("the daily keywords add-on lasts 31 days from each payment and stops on a refund", async () => {
  const db = createTestD1();
  const env = { WAITLIST_DB: db };
  const now = Date.parse("2026-12-20T00:00:00Z");
  db.insert("addon_purchases", {
    payment_id: "p1",
    owner_email: "pro@x.co",
    addon_key: "rank_daily_500",
    product_id: "prod",
    kind: "rank_daily",
    credit_usd: 10,
    limit_key: "",
    limit_amount: 0,
    month: "2026-12",
    amount: 1500,
    currency: "USD",
    webhook_id: "",
    created_at: "2026-12-01T00:00:00.000Z"
  });
  assert.equal(await rankDailyAddonActive(env, "pro@x.co", now), true);
  assert.equal(await rankDailyAddonActive(env, "pro@x.co", Date.parse("2027-01-05T00:00:00Z")), false);
  await db.prepare("UPDATE addon_purchases SET refunded_at = ? WHERE payment_id = 'p1'").bind("2026-12-02").run();
  assert.equal(await rankDailyAddonActive(env, "pro@x.co", now), false);
});
