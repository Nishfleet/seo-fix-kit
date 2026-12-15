import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import { app } from "../worker/index.js";
import { sha256Hex } from "../worker/lib/security.js";
import { sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { dataAllowanceForOwner, monthlyAllowance } from "../worker/lib/spend-budget.js";
import { MONTHLY_DATA_BUDGET_USD } from "../shared/spend-budget.js";
import { nonprofitCheckoutCodes } from "../worker/lib/discount-requests.js";
import { agencyWorkspaceAccessFromEntitlements, PAID_AGENCY_LIMITS } from "../shared/offers.js";
import {
  addonForProductIds,
  allowanceSummary,
  configuredAddons,
  invoiceBillingEmail,
  nonprofitEmailDomain,
  proSeats
} from "../shared/pricing-flags.js";
import { pricingHtml } from "../worker/routes/pages.js";
import { agenciesHtml } from "../worker/routes/company-pages.js";
import { publicPlans } from "../worker/lib/plan-pricing.js";
import { createTestD1 } from "./support/d1.mjs";

const PRO = MONTHLY_DATA_BUDGET_USD.proof_monitoring;
const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const BASE_ENV = {
  DODO_SEOFIXKIT_API_KEY: "dodo-test-key",
  DODO_SEOFIXKIT_ENVIRONMENT: "test",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET,
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID: "pdt_credit10",
  DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_25_ID: "pdt_credit25",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_SITES_5_ID: "pdt_sites5"
};

function world(extra = {}) {
  const db = createTestD1();
  return { db, env: { ...BASE_ENV, WAITLIST_DB: db, ...extra } };
}

function activePlan(db, offerKey = "proof_monitoring", owner = OWNER) {
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: `ent-${offerKey}`,
    owner_email: owner,
    offer_key: offerKey,
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    created_at: now,
    updated_at: now
  });
}

async function session(db, owner = OWNER) {
  const token = `session-${randomBytes(16).toString("hex")}`;
  const now = new Date().toISOString();
  db.insert("beta_sessions", {
    token_hash: await sha256Hex(token),
    owner_email: owner,
    access_mode: "self-serve",
    created_at: now,
    last_seen_at: now,
    expires_at: new Date(Date.now() + 3_600_000).toISOString()
  });
  return token;
}

async function send(env, request) {
  const response = await app.fetch(request, env, { waitUntil() {}, passThroughOnException() {} });
  const text = await response.text();
  try {
    return { status: response.status, body: JSON.parse(text) };
  } catch {
    return { status: response.status, body: text };
  }
}

