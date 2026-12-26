import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import { readFileSync } from "node:fs";
import { SHOPIFY_SCOPES, shopifyOAuthHmacMessage } from "../shared/fix-apply/shopify.js";
import { app } from "../worker/index.js";
import { loadConnection } from "../worker/lib/fix-connections.js";
import { expireShopifyTestPlans } from "../worker/lib/shopify-billing.js";
import { hmacSha256Hex } from "../worker/lib/secret-box.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const SHOP = "acme.myshopify.com";
const SECRET = "shpss_test_secret";
const ctx = { waitUntil() {}, passThroughOnException() {} };

function fakeShopify(shopEmail) {
  const tokenCalls = [];
  let issued = 0;
  const handler = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname !== SHOP) throw new Error(`Unexpected fetch to ${url}`);
    if (url.pathname === "/admin/oauth/access_token") {
      const body = JSON.parse(init.body);
      tokenCalls.push(body);
      issued += 1;
      return Response.json({
        access_token: `shpat_${issued}`,
        scope: "write_products,write_content,write_online_store_pages",
        expires_in: 3600,
        refresh_token: `shprt_${issued}`,
        refresh_token_expires_in: 7776000
      });
    }
    if (url.pathname.endsWith("/graphql.json")) {
      return Response.json({
        data: {
          shop: {
            name: "Acme",
            email: shopEmail,
            myshopifyDomain: SHOP,
            primaryDomain: { host: "acme-widgets.example" }
          }
        }
      });
    }
    return new Response("{}", { status: 404 });
  };
  return { handler, tokenCalls };
}

async function signed(params) {
  const query = new URLSearchParams(params);
  query.set("hmac", await hmacSha256Hex(SECRET, shopifyOAuthHmacMessage(query.toString())));
  return query.toString();
}

function world(t, shopEmail = "owner@acme.example") {
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    FIX_APPLY_ENCRYPTION_KEY: randomBytes(32).toString("base64url"),
    SHOPIFY_API_KEY: "shopify-client-id",
    SHOPIFY_API_SECRET: SECRET
  };
  const shopify = fakeShopify(shopEmail);
  const original = globalThis.fetch;
  globalThis.fetch = shopify.handler;
  t.after(() => {
    globalThis.fetch = original;
  });
  const get = (path, cookie = "") =>
    app.fetch(new Request(`${ORIGIN}${path}`, { headers: cookie ? { cookie } : {} }), env, ctx);
  async function install() {
    const launch = await get(
      `/shopify?${await signed({ shop: SHOP, timestamp: String(Math.floor(Date.now() / 1000)) })}`
    );
    assert.equal(launch.status, 302);
    const authorize = new URL(launch.headers.get("location"));
    assert.equal(authorize.origin + authorize.pathname, `https://${SHOP}/admin/oauth/authorize`);
    assert.equal(authorize.searchParams.get("redirect_uri"), `${ORIGIN}/api/shopify/callback`);
    const cookie = launch.headers.get("set-cookie").match(/sfk_shopify_install=[^;]+/)[0];
    const query = await signed({
      code: "auth-code",
      shop: SHOP,
      state: authorize.searchParams.get("state"),
      timestamp: String(Math.floor(Date.now() / 1000))
    });
    return get(`/api/shopify/callback?${query}`, cookie);
  }
  return { db, env, get, install, shopify };
}

test("installing from Shopify signs in right after OAuth, connects the store and opens its audit", async (t) => {
  const { db, env, get, install, shopify } = world(t);

  assert.equal((await get("/shopify")).headers.get("location"), `${ORIGIN}/shopify-seo-audit`);
  const forged = await get(`/shopify?shop=${SHOP}&timestamp=${Math.floor(Date.now() / 1000)}&hmac=00`);
  assert.equal(forged.status, 400);

  const done = await install();
  assert.equal(done.status, 200);
  const cookies = done.headers.get("set-cookie");
  assert.match(cookies, /__Host-sfk_session=[^;]{20,}/);
  assert.match(await done.text(), /url=\/beta\?url=https%3A%2F%2Facme-widgets\.example%2F/);
  assert.equal(shopify.tokenCalls[0].expiring, 1);
  assert.equal(shopify.tokenCalls[0].code, "auth-code");

  const [connection] = db.rows("SELECT * FROM fix_connections");
  assert.equal(connection.owner_email, "owner@acme.example");
  assert.equal(connection.site_host, "acme-widgets.example");
  assert.equal(JSON.parse(connection.meta_json).installedFromShopify, true);
  const loaded = await loadConnection(env, "owner@acme.example", connection.id);
  assert.equal(loaded.credentials.accessToken, "shpat_1");
  assert.equal(loaded.credentials.refreshToken, "shprt_1");

  const reopened = await install();
  assert.match(reopened.headers.get("set-cookie"), /__Host-sfk_session=[^;]{20,}/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 1);

  const later = await loadConnection(env, "owner@acme.example", connection.id, Date.now() + 2 * 3600_000);
  const refresh = shopify.tokenCalls.at(-1);
  assert.equal(refresh.grant_type, "refresh_token");
  assert.equal(refresh.refresh_token, "shprt_2");
  assert.equal(later.credentials.accessToken, "shpat_3");
  const again = await loadConnection(env, "owner@acme.example", connection.id, Date.now() + 2 * 3600_000);
  assert.equal(again.credentials.accessToken, "shpat_3");
  assert.equal(shopify.tokenCalls.length, 3);
});

