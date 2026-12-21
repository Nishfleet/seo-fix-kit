import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { cancelCategories } from "../worker/routes/admin-metrics.js";
import {
  CANCEL_CATEGORIES,
  CANCEL_REASON_CATEGORY,
  CANCEL_REASON_CHOICES,
  CANCEL_REASONS,
  cancelCategory,
  cancelCategoryBreakdown,
  classifyCancelComment,
  UNCLASSIFIED
} from "../shared/cancel-reasons.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const DAY = 86_400_000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const DODO = {
  DODO_SEOFIXKIT_API_KEY: "key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_ID: "pdt_pro_year"
};

test("every stored and offered reason maps to one of four categories, except other", () => {
  assert.deepEqual(CANCEL_REASON_CATEGORY, {
    price: "price",
    missing: "value",
    unused: "value",
    done: "value",
    switched: "value",
    effort: "effort",
    risk: "risk",
    other: UNCLASSIFIED
  });
  for (const [key] of CANCEL_REASON_CHOICES) assert.ok(CANCEL_REASONS.includes(key), key);
  assert.ok(CANCEL_REASON_CHOICES.length <= 7);
  const shown = new Set(CANCEL_REASON_CHOICES.map(([key]) => CANCEL_REASON_CATEGORY[key]));
  for (const category of CANCEL_CATEGORIES) assert.ok(shown.has(category), `a customer can pick ${category}`);
});

test("free-text comments are sorted by keywords, and unclear ones stay unclassified", () => {
  const cases = [
    ["Way too expensive for a single site", "price"],
    ["Our budget got cut", "price"],
    ["I don’t have time to apply the fixes", "effort"],
    ["Setup was too complicated", "effort"],
    ["I didn't trust the results, some were wrong", "risk"],
    ["Worried it would break my theme", "risk"],
    ["Privacy concerns about my data", "risk"],
    ["Moved to Semrush", "value"],
    ["Didn't need it after the first month", "value"],
    ["", UNCLASSIFIED],
    ["meh", UNCLASSIFIED],
    ["Too expensive and too complicated", UNCLASSIFIED]
  ];
  for (const [comment, expected] of cases) assert.equal(classifyCancelComment(comment), expected, comment);
  assert.equal(cancelCategory("other", "Setup was too complicated"), "effort");
  assert.equal(cancelCategory("price", "Setup was too complicated"), "price", "a picked reason wins over the comment");
  assert.equal(cancelCategory("", ""), UNCLASSIFIED);
});

test("the breakdown counts cancels and saves per category with the top raw reasons", () => {
  const result = cancelCategoryBreakdown([
    { reason: "price", outcome: "cancel_scheduled" },
    { reason: "price", outcome: "saved" },
    { reason: "unused", outcome: "cancel_scheduled" },
    { reason: "done", outcome: "cancel_scheduled" },
    { reason: "done", outcome: "cancel_scheduled" },
    { reason: "other", comment: "no time at all", outcome: "cancel_scheduled" },
    { reason: "", outcome: "cancel_scheduled" }
  ]);
  const by = Object.fromEntries(result.categories.map((row) => [row.key, row]));
  assert.equal(result.total, 6);
  assert.deepEqual(by.price, {
    key: "price",
    cancels: 1,
    sharePct: 17,
    saved: 1,
    saveRatePct: 50,
    topReasons: [{ reason: "price", count: 1 }]
  });
  assert.deepEqual(by.value.topReasons, [
    { reason: "done", count: 2 },
    { reason: "unused", count: 1 }
  ]);
  assert.equal(by.effort.cancels, 1);
  assert.equal(by.unclassified.topReasons[0].reason, "");
  assert.equal(by.risk.saveRatePct, null);
});

function signIn(db, email) {
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: email,
    created_at: iso(0),
    expires_at: iso(-1),
    last_seen_at: iso(0),
    access_mode: "self-serve"
  });
  return token;
}

function plan(db, id, owner) {
  db.insert("offer_entitlements", {
    id,
    owner_email: owner,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    product_id: "pdt_pro",
    subscription_id: `sub_${id}`,
    current_period_end: iso(-10),
    created_at: iso(40),
    updated_at: iso(40),
    revoked_at: null
  });
}

test("a cancel in the app stores the category of each reason, and admin metrics count it", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_url, init = {}) =>
    Response.json(init.method === "GET" || !init.method ? { status: "active", next_billing_date: iso(-10) } : {});
  const db = createTestD1();
  const cases = [
    ...CANCEL_REASON_CHOICES.map(([reason]) => [reason, "", cancelCategory(reason)]),
    ["switched", "", "value"],
    ["other", "It took too much work to set up", "effort"],
    [null, "", UNCLASSIFIED]
  ];
  try {
    for (const [index, [reason, comment, category]] of cases.entries()) {
      const owner = `c${index}@acme.dev`;
      plan(db, `p${index}`, owner);
      const session = signIn(db, owner);
      const response = await app.fetch(
        new Request(`${ORIGIN}/api/billing/cancel`, {
          method: "POST",
          headers: { cookie: `sfk_beta_session=${session}`, origin: ORIGIN, "content-type": "application/json" },
          body: JSON.stringify({ reason, comment, offerShown: "" })
        }),
        { WAITLIST_DB: db, SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com", EMAIL: { send: async () => {} }, ...DODO },
        ctx
      );
      assert.equal(response.status, 200, String(reason));
      const row = db.rows("SELECT reason, reason_category FROM retention_actions WHERE owner_email = ?", owner)[0];
      assert.deepEqual(row, { reason: reason || "", reason_category: category }, String(reason));
    }
  } finally {
    globalThis.fetch = original;
  }
  const metrics = await cancelCategories({ WAITLIST_DB: db });
  const counts = Object.fromEntries(metrics.d30.categories.map((row) => [row.key, row.cancels]));
  assert.deepEqual(counts, { value: 4, price: 1, risk: 1, effort: 2, unclassified: 2 });
  assert.equal(metrics.d90.total, cases.length);
});