function api(path, { method = "GET", token = "", body, bearer = "" } = {}) {
  const headers = {};
  if (token) headers["x-beta-session"] = token;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

function webhook(payload, webhookId) {
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const signature = `v1,${createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": signature
    },
    body
  });
}

const paidEvent = (paymentId, productId, extra = {}) => ({
  type: "payment.succeeded",
  data: {
    payment_id: paymentId,
    status: "succeeded",
    brand_id: "brand-1",
    total_amount: 1000,
    currency: "USD",
    customer: { email: OWNER },
    product_cart: [{ product_id: productId, quantity: 1 }],
    metadata: { owner_email: OWNER },
    ...extra
  }
});

async function withDodo(callback) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, options = {}) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, body: options.body ? JSON.parse(options.body) : null });
    if (url === "https://test.dodopayments.com/checkouts") {
      return Response.json({ checkout_url: "https://test.dodopayments.com/session/cs_1", session_id: "cs_1" });
    }
    return new Response("unexpected", { status: 599 });
  };
  try {
    return { result: await callback(), calls };
  } finally {
    globalThis.fetch = original;
  }
}

test("allowance math: plan budget plus this month's top-ups, warning at 80% and full at 100%", () => {
  assert.deepEqual(allowanceSummary({ budgetUsd: 5, spentUsd: 1 }), {
    budgetUsd: 5,
    creditsUsd: 0,
    totalUsd: 5,
    spentUsd: 1,
    leftUsd: 4,
    percent: 20,
    level: "ok"
  });
  assert.equal(allowanceSummary({ budgetUsd: 5, spentUsd: 4 }).level, "warn");
  assert.equal(allowanceSummary({ budgetUsd: 5, spentUsd: 5 }).level, "full");
  const topped = allowanceSummary({ budgetUsd: 5, creditsUsd: 10, spentUsd: 5 });
  assert.equal(topped.totalUsd, 15);
  assert.equal(topped.level, "ok");
  assert.equal(topped.percent, 33);
  assert.equal(allowanceSummary({ budgetUsd: 0, spentUsd: 0 }).level, "none");
  assert.equal(allowanceSummary({ budgetUsd: Infinity, spentUsd: 3 }).level, "none");
  assert.equal(allowanceSummary({ budgetUsd: 40, spentUsd: 99 }).percent, 100);
});

test("flags are off by default and only exact add-on products match", () => {
  assert.deepEqual(configuredAddons({}), []);
  assert.equal(proSeats({}), 0);
  assert.equal(proSeats({ SEOFIXKIT_PRO_SEATS: "1" }), 1);
  assert.equal(proSeats({ SEOFIXKIT_PRO_SEATS: "nope" }), 0);
  assert.equal(invoiceBillingEmail({ SEOFIXKIT_INVOICE_BILLING_EMAIL: "Sales@SEOFixKit.com" }), "sales@seofixkit.com");
  assert.equal(invoiceBillingEmail({ SEOFIXKIT_INVOICE_BILLING_EMAIL: "<script>@x.com" }), "");
  assert.equal(addonForProductIds(BASE_ENV, ["pdt_credit10"])?.key, "data_credits_10");
  assert.equal(addonForProductIds(BASE_ENV, ["pdt_credit10", "pdt_credit25"]), null);
  assert.equal(addonForProductIds(BASE_ENV, ["pdt_credit"]), null);
  assert.equal(addonForProductIds(BASE_ENV, ["pdt_pro"]), null);
  assert.equal(nonprofitEmailDomain("a@mit.edu"), true);
  assert.equal(nonprofitEmailDomain("a@ox.ac.uk"), true);
  assert.equal(nonprofitEmailDomain("a@redcross.org"), true);
  assert.equal(nonprofitEmailDomain("a@acme.com"), false);
});

test("a data top-up is granted once per payment, raises this month's allowance and is revoked on refund", async () => {
  const { db, env } = world();
  activePlan(db);
  const now = Date.now();
  const before = await dataAllowanceForOwner(env, OWNER, "self-serve", now);
  assert.equal(before.plan, "proof_monitoring");
  assert.equal(before.totalUsd, PRO);

  const first = await send(env, webhook(paidEvent("pay_1", "pdt_credit10"), "wh_1"));
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.reason, "addon_granted");
  const retry = await send(env, webhook(paidEvent("pay_1", "pdt_credit10"), "wh_1"));
  assert.equal(retry.body.duplicate, true);
  const replay = await send(env, webhook(paidEvent("pay_1", "pdt_credit10"), "wh_2"));
  assert.equal(replay.body.reason, "addon_already_granted");
  assert.equal(db.rows("SELECT * FROM addon_purchases").length, 1);

  const after = await dataAllowanceForOwner(env, OWNER, "self-serve", now);
  assert.equal(after.totalUsd, PRO + 10);
  assert.equal(after.creditsUsd, 10);
  const allowance = await monthlyAllowance(env, OWNER, "proof_monitoring", now);
  assert.equal(allowance.left, (PRO + 10) / 2, "one day may spend half the month");

  const nextMonth = new Date(now);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  assert.equal(
    (await dataAllowanceForOwner(env, OWNER, "self-serve", nextMonth.getTime())).totalUsd,
    PRO + 10,
    "an unused top-up carries into the next month"
  );
  const monthAfter = new Date(now);
  monthAfter.setUTCMonth(monthAfter.getUTCMonth() + 2);
  assert.equal(
    (await dataAllowanceForOwner(env, OWNER, "self-serve", monthAfter.getTime())).totalUsd,
    PRO,
    "it carries over once only"
  );
  db.insert("vendor_spend", {
    owner_email: OWNER,
    month: new Date(now).toISOString().slice(0, 7),
    vendor: "dataforseo",
    calls: 1,
    usd: PRO + 7,
    updated_at: new Date(now).toISOString()
  });
  assert.equal(
    (await dataAllowanceForOwner(env, OWNER, "self-serve", nextMonth.getTime())).totalUsd,
    PRO + 3,
    "only the unspent part of the top-up carries over"
  );

  const refund = await send(
    env,
    webhook({ type: "refund.succeeded", data: { payment_id: "pay_1", refund_id: "r1" } }, "wh_3")
  );
  assert.equal(refund.body.reason, "addon_revoked");
  assert.equal((await dataAllowanceForOwner(env, OWNER, "self-serve", now)).totalUsd, PRO);
});

test("an add-on webhook with a wrong brand or two products grants nothing", async () => {
  const { db, env } = world();
  const wrongBrand = await send(env, webhook(paidEvent("pay_b", "pdt_credit25", { brand_id: "other" }), "wh_b"));
  assert.equal(wrongBrand.body.reason, "brand_mismatch");
  const twoItems = await send(
    env,
    webhook(
      paidEvent("pay_c", "pdt_credit25", {
        product_cart: [
          { product_id: "pdt_credit25", quantity: 1 },
          { product_id: "pdt_credit10", quantity: 1 }
        ]
      }),
      "wh_c"
    )
  );
  assert.equal(twoItems.body.reason, "fix_request_not_found");
  assert.equal(db.rows("SELECT * FROM addon_purchases").length, 0);
});

test("client-site add-ons raise Agency limits only while Agency is active", async () => {
  const active = [{ offer_key: "agency_workspace", status: "active" }];
  const limits = agencyWorkspaceAccessFromEntitlements(
    active,
    {},
    { addonLimits: { clientSites: 5, teamSeats: 5 } }
  ).limits;
  assert.equal(limits.clientSites, PAID_AGENCY_LIMITS.clientSites + 5);
  assert.equal(limits.teamSeats, PAID_AGENCY_LIMITS.teamSeats + 5);
  const beta = agencyWorkspaceAccessFromEntitlements([], {}, { addonLimits: { clientSites: 5 } }).limits;
  assert.equal(beta.clientSites, 5);
});

test("add-on checkout needs a paid plan and sends allow_discount_code only when the flag is on", async () => {
  const { db, env } = world();
  const token = await session(db);
  const free = await send(env, api("/api/billing/extras", { token }));
  assert.deepEqual(free.body.addons, []);
  assert.equal(free.body.allowance.level, "none");
  const refused = await send(
    env,
    api("/api/billing/addon-checkout", { method: "POST", token, body: { addon: "data_credits_10" } })
  );
  assert.equal(refused.status, 404);

  activePlan(db);
  const extras = await send(env, api("/api/billing/extras", { token }));
  assert.deepEqual(
    extras.body.addons.map((addon) => addon.key),
    ["data_credits_10", "data_credits_25"]
  );
  const off = await withDodo(() =>
    send(env, api("/api/billing/addon-checkout", { method: "POST", token, body: { addon: "data_credits_10" } }))
  );
  assert.equal(off.result.status, 200, JSON.stringify(off.result.body));
  assert.equal(off.calls[0].body.feature_flags.allow_discount_code, false);
  assert.deepEqual(off.calls[0].body.product_cart, [{ product_id: "pdt_credit10", quantity: 1 }]);
  assert.equal(off.calls[0].body.metadata.owner_email, OWNER);

  const on = await withDodo(() =>
    send(
      { ...env, SEOFIXKIT_DISCOUNT_CODES: "true" },
      api("/api/billing/addon-checkout", { method: "POST", token, body: { addon: "data_credits_25" } })
    )
  );
  assert.equal(on.calls[0].body.feature_flags.allow_discount_code, true);

  const meter = await send(env, api("/api/billing/data-allowance", { token }));
  assert.equal(meter.body.allowance.totalUsd, PRO);
});

test("nonprofit request emails the owner, an admin approves it, and the code goes on the next Pro checkout", async () => {
  const sent = [];
  const { db, env } = world({
    SEOFIXKIT_NONPROFIT_DISCOUNT_CODE: "NONPROFIT50",
    ADMIN_EXPORT_TOKEN: "admin-token",
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  const token = await session(db);
  const tooShort = await send(
    env,
    api("/api/billing/nonprofit-request", { method: "POST", token, body: { note: "hi" } })
  );
  assert.equal(tooShort.body.code, "NONPROFIT_NOTE_REQUIRED");
  const asked = await send(
    env,
    api("/api/billing/nonprofit-request", {
      method: "POST",
      token,
      body: { organisation: "Acme Trust", note: "We run free coding classes for kids." }
    })
  );
  assert.equal(asked.body.status, "pending");
  assert.equal(sent.length, 1);
  assert.deepEqual(await nonprofitCheckoutCodes(env, OWNER), []);

  const denied = await send(env, api("/admin/discount-requests"));
  assert.equal(denied.status, 401);
  const list = await send(env, api("/admin/discount-requests", { bearer: "admin-token" }));
  assert.equal(list.body.requests.length, 1);
  const id = list.body.requests[0].id;
  const approved = await send(
    env,
    api(`/admin/discount-requests/${id}/approve`, { method: "POST", bearer: "admin-token" })
  );
  assert.equal(approved.body.request.status, "approved");
  assert.match(sent[0].text, new RegExp(`Request: ${id}`));
  assert.match(sent[0].text, new RegExp(`/beta/admin\\?discount=${id}#discount-requests`));
  assert.equal(sent.length, 2, "the customer hears the decision");
  assert.equal(sent[1].to, OWNER);
  assert.match(sent[1].subject, /approved/);
  assert.match(sent[1].text, /no code to enter/i);

  assert.deepEqual(await nonprofitCheckoutCodes({ ...env, SEOFIXKIT_NONPROFIT_DISCOUNT_CODE: "" }, OWNER), []);
  assert.deepEqual(await nonprofitCheckoutCodes(env, OWNER), ["NONPROFIT50"]);
  activePlan(db);
  assert.deepEqual(await nonprofitCheckoutCodes(env, OWNER), [], "used once Pro is bought");
  const extras = await send(env, api("/api/billing/extras", { token }));
  assert.equal(extras.body.nonprofit.status, "used");
});