test("a store whose email already has an account must sign in by email link, not by installing", async (t) => {
  const { db, install } = world(t, "agency@example.com");
  db.seed("audit_jobs", {
    id: "job-1",
    owner_email: "agency@example.com",
    target_url: "https://agency.example/",
    target_host: "agency.example",
    status: "done",
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const done = await install();
  assert.equal(done.status, 200);
  assert.doesNotMatch(done.headers.get("set-cookie") || "", /__Host-sfk_session=[^;]{20,}/);
  assert.match(await done.text(), /already has an SEO Fix Kit account/);
  assert.equal(db.rows("SELECT * FROM fix_connections").length, 1);
});

test("an install never signs in an earlier installer when the store's email is now someone else's", async (t) => {
  const { db, install } = world(t, "new-owner@acme.example");
  const now = new Date().toISOString();
  db.seed("waitlist_leads", {
    email: "old-owner@acme.example",
    source: "shopify-app",
    utm_content: SHOP,
    created_at: now,
    updated_at: now
  });
  const done = await install();
  assert.equal(done.status, 200);
  const owners = db.rows("SELECT owner_email FROM beta_sessions").map((row) => row.owner_email);
  assert.deepEqual(owners, ["new-owner@acme.example"]);
  assert.deepEqual(
    db.rows("SELECT owner_email FROM fix_connections").map((row) => row.owner_email),
    ["new-owner@acme.example"]
  );
});

function billingWorld(t, shopEmail) {
  const base = world(t, shopEmail);
  const charges = new Map();
  const shopifyHandler = base.shopify.handler;
  base.env.DODO_SEOFIXKIT_ENVIRONMENT = "test";
  base.env.DODO_SEOFIXKIT_API_KEY = "dodo-test-key";
  base.env.DODO_SEOFIXKIT_PRODUCT_AGENCY_ID = "pdt_agency";
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (url.hostname === "test.dodopayments.com" && url.pathname === "/products/pdt_agency") {
      return Response.json({
        price: {
          type: "recurring_price",
          price: 24900,
          currency: "USD",
          payment_frequency_interval: "Month",
          payment_frequency_count: 1
        }
      });
    }
    if (url.hostname === "test.dodopayments.com" && url.pathname === "/products/pdt_sprint") {
      return Response.json({ price: { type: "one_time_price", price: 24900, currency: "USD" } });
    }
    if (url.hostname === "test.dodopayments.com" && url.pathname === "/discounts/code/NONPROFIT") {
      return Response.json({ type: "percentage", amount: 5000, subscription_cycles: 12 });
    }
    if (url.hostname === "test.dodopayments.com" && url.pathname === "/products/pdt_credits10") {
      return Response.json({ price: { type: "one_time_price", price: 1000, currency: "USD" } });
    }
    if (url.hostname === SHOP && url.pathname.endsWith("/graphql.json")) {
      const { query, variables } = JSON.parse(init.body);
      if (query.includes("partnerDevelopment"))
        return Response.json({ data: { shop: { plan: { partnerDevelopment: true } } } });
      for (const [key, type] of [
        ["appPurchaseOneTimeCreate", "AppPurchaseOneTime"],
        ["appSubscriptionCreate", "AppSubscription"]
      ]) {
        if (query.includes(key)) {
          const id = `gid://shopify/${type}/${charges.size + 1}`;
          const price = variables.price || variables.lineItems[0].plan.appRecurringPricingDetails.price;
          charges.set(id, { ...variables, price, status: "PENDING" });
          const node =
            key === "appPurchaseOneTimeCreate" ? { appPurchaseOneTime: { id } } : { appSubscription: { id } };
          return Response.json({
            data: {
              [key]: {
                ...node,
                confirmationUrl: `https://${SHOP}/admin/charges/${charges.size}/confirm`,
                userErrors: []
              }
            }
          });
        }
      }
      if (query.includes("appSubscriptionCancel")) {
        const charge = charges.get(variables.id);
        if (!charge || charge.refuseCancel) {
          return Response.json({
            data: { appSubscriptionCancel: { appSubscription: null, userErrors: [{ message: "Cannot cancel" }] } }
          });
        }
        charge.status = "CANCELLED";
        charge.prorate = variables.prorate;
        return Response.json({
          data: {
            appSubscriptionCancel: { appSubscription: { id: variables.id, status: "CANCELLED" }, userErrors: [] }
          }
        });
      }
      if (query.includes("node(id:")) {
        const charge = charges.get(variables.id);
        return Response.json({
          data: {
            node: charge && {
              id: variables.id,
              name: charge.name,
              status: charge.status,
              test: charge.test,
              price: { amount: charge.price.amount, currencyCode: charge.price.currencyCode },
              currentPeriodEnd: "2027-01-03T00:00:00Z",
              createdAt: new Date().toISOString(),
              trialDays: charge.trialDays || 0
            }
          }
        });
      }
    }
    return shopifyHandler(input, init);
  };
  return { ...base, charges };
}

test("a store installed from Shopify pays through Shopify Billing, and a cancelled plan turns off", async (t) => {
  const { db, env, install, charges, get } = billingWorld(t);
  const installed = await install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const report = JSON.parse(
    await (await import("node:fs/promises")).readFile(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8")
  );
  const now = new Date().toISOString();
  db.insert("audit_reports", {
    id: "acme-report-shop",
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    owner_email: "owner@acme.example",
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: new Date(Date.now() + 29 * 86_400_000).toISOString()
  });
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );

  const fixPack = await (await post("/api/beta/fix-request", { reportId: "acme-report-shop" })).json();
  assert.equal(fixPack.mode, "checkout", JSON.stringify(fixPack));
  assert.equal(fixPack.checkoutUrl, `https://${SHOP}/admin/charges/1/confirm`);
  const [purchaseId, purchase] = [...charges][0];
  assert.deepEqual(purchase.price, { amount: "99.00", currencyCode: "USD" });
  assert.equal(purchase.test, true);

  const returnPath = new URL(purchase.returnUrl);
  const declined = await get(`${returnPath.pathname}${returnPath.search}`);
  assert.match(await declined.text(), /checkout=cancelled/);
  assert.equal(db.rows("SELECT paid_at FROM fix_requests")[0].paid_at, null);

  charges.get(purchaseId).status = "ACTIVE";
  const accepted = await get(`${returnPath.pathname}${returnPath.search}`);
  assert.match(await accepted.text(), /\/beta\/reports\/acme-report-shop\?checkout=return/);
  await get(`${returnPath.pathname}${returnPath.search}`);
  const [paid] = db.rows("SELECT * FROM fix_requests");
  assert.equal(paid.status, "paid");
  assert.equal(paid.payment_id, purchaseId);
  assert.equal(paid.payment_amount, 9900);
  assert.equal(paid.is_test, 1);
  assert.equal(db.rows("SELECT * FROM fix_request_payments").length, 1);

  const agency = await (await post("/api/beta/agency-checkout", {})).json();
  assert.equal(agency.mode, "checkout", JSON.stringify(agency));
  const [subscriptionId, subscription] = [...charges][1];
  assert.deepEqual(subscription.price, { amount: "249.00", currencyCode: "USD" });
  charges.get(subscriptionId).status = "ACTIVE";
  const planReturn = new URL(subscription.returnUrl);
  await get(`${planReturn.pathname}${planReturn.search}`);
  const [entitlement] = db.rows("SELECT * FROM offer_entitlements");
  assert.equal(entitlement.status, "active");
  assert.equal(entitlement.provider, "shopify");
  assert.equal(entitlement.subscription_id, subscriptionId);
  assert.equal(entitlement.source, "shopify_billing_test", "a development-store charge is flagged as a test");
  const days = (Date.parse(entitlement.current_period_end) - Date.now()) / 86_400_000;
  assert.ok(days > 6 && days <= 7, `a test plan lasts a week, got ${days}`);
  assert.equal((await expireShopifyTestPlans(env)).expired, 0);
  assert.equal((await expireShopifyTestPlans(env, new Date(Date.now() + 8 * 86_400_000))).expired, 1);
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "expired");

  const portal = await (await post("/api/billing/portal", {})).json();
  assert.equal(portal.url, "https://admin.shopify.com/store/acme/settings/billing/subscriptions");

  const body = JSON.stringify({ app_subscription: { admin_graphql_api_id: subscriptionId, status: "CANCELLED" } });
  const { createHmac } = await import("node:crypto");
  const webhook = await app.fetch(
    new Request(`${ORIGIN}/api/webhooks/shopify`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-shopify-topic": "app_subscriptions/update",
        "x-shopify-shop-domain": SHOP,
        "x-shopify-hmac-sha256": createHmac("sha256", SECRET).update(body).digest("base64")
      },
      body
    }),
    env,
    ctx
  );
  assert.equal(webhook.status, 200);
  assert.notEqual(db.rows("SELECT status FROM offer_entitlements")[0].status, "active");
});