test("owners get one email at 80% and one at 100% of paid data per month", async () => {
  const sent = [];
  const { db, env } = world({
    SEOFIXKIT_EMAIL_FROM: "hello@seofixkit.com",
    EMAIL: { send: async (message) => sent.push(message) }
  });
  activePlan(db);
  const now = new Date();
  const month = now.toISOString().slice(0, 7);
  db.insert("vendor_spend", {
    owner_email: OWNER,
    month,
    vendor: "serper",
    calls: 10,
    usd: PRO * 0.84,
    updated_at: now.toISOString()
  });
  await sendLifecycleEmails(env, { now });
  await sendLifecycleEmails(env, { now });
  const alerts = () => sent.filter((message) => /paid data/.test(String(message.subject || "")));
  assert.equal(alerts().length, 1);
  assert.match(alerts()[0].subject, /80%/);
  db.sqlite.prepare("UPDATE vendor_spend SET usd = ? WHERE owner_email = ?").run(PRO, OWNER);
  await sendLifecycleEmails(env, { now });
  await sendLifecycleEmails(env, { now });
  assert.equal(alerts().length, 2);
  assert.match(alerts()[1].subject, /all of this month/);
});

test("pricing and agency copy appear only when their flags are set", () => {
  const off = pricingHtml(
    ORIGIN,
    publicPlans({
      ...BASE_ENV,
      DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID: "",
      DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_25_ID: ""
    })
  );
  assert.doesNotMatch(off, /VAT\/GST/);
  assert.doesNotMatch(off, /nonprofits/);
  assert.doesNotMatch(off, /invoice or bank transfer/);
  assert.doesNotMatch(off, /Top up paid data/);
  const env = {
    ...BASE_ENV,
    DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
    SEOFIXKIT_VAT_INVOICES: "true",
    SEOFIXKIT_NONPROFIT_DISCOUNT_CODE: "NP",
    SEOFIXKIT_INVOICE_BILLING_EMAIL: "sales@seofixkit.com",
    SEOFIXKIT_PRO_SEATS: "1"
  };
  const on = pricingHtml(ORIGIN, publicPlans(env));
  assert.match(on, /VAT\/GST invoices with your tax ID; reverse charge where it applies/);
  assert.match(on, /Students, schools and nonprofits/);
  assert.match(on, /pay yearly by invoice or bank transfer\? Email <a href="mailto:sales@seofixkit.com">/);
  assert.match(on, /Invite 1 teammate\./);
  assert.match(on, /Top up paid data/);
  assert.doesNotMatch(agenciesHtml(ORIGIN, BASE_ENV), /bank transfer/);
  assert.match(agenciesHtml(ORIGIN, env), /bank transfer\? Email <a href="mailto:sales@seofixkit.com">/);
});

test("a top-up revoked when a dispute opens comes back when the dispute is won, but not after a refund", async () => {
  const { db, env } = world();
  activePlan(db);
  const now = Date.now();
  await send(env, webhook(paidEvent("pay_d", "pdt_credit10"), "wh_d1"));
  const opened = await send(env, webhook({ type: "dispute.opened", data: { payment_id: "pay_d" } }, "wh_d2"));
  assert.equal(opened.body.reason, "addon_revoked");
  assert.equal((await dataAllowanceForOwner(env, OWNER, "self-serve", now)).totalUsd, PRO);
  const won = await send(env, webhook({ type: "dispute.won", data: { payment_id: "pay_d" } }, "wh_d3"));
  assert.equal(won.body.reason, "addon_restored");
  assert.equal((await dataAllowanceForOwner(env, OWNER, "self-serve", now)).totalUsd, PRO + 10);

  await send(env, webhook({ type: "refund.succeeded", data: { payment_id: "pay_d", refund_id: "r_d" } }, "wh_d4"));
  const late = await send(env, webhook({ type: "dispute.won", data: { payment_id: "pay_d" } }, "wh_d5"));
  assert.notEqual(late.body.reason, "addon_restored");
  assert.equal((await dataAllowanceForOwner(env, OWNER, "self-serve", now)).totalUsd, PRO);
});