test("deleting an account cancels its Shopify-billed plan, and stops if Shopify refuses", async (t) => {
  const { db, env, install, charges, get } = billingWorld(t);
  const installed = await install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  const agency = await (await post("/api/beta/agency-checkout", {})).json();
  assert.equal(agency.mode, "checkout", JSON.stringify(agency));
  const [subscriptionId, subscription] = [...charges][0];
  subscription.status = "ACTIVE";
  const planReturn = new URL(subscription.returnUrl);
  await get(`${planReturn.pathname}${planReturn.search}`);
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "active");

  subscription.refuseCancel = true;
  const refused = await post("/api/account/delete", { confirmEmail: "owner@acme.example" });
  assert.equal(refused.status, 409);
  assert.deepEqual((await refused.json()).blockers, ["active_subscription"]);
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "active");

  subscription.refuseCancel = false;
  const deleted = await post("/api/account/delete", { confirmEmail: "owner@acme.example" });
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal(charges.get(subscriptionId).status, "CANCELLED");
  assert.deepEqual(db.rows("SELECT status FROM offer_entitlements WHERE status = 'active'"), []);
});

async function shopifyAgencyPlan(t, shopEmail) {
  const world = billingWorld(t, shopEmail);
  const installed = await world.install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      world.env,
      ctx
    );
  await post("/api/beta/agency-checkout", {});
  const [subscriptionId, subscription] = [...world.charges][0];
  subscription.status = "ACTIVE";
  const planReturn = new URL(subscription.returnUrl);
  await world.get(`${planReturn.pathname}${planReturn.search}`);
  const { createHmac } = await import("node:crypto");
  const shopifyUpdate = async (status) => {
    subscription.status = status;
    const body = JSON.stringify({ app_subscription: { admin_graphql_api_id: subscriptionId, status } });
    const response = await app.fetch(
      new Request(`${ORIGIN}/api/webhooks/shopify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-shopify-topic": "app_subscriptions/update",
          "x-shopify-shop-domain": SHOP,
          "x-shopify-hmac-sha256": createHmac("sha256", SECRET).update(body).digest("base64")
        },
        body
      }),
      world.env,
      ctx
    );
    assert.equal(response.status, 200);
  };
  const lifecycle = async () => (await world.get("/api/billing/lifecycle", session)).json();
  return { ...world, post, session, subscription, subscriptionId, shopifyUpdate, lifecycle };
}

const OWNER = "owner@acme-widgets.dev";
const DAY = 86_400_000;

function mailbox(env) {
  const sent = [];
  env.SEOFIXKIT_EMAIL_FROM = "hello@seofixkit.com";
  env.EMAIL = { send: async (message) => sent.push(message) };
  const tags = () => sent.map((message) => message.headers?.["X-SEOFIXKIT-Tag"]);
  return { sent, tags };
}

test("a frozen Shopify plan goes on hold, comes back when the store pays, and is cancelled if the account is deleted", async (t) => {
  const { db, post, subscription, shopifyUpdate } = await shopifyAgencyPlan(t);
  const plan = () => db.rows("SELECT status, revoked_at IS NOT NULL AS revoked FROM offer_entitlements")[0];

  await shopifyUpdate("FROZEN");
  assert.deepEqual(plan(), { status: "on_hold", revoked: 1 });
  await shopifyUpdate("ACTIVE");
  assert.deepEqual(plan(), { status: "active", revoked: 0 }, "paying Shopify again restores the plan");

  await shopifyUpdate("FROZEN");
  const deleted = await post("/api/account/delete", { confirmEmail: "owner@acme.example" });
  assert.equal(deleted.status, 200, await deleted.clone().text());
  assert.equal(subscription.status, "CANCELLED", "the frozen charge is cancelled in Shopify, so it can't resume");
});

test("a cancelled Shopify plan stays cancelled when an ACTIVE update arrives late", async (t) => {
  const { db, shopifyUpdate } = await shopifyAgencyPlan(t);
  await shopifyUpdate("CANCELLED");
  await shopifyUpdate("ACTIVE");
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "cancelled");
});

test("a frozen Shopify plan that comes back clears the payment banner, stops the reminders and says it's back on", async (t) => {
  const { env, shopifyUpdate, lifecycle } = await shopifyAgencyPlan(t, OWNER);
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const mail = mailbox(env);

  await shopifyUpdate("FROZEN");
  const frozen = await lifecycle();
  assert.equal(frozen.issue?.state, "on_hold");
  assert.equal(frozen.issue?.provider, "shopify", "the banner tells the merchant to pay Shopify, not update a card");
  await sendLifecycleEmails(env);
  const failed = mail.sent.find((message) => message.headers?.["X-SEOFIXKIT-Tag"] === "payment-failed");
  assert.ok(failed, mail.tags().join());
  assert.match(failed.text || failed.html, /Shopify bill/);

  await shopifyUpdate("ACTIVE");
  assert.equal((await lifecycle()).issue, null, "the payment banner goes once Shopify unfreezes the plan");
  await sendLifecycleEmails(env);
  assert.ok(mail.tags().includes("payment-recovered"), mail.tags().join());
  await sendLifecycleEmails(env, { now: new Date(Date.now() + 4 * DAY) });
  await sendLifecycleEmails(env, { now: new Date(Date.now() + 8 * DAY) });
  assert.deepEqual(
    mail.tags().filter((tag) => /^dunning/.test(tag)),
    [],
    "no payment reminders after the plan is back"
  );
});

test("a frozen Shopify plan that Shopify then cancels ends as cancelled and says so", async (t) => {
  const { env, db, shopifyUpdate, lifecycle } = await shopifyAgencyPlan(t, OWNER);
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const mail = mailbox(env);
  await shopifyUpdate("FROZEN");
  await shopifyUpdate("CANCELLED");
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "cancelled");
  const state = await lifecycle();
  assert.equal(state.issue, null);
  assert.equal(state.plan?.status, "cancelled");
  await sendLifecycleEmails(env);
  assert.ok(mail.tags().includes("plan-cancelled"), mail.tags().join());
});

test("a Shopify-billed plan can be cancelled in the app, without a pause or discount offer", async (t) => {
  const { env, db, post, lifecycle, subscription, shopifyUpdate } = await shopifyAgencyPlan(t, OWNER);
  const { sendLifecycleEmails } = await import("../worker/lib/lifecycle-emails.js");
  const mail = mailbox(env);

  const before = await lifecycle();
  assert.equal(before.plan.provider, "shopify");
  assert.equal(before.plan.cancellable, true);
  assert.equal(before.plan.resumable, false);
  assert.deepEqual(before.saveOffers, {});
  assert.deepEqual(before.pauseMonths, []);

  const save = await post("/api/billing/save", { offer: "pause", reason: "price", months: 1 });
  assert.equal(save.status, 409);
  assert.equal((await save.json()).code, "SHOPIFY_PLAN");

  subscription.refuseCancel = true;
  const refused = await post("/api/billing/cancel", { reason: "price" });
  assert.equal(refused.status, 502);
  assert.equal(
    db.rows("SELECT status FROM offer_entitlements")[0].status,
    "active",
    "nothing changes if Shopify says no"
  );

  subscription.refuseCancel = false;
  const cancelled = await post("/api/billing/cancel", { reason: "price" });
  assert.equal(cancelled.status, 200, await cancelled.clone().text());
  assert.equal((await cancelled.json()).endedNow, true);
  assert.equal(subscription.status, "CANCELLED");
  assert.equal(subscription.prorate, true, "Shopify credits the unused days");
  assert.deepEqual(db.rows("SELECT status, revoked_at IS NOT NULL AS revoked FROM offer_entitlements")[0], {
    status: "cancelled",
    revoked: 1
  });
  assert.equal((await lifecycle()).plan.cancellable, false);

  await shopifyUpdate("CANCELLED");
  await sendLifecycleEmails(env);
  assert.deepEqual(
    mail.tags().filter((tag) => tag === "plan-cancelled"),
    ["plan-cancelled"],
    "one cancellation email, not one from the app and another from the webhook"
  );
  assert.equal(
    db.rows("SELECT * FROM offer_entitlement_events WHERE event = 'subscription_inactive'").length,
    1,
    "Shopify's own cancel webhook doesn't log a second ending"
  );
});

const adminSend = (env, path, body) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: "Bearer admin-token", "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {})
    }),
    env,
    ctx
  );

test("a Shopify-billed store buys add-ons on its Shopify bill and never sees a Dodo checkout", async (t) => {
  const { env, db, post, get, session, charges } = await shopifyAgencyPlan(t, OWNER);
  env.DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID = "pdt_credits10";
  env.SEOFIXKIT_NONPROFIT_DISCOUNT_CODE = "NONPROFIT";

  const extras = await (await get("/api/billing/extras", session)).json();
  assert.equal(extras.shopifyBilled, true);
  assert.ok(extras.addons.some((addon) => addon.key === "data_credits_10"));
  assert.equal(extras.nonprofit.available, true, "the nonprofit discount reaches a Shopify bill too");

  const checkout = await (await post("/api/billing/addon-checkout", { addon: "data_credits_10" })).json();
  assert.equal(new URL(checkout.checkoutUrl).hostname, SHOP, JSON.stringify(checkout));
  const [chargeId, charge] = [...charges].at(-1);
  assert.match(chargeId, /AppPurchaseOneTime/);
  assert.deepEqual(charge.price, { amount: "10.00", currencyCode: "USD" });
  const back = new URL(charge.returnUrl);
  const numericId = chargeId.split("/").at(-1);

  await get(`${back.pathname}${back.search}&charge_id=${numericId}`);
  assert.equal(db.rows("SELECT * FROM addon_purchases").length, 0, "nothing is granted before the merchant approves");

  charge.status = "ACTIVE";
  await get(`${back.pathname}${back.search}&charge_id=${numericId}`);
  await get(`${back.pathname}${back.search}&charge_id=${numericId}`);
  const purchases = db.rows("SELECT payment_id, addon_key, credit_usd, amount, currency FROM addon_purchases");
  assert.deepEqual(purchases, [
    { payment_id: chargeId, addon_key: "data_credits_10", credit_usd: 10, amount: 1000, currency: "USD" }
  ]);

  env.ADMIN_EXPORT_TOKEN = "admin-token";
  const listed = await (await adminSend(env, "/admin/shopify-purchases")).json();
  assert.equal(listed.purchases[0].chargeId, chargeId, JSON.stringify(listed));
  const refund = await (await adminSend(env, "/admin/shopify-refunds", { chargeId: numericId })).json();
  assert.deepEqual(refund.addon, { key: "data_credits_10", revoked: true, full: true }, JSON.stringify(refund));
  const [row] = db.rows("SELECT refunded_at, revoked_by FROM addon_purchases");
  assert.ok(row.refunded_at, "a refunded add-on's credit stops counting");
  assert.equal(row.revoked_by, "shopify.refund");
  assert.equal(
    (await adminSend(env, "/admin/shopify-refunds", { chargeId: "gid://shopify/AppPurchaseOneTime/999" })).status,
    404
  );
});

test("the Shopify app config grants exactly the scopes the code asks for", () => {
  const toml = readFileSync(new URL("../integrations/shopify/shopify.app.toml", import.meta.url), "utf8");
  const section = toml.split("[access_scopes]")[1] || "";
  const match = section.match(/^\s*scopes\s*=\s*"([^"]*)"/m);
  assert.ok(match, "shopify.app.toml has an [access_scopes] scopes line");
  const declared = match[1]
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
  assert.deepEqual([...declared].sort(), [...SHOPIFY_SCOPES].sort());
  assert.doesNotMatch(toml, /use_legacy_install_flow\s*=\s*true/);
});

test("a first Pro plan on Shopify gets the same free trial the billing page promises", async (t) => {
  const { db, env, install, charges, get } = billingWorld(t, OWNER);
  const installed = await install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID = "pdt_agency";
  const now = new Date().toISOString();
  db.insert("site_claims", {
    id: "claim-1",
    owner_email: OWNER,
    host: "acme-widgets.example",
    verification_token: "sfk-x",
    status: "verified",
    verification_method: "shopify",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
  const summary = await (await get("/api/billing/summary", session)).json();
  assert.equal(summary.monitoring.trial.days, 7);
  assert.equal(summary.monitoring.trial.provider, "shopify");

  const checkout = await (await post("/api/beta/monitoring-checkout", { targetHost: "acme-widgets.example" })).json();
  assert.equal(checkout.mode, "checkout", JSON.stringify(checkout));
  assert.equal(checkout.trialDays, 7);
  const [, subscription] = [...charges].at(-1);
  assert.equal(subscription.trialDays, 7, "Shopify holds the first charge for the trial");
  subscription.status = "ACTIVE";
  const back = new URL(subscription.returnUrl);
  await get(`${back.pathname}${back.search}`);
  const [plan] = db.rows("SELECT trial_ends_at FROM offer_entitlements");
  const days = (Date.parse(plan.trial_ends_at) - Date.now()) / 86_400_000;
  assert.ok(days > 6.9 && days <= 7, `trial ends in 7 days, got ${days}`);
  assert.equal(db.rows("SELECT * FROM pro_trials").length, 1, "one trial per person, even after a reinstall");
  const after = await (await get("/api/billing/summary", session)).json();
  assert.equal(after.monitoring.trial.days, 0);
});

test("a Shopify Pro trialist who upgrades to Agency keeps the trial and its end date", async (t) => {
  const { db, env, install, charges, get } = billingWorld(t, OWNER);
  const installed = await install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID = "pdt_agency";
  const now = new Date().toISOString();
  db.insert("site_claims", {
    id: "claim-1",
    owner_email: OWNER,
    host: "acme-widgets.example",
    verification_token: "sfk-x",
    status: "verified",
    verification_method: "shopify",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
  await post("/api/beta/monitoring-checkout", { targetHost: "acme-widgets.example" });
  const [, pro] = [...charges].at(-1);
  pro.status = "ACTIVE";
  const proBack = new URL(pro.returnUrl);
  await get(`${proBack.pathname}${proBack.search}`);
  const endsAt = new Date(Date.now() + 2.5 * 86_400_000).toISOString();
  await db.prepare("UPDATE pro_trials SET ends_at = ?").bind(endsAt).run();
  await db.prepare("UPDATE offer_entitlements SET trial_ends_at = ?").bind(endsAt).run();

  const upgrade = await (await post("/api/beta/agency-checkout", {})).json();
  assert.equal(upgrade.mode, "checkout", JSON.stringify(upgrade));
  assert.match(upgrade.message, /trial carries on with Agency, so you pay nothing today/);
  assert.equal(upgrade.trial.endsAt, endsAt);
  const [agencyId, agency] = [...charges].at(-1);
  assert.match(agency.name, /Agency/);
  assert.equal(agency.trialDays, 3, "Shopify holds the Agency charge until the trial's original end");
  agency.status = "ACTIVE";
  const back = new URL(agency.returnUrl);
  await get(`${back.pathname}${back.search}`);
  const [row] = db.rows(
    "SELECT trial_ends_at FROM offer_entitlements WHERE offer_key = 'agency_workspace' AND status = 'active'"
  );
  assert.equal(row?.trial_ends_at, endsAt, "Agency keeps the trial's original end date");
  assert.equal(db.rows("SELECT subscription_id FROM pro_trials")[0].subscription_id, agencyId);
});

test("a Shopify-billed store pays for a Repair Sprint on its Shopify bill", async (t) => {
  const { env, db, post, get, charges } = await shopifyAgencyPlan(t, OWNER);
  env.DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID = "pdt_sprint";
  const now = new Date().toISOString();
  db.insert("audit_reports", {
    id: "sprint-report",
    url: "https://acme-widgets.example/",
    origin: "https://acme-widgets.example",
    score: 70,
    summary_json: "{}",
    report_json: JSON.stringify({ url: "https://acme-widgets.example/", pages: [] }),
    created_at: now,
    updated_at: now,
    owner_email: OWNER,
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: new Date(Date.now() + 29 * DAY).toISOString()
  });
  db.insert("repair_proposals", {
    id: "proposal-1",
    report_id: "sprint-report",
    owner_email: OWNER,
    issue_id: "missing-title",
    execution_mode: "manual_task",
    approval_status: "approved",
    delivery_status: "draft",
    priority: 1,
    created_at: now,
    updated_at: now
  });

  const response = await post("/api/beta/repair-sprint-checkout", { reportId: "sprint-report" });
  const checkout = await response.json();
  assert.equal(response.status, 200, JSON.stringify(checkout));
  assert.equal(new URL(checkout.checkoutUrl).hostname, SHOP, "never a Dodo checkout for a Shopify store");
  const [chargeId, charge] = [...charges].at(-1);
  assert.match(chargeId, /AppPurchaseOneTime/);
  assert.deepEqual(charge.price, { amount: "249.00", currencyCode: "USD" });
  const back = new URL(charge.returnUrl);

  await get(`${back.pathname}${back.search}`);
  assert.equal(db.rows("SELECT paid_at FROM fix_requests")[0].paid_at, null, "unpaid until the merchant approves");
  charge.status = "ACTIVE";
  await get(`${back.pathname}${back.search}`);
  const [paid] = db.rows("SELECT status, payment_id, payment_amount FROM fix_requests");
  assert.deepEqual(paid, { status: "paid", payment_id: chargeId, payment_amount: 24900 });

  env.ADMIN_EXPORT_TOKEN = "admin-token";
  const partial = await (await adminSend(env, "/admin/shopify-refunds", { chargeId, amount: 4900 })).json();
  assert.equal(partial.fixRequest.full, false, JSON.stringify(partial));
  assert.equal(db.rows("SELECT status FROM fix_requests")[0].status, "paid", "a partial refund keeps the sprint");
  const rest = await (
    await adminSend(env, "/admin/shopify-refunds", { chargeId, reason: "Queue couldn't start" })
  ).json();
  assert.equal(rest.fixRequest.full, true);
  const [refunded] = db.rows("SELECT status, refund_amount, refunded_at FROM fix_requests");
  assert.equal(refunded.status, "refunded");
  assert.equal(refunded.refund_amount, 24900);
  assert.ok(refunded.refunded_at);
  const again = await adminSend(env, "/admin/shopify-refunds", { chargeId });
  assert.equal(again.status, 409, "a second click does not record the refund twice");
  assert.equal((await again.json()).code, "ALREADY_REFUNDED");
  const events = db.rows("SELECT event, actor_type FROM fix_request_events WHERE event LIKE '%refund%'");
  assert.deepEqual(
    events.map((row) => `${row.event}:${row.actor_type}`),
    ["partial_refund_succeeded:shopify", "refund_succeeded:shopify"]
  );

  db.sqlite.exec("UPDATE fix_requests SET payment_amount = 0, refund_amount = 0, refunded_at = NULL, status = 'paid'");
  assert.equal((await adminSend(env, "/admin/shopify-refunds", { chargeId })).status, 200);
  const twice = await adminSend(env, "/admin/shopify-refunds", { chargeId });
  assert.equal(twice.status, 409, "a free order is recorded as refunded once");
});

test("an approved nonprofit discount lands on the Shopify Pro charge", async (t) => {
  const { db, env, install, charges, get } = billingWorld(t, OWNER);
  const installed = await install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      env,
      ctx
    );
  env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID = "pdt_agency";
  env.SEOFIXKIT_NONPROFIT_DISCOUNT_CODE = "NONPROFIT";
  const now = new Date().toISOString();
  db.insert("site_claims", {
    id: "claim-np",
    owner_email: OWNER,
    host: "acme-widgets.example",
    verification_token: "sfk-x",
    status: "verified",
    verification_method: "shopify",
    created_at: now,
    updated_at: now,
    verified_at: now
  });
  db.insert("discount_requests", {
    id: "np-1",
    owner_email: OWNER,
    kind: "nonprofit",
    organisation: "Acme Trust",
    note: "",
    status: "approved",
    created_at: now,
    decided_at: now
  });
  const checkout = await (await post("/api/beta/monitoring-checkout", { targetHost: "acme-widgets.example" })).json();
  assert.equal(checkout.mode, "checkout", JSON.stringify(checkout));
  const [, subscription] = [...charges].at(-1);
  assert.deepEqual(subscription.lineItems[0].plan.appRecurringPricingDetails.discount, {
    value: { percentage: 0.5 },
    durationLimitInIntervals: 12
  });
  subscription.status = "ACTIVE";
  const back = new URL(subscription.returnUrl);
  await get(`${back.pathname}${back.search}`);
  assert.ok(db.rows("SELECT used_at FROM discount_requests")[0].used_at, "the discount is used once");
});

test("a refunded Shopify plan ends at once and Shopify stops billing it, with no second prorated credit", async (t) => {
  const { env, db, subscription, subscriptionId, shopifyUpdate } = await shopifyAgencyPlan(t, OWNER);
  env.ADMIN_EXPORT_TOKEN = "admin-token";
  const listed = await (await adminSend(env, "/admin/shopify-purchases")).json();
  const plan = listed.purchases.find((item) => item.chargeId === subscriptionId);
  assert.ok(plan?.plan, JSON.stringify(listed));
  assert.equal(plan.proratedCredit, false);

  const partial = await (
    await adminSend(env, "/admin/shopify-refunds", { chargeId: subscriptionId, amount: 500 })
  ).json();
  assert.equal(partial.plan.full, false, JSON.stringify(partial));
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "active", "a partial refund keeps the plan");
  assert.notEqual(subscription.status, "CANCELLED");

  const numericId = subscriptionId.split("/").at(-1);
  const full = await (await adminSend(env, "/admin/shopify-refunds", { chargeId: numericId })).json();
  assert.deepEqual(
    full.plan,
    { full: true, revoked: 1, cancelledAtShopify: true, prorated: false },
    JSON.stringify(full)
  );
  assert.equal(subscription.status, "CANCELLED", "Shopify stops billing the refunded plan");
  assert.equal(subscription.prorate, false, "no prorated credit on top of the refund");
  const [row] = db.rows("SELECT status, revoked_at FROM offer_entitlements");
  assert.equal(row.status, "refunded");
  assert.ok(row.revoked_at);
  await shopifyUpdate("CANCELLED");
  assert.equal(
    db.rows("SELECT status FROM offer_entitlements")[0].status,
    "refunded",
    "Shopify's webhook keeps it refunded"
  );
  const events = db.rows(
    "SELECT event FROM offer_entitlement_events WHERE event IN ('payment_reversed', 'partial_refund_recorded')"
  );
  assert.deepEqual(
    events.map((event) => event.event),
    ["partial_refund_recorded", "payment_reversed"]
  );
});

test("a Shopify plan cancelled in the app can't be refunded in full on top of Shopify's prorated credit", async (t) => {
  const { env, db, post, subscriptionId } = await shopifyAgencyPlan(t, OWNER);
  env.ADMIN_EXPORT_TOKEN = "admin-token";
  assert.equal((await post("/api/billing/cancel", { reason: "price" })).status, 200);
  const listed = await (await adminSend(env, "/admin/shopify-purchases")).json();
  assert.equal(listed.purchases.find((item) => item.chargeId === subscriptionId).proratedCredit, true);

  const full = await adminSend(env, "/admin/shopify-refunds", { chargeId: subscriptionId });
  assert.equal(full.status, 409);
  assert.equal((await full.json()).code, "PRORATED_CREDIT_GIVEN");
  const used = await (
    await adminSend(env, "/admin/shopify-refunds", { chargeId: subscriptionId, amount: 1200 })
  ).json();
  assert.equal(used.plan.full, false, JSON.stringify(used));
  assert.equal(used.plan.prorated, true);
  assert.equal(db.rows("SELECT status FROM offer_entitlements")[0].status, "cancelled");
});

async function shopifyFixPackCheckout(t) {
  const world = billingWorld(t);
  const installed = await world.install();
  const session = installed.headers.get("set-cookie").match(/__Host-sfk_session=[^;]+/)[0];
  const now = new Date().toISOString();
  const report = JSON.parse(readFileSync(new URL("../e2e/fixtures/report.json", import.meta.url), "utf8"));
  world.db.insert("audit_reports", {
    id: "acme-report-shop",
    url: report.url,
    origin: report.origin,
    score: report.score,
    summary_json: "{}",
    report_json: JSON.stringify(report),
    created_at: now,
    updated_at: now,
    owner_email: "owner@acme.example",
    owner_session_hash: "s",
    target_host: "acme-widgets.example",
    expires_at: new Date(Date.now() + 29 * DAY).toISOString()
  });
  const post = (path, body) =>
    app.fetch(
      new Request(`${ORIGIN}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: session },
        body: JSON.stringify(body)
      }),
      world.env,
      ctx
    );
  const checkout = await (await post("/api/beta/fix-request", { reportId: "acme-report-shop" })).json();
  assert.equal(checkout.mode, "checkout", JSON.stringify(checkout));
  const [chargeId, charge] = [...world.charges].at(-1);
  const { createHmac } = await import("node:crypto");
  const purchaseUpdate = async (id, status, shop = SHOP) => {
    const body = JSON.stringify({ app_purchase_one_time: { admin_graphql_api_id: id, name: "x", status } });
    const response = await app.fetch(
      new Request(`${ORIGIN}/api/webhooks/shopify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-shopify-topic": "app_purchases_one_time/update",
          "x-shopify-shop-domain": shop,
          "x-shopify-hmac-sha256": createHmac("sha256", SECRET).update(body).digest("base64")
        },
        body
      }),
      world.env,
      ctx
    );
    assert.equal(response.status, 200);
  };
  const order = () => world.db.rows("SELECT status, paid_at, payment_id, payment_amount FROM fix_requests")[0];
  const paidEvents = () => world.db.rows("SELECT * FROM fix_request_events WHERE event = 'payment_succeeded'").length;
  return { ...world, post, session, chargeId, charge, purchaseUpdate, order, paidEvents };
}

test("a Fix Pack the merchant approves without coming back unlocks from Shopify's purchase update, once", async (t) => {
  const { db, get, chargeId, charge, purchaseUpdate, order, paidEvents } = await shopifyFixPackCheckout(t);

  await purchaseUpdate(chargeId, "ACTIVE");
  assert.equal(order().paid_at, null, "the update's own status is not trusted until Shopify confirms the charge");

  charge.status = "ACTIVE";
  await purchaseUpdate(chargeId, "ACTIVE", "other-store.myshopify.com");
  assert.equal(order().paid_at, null, "an update from another store changes nothing");

  await purchaseUpdate(chargeId, "ACTIVE");
  await purchaseUpdate(chargeId, "ACTIVE");
  const back = new URL(charge.returnUrl);
  const returned = await get(`${back.pathname}${back.search}`);
  assert.match(await returned.text(), /checkout=return/, "coming back late still lands on the paid report");

  assert.deepEqual(
    { ...order(), paid_at: Boolean(order().paid_at) },
    {
      status: "paid",
      paid_at: true,
      payment_id: chargeId,
      payment_amount: 9900
    }
  );
  assert.equal(db.rows("SELECT * FROM fix_request_payments").length, 1);
  assert.equal(paidEvents(), 1, "the update, its repeat and the late return unlock the order once");
});

test("unpaid Shopify Fix Packs are checked on a schedule, so a lost update still unlocks the order", async (t) => {
  const { env, chargeId, charge, order, paidEvents } = await shopifyFixPackCheckout(t);
  const { settleUnpaidShopifyCharges } = await import("../worker/routes/billing/shopify-charges.js");

  assert.deepEqual(await settleUnpaidShopifyCharges(env), { checked: 1, paid: 0, held: 0 });
  assert.equal(order().status, "checkout_created", "a charge the merchant hasn't approved stays unpaid");

  charge.status = "ACTIVE";
  assert.deepEqual(await settleUnpaidShopifyCharges(env), { checked: 1, paid: 1, held: 0 });
  assert.equal(order().payment_id, chargeId);
  assert.deepEqual(await settleUnpaidShopifyCharges(env), { checked: 0, paid: 0, held: 0 });
  assert.equal(
    (await settleUnpaidShopifyCharges(env, new Date(Date.now() + 4 * DAY))).checked,
    0,
    "charges older than three days are left to the admin"
  );
  assert.equal(paidEvents(), 1);
});

test("a Shopify add-on the merchant approves without coming back is still granted, once", async (t) => {
  const { env, db, post, charges } = await shopifyAgencyPlan(t, OWNER);
  env.DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID = "pdt_credits10";
  await post("/api/billing/addon-checkout", { addon: "data_credits_10" });
  const [chargeId, charge] = [...charges].at(-1);
  charge.status = "ACTIVE";
  const { createHmac } = await import("node:crypto");
  const body = JSON.stringify({ app_purchase_one_time: { admin_graphql_api_id: chargeId, status: "ACTIVE" } });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await app.fetch(
      new Request(`${ORIGIN}/api/webhooks/shopify`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-shopify-topic": "app_purchases_one_time/update",
          "x-shopify-shop-domain": SHOP,
          "x-shopify-hmac-sha256": createHmac("sha256", SECRET).update(body).digest("base64")
        },
        body
      }),
      env,
      ctx
    );
    assert.equal(response.status, 200);
  }
  assert.deepEqual(db.rows("SELECT payment_id, addon_key, amount, currency FROM addon_purchases"), [
    { payment_id: chargeId, addon_key: "data_credits_10", amount: 1000, currency: "USD" }
  ]);
});

test("the Shopify app listens for one-time purchase updates", () => {
  const toml = readFileSync(new URL("../integrations/shopify/shopify.app.toml", import.meta.url), "utf8");
  assert.match(toml, /topics = \[[^\]]*"app_purchases_one_time\/update"/);
});