test("a refunded or lost-dispute plan payment ends the plan and cancels it, and a won dispute restores it", async (t) => {
  const { db, env } = world();
  const now = new Date().toISOString();
  db.insert("offer_entitlements", {
    id: "ent-pro",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status: "active",
    source: "dodo_subscription",
    provider: "dodo",
    subscription_id: "sub_1",
    created_at: now,
    updated_at: now
  });
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push([init.method || "GET", String(url), init.body ? JSON.parse(init.body) : null]);
    if (String(url).endsWith("/payments/pay_sub_1"))
      return Response.json({ payment_id: "pay_sub_1", subscription_id: "sub_1" });
    return Response.json({ ok: true });
  };
  t.after(() => (globalThis.fetch = original));
  const status = () => db.rows("SELECT status, revoked_at FROM offer_entitlements WHERE id = 'ent-pro'")[0];

  const partial = await send(
    env,
    webhook({ type: "refund.succeeded", data: { payment_id: "pay_sub_1", refund_id: "r0", is_partial: true } }, "wh_p")
  );
  assert.equal(partial.status, 200, JSON.stringify(partial.body));
  assert.equal(status().status, "active", "a partial refund keeps the plan");

  const lost = await send(env, webhook({ type: "dispute.lost", data: { payment_id: "pay_sub_1" } }, "wh_d1"));
  assert.equal(lost.body.reason, "plan_revoked", JSON.stringify(lost.body));
  assert.equal(status().status, "disputed");
  assert.ok(status().revoked_at);
  const cancel = calls.find(([method, url]) => method === "PATCH" && url.endsWith("/subscriptions/sub_1"));
  assert.equal(cancel?.[2]?.status, "cancelled", "the Dodo subscription stops charging");

  const won = await send(env, webhook({ type: "dispute.won", data: { payment_id: "pay_sub_1" } }, "wh_d2"));
  assert.equal(won.body.reason, "plan_restored");
  assert.equal(status().status, "cancelled", "the subscription was already cancelled at Dodo, so it ends normally");
  assert.ok(status().revoked_at);

  const refunded = await send(
    env,
    webhook(
      { type: "refund.succeeded", data: { payment_id: "pay_sub_2", subscription_id: "sub_1", refund_id: "r1" } },
      "wh_r"
    )
  );
  assert.equal(refunded.body.reason, "plan_revoked");
  assert.equal(status().status, "refunded");
  const again = await send(
    env,
    webhook({ type: "dispute.won", data: { payment_id: "pay_sub_2", subscription_id: "sub_1" } }, "wh_d3")
  );
  assert.equal(status().status, "refunded", "a won dispute doesn't undo a refund");
  assert.equal(again.status, 200);
});

test("the daily keywords add-on is a monthly subscription: each renewal payment grants 31 more days", async () => {
  const { db, env } = world({ DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID: "pdt_rank500" });
  activePlan(db);
  const subscriptionEvent = {
    type: "subscription.active",
    data: {
      subscription_id: "sub_rank",
      status: "active",
      brand_id: "brand-1",
      customer: { email: OWNER },
      product_id: "pdt_rank500",
      quantity: 1,
      metadata: { owner_email: OWNER, product_key: "rank_daily_500" }
    }
  };
  const active = await send(env, webhook(subscriptionEvent, "wh_sub"));
  assert.equal(active.body.reason, "addon_subscription_paid_per_payment");
  assert.equal(db.rows("SELECT * FROM offer_entitlements").length, 1, "no plan is created for the add-on");

  const original = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ product_id: "pdt_rank500", status: "active" });
  try {
    const renewal = await send(
      env,
      webhook(paidEvent("pay_r2", "", { product_cart: null, subscription_id: "sub_rank" }), "wh_r2")
    );
    assert.equal(renewal.body.reason, "addon_granted", JSON.stringify(renewal.body));
  } finally {
    globalThis.fetch = original;
  }
  const rows = db.rows("SELECT kind, credit_usd FROM addon_purchases");
  assert.deepEqual(
    rows.map((row) => [row.kind, row.credit_usd]),
    [["rank_daily", 10]]
  );
});
