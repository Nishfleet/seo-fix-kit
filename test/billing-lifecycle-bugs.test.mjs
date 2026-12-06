import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes } from "node:crypto";
import test from "node:test";
import fc from "fast-check";
import { app } from "../worker/index.js";
import { hasFullReportAccess } from "../worker/lib/plan-access.js";
import { openPause, resumeDuePauses } from "../worker/lib/retention.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const OWNER = "owner@acme.dev";
const DAY = 86_400_000;
const SECRET = `whsec_${randomBytes(24).toString("base64")}`;
const iso = (days) => new Date(Date.now() - days * DAY).toISOString();
const ctx = { waitUntil() {}, passThroughOnException() {} };
const ENV = {
  DODO_SEOFIXKIT_API_KEY: "k",
  DODO_SEOFIXKIT_ENVIRONMENT: "test_mode",
  DODO_SEOFIXKIT_BRAND_ID: "brand-1",
  DODO_SEOFIXKIT_WEBHOOK_SECRET: SECRET,
  DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_pro",
  DODO_SEOFIXKIT_PRODUCT_AGENCY_ID: "pdt_agency",
  DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix",
  SEOFIXKIT_SAVE_DISCOUNT_PERCENT: "20",
  SEOFIXKIT_TEASER_REPORTS: "true"
};

function webhook(payload, id) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(SECRET.replace(/^whsec_/, ""), "base64");
  const sig = `v1,${createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64")}`;
  return new Request(`${ORIGIN}/api/webhooks/dodo`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": ts,
      "webhook-signature": sig
    },
    body
  });
}

async function send(env, request) {
  const response = await app.fetch(request, env, ctx);
  return { status: response.status, body: await response.json().catch(() => null) };
}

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

function stubFetch(t, reply = () => Response.json({ ok: true, status: "active" })) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || "GET", body: init.body ? JSON.parse(init.body) : null });
    return reply(String(url), calls.length);
  };
  t.after(() => (globalThis.fetch = original));
  return calls;
}

function proPlan(db, { id = "ent-pro", status = "active", subscriptionId = "sub_pro", createdDaysAgo = 40 } = {}) {
  db.insert("offer_entitlements", {
    id,
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    status,
    source: "dodo_subscription",
    provider: "dodo",
    product_id: "pdt_pro",
    subscription_id: subscriptionId,
    current_period_end: iso(-10),
    created_at: iso(createdDaysAgo),
    updated_at: iso(1)
  });
}

const api = (env, token, path, body) =>
  app.fetch(
    new Request(`${ORIGIN}${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        cookie: `sfk_beta_session=${token}`,
        origin: ORIGIN,
        ...(body ? { "content-type": "application/json" } : {})
      },
      body: body ? JSON.stringify(body) : undefined
    }),
    env,
    ctx
  );

test("starting Agency cancels a Pro plan billed on its own subscription", async (t) => {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  proPlan(db);
  const calls = stubFetch(t);
  const result = await send(
    env,
    webhook(
      {
        type: "subscription.active",
        data: {
          subscription_id: "sub_ag",
          status: "active",
          brand_id: "brand-1",
          customer: { email: OWNER },
          product_cart: [{ product_id: "pdt_agency", quantity: 1 }],
          metadata: { product_key: "seofixkit_agency_workspace", offer_key: "agency_workspace", owner_email: OWNER }
        }
      },
      "wh-agency"
    )
  );
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const rows = db.rows("SELECT offer_key, status FROM offer_entitlements ORDER BY offer_key");
  assert.deepEqual(rows, [
    { offer_key: "agency_workspace", status: "active" },
    { offer_key: "proof_monitoring", status: "plan_changed" }
  ]);
  assert.ok(
    calls.some(
      (call) =>
        call.method === "PATCH" && call.url.endsWith("/subscriptions/sub_pro") && call.body?.status === "cancelled"
    ),
    JSON.stringify(calls)
  );
});

test("a refunded or charged-back plan stays locked whatever Dodo sends next", async (t) => {
  stubFetch(t);
  let run = 0;
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom("refund.succeeded", "dispute.lost", "dispute.accepted"),
      fc.constantFrom("cancelled", "expired", "failed", "on_hold"),
      async (reversal, nextStatus) => {
        run += 1;
        const db = createTestD1();
        const env = { ...ENV, WAITLIST_DB: db };
        proPlan(db, { subscriptionId: "sub_1", createdDaysAgo: 20 });
        db.insert("audit_reports", {
          id: "rep1",
          url: "https://acme.dev/",
          origin: "https://acme.dev",
          score: 50,
          summary_json: "{}",
          report_json: "{}",
          created_at: iso(1),
          updated_at: iso(1),
          owner_email: OWNER,
          owner_session_hash: "s",
          target_host: "acme.dev"
        });
        const revoked = await send(
          env,
          webhook(
            { type: reversal, data: { payment_id: "pay_1", subscription_id: "sub_1", refund_id: "r1" } },
            `a${run}`
          )
        );
        assert.equal(revoked.body?.reason, "plan_revoked", JSON.stringify(revoked.body));
        await send(
          env,
          webhook(
            {
              type: `subscription.${nextStatus}`,
              data: {
                subscription_id: "sub_1",
                status: nextStatus,
                brand_id: "brand-1",
                customer: { email: OWNER },
                product_cart: [{ product_id: "pdt_pro", quantity: 1 }],
                metadata: {
                  product_key: "seofixkit_proof_monitoring",
                  offer_key: "proof_monitoring",
                  owner_email: OWNER
                }
              }
            },
            `b${run}`
          )
        );
        assert.equal(await hasFullReportAccess(env, { ownerEmail: OWNER }, "rep1"), false);
        const [row] = db.rows("SELECT status FROM offer_entitlements");
        assert.ok(["refunded", "disputed"].includes(row.status), row.status);
      }
    ),
    { numRuns: 12 }
  );
});

test("a dispute won after the plan was cancelled does not make it active again", async (t) => {
  stubFetch(t);
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  proPlan(db, { subscriptionId: "sub_1" });
  await send(env, webhook({ type: "dispute.lost", data: { payment_id: "pay_1", subscription_id: "sub_1" } }, "d1"));
  const won = await send(
    env,
    webhook({ type: "dispute.won", data: { payment_id: "pay_1", subscription_id: "sub_1" } }, "d2")
  );
  assert.equal(won.body?.reason, "plan_restored", JSON.stringify(won.body));
  const [row] = db.rows("SELECT status, revoked_at FROM offer_entitlements");
  assert.equal(row.status, "cancelled");
  assert.ok(row.revoked_at);
});

test("cancelling a paused plan closes the pause, so nothing resumes it later", async (t) => {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  const token = signIn(db, OWNER);
  proPlan(db, { subscriptionId: "sub_1" });
  const calls = stubFetch(t);
  let response = await api(env, token, "/api/billing/save", { offer: "pause", reason: "unused", months: 1 });
  assert.equal(response.status, 200, await response.text());
  await db.prepare("UPDATE offer_entitlements SET status = 'paused', revoked_at = ?").bind(iso(0)).run();
  response = await api(env, token, "/api/billing/cancel", { reason: "unused" });
  assert.equal(response.status, 200, await response.text());
  assert.equal(await openPause(env, OWNER), null);
  calls.length = 0;
  await resumeDuePauses(env, { now: new Date(Date.now() + 40 * DAY) });
  assert.ok(!calls.some((call) => call.body?.status === "active"), JSON.stringify(calls));
});

test("a pause whose plan is no longer paused is closed instead of resumed", async (t) => {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  proPlan(db, { subscriptionId: "sub_1", status: "cancelled" });
  db.insert("retention_actions", {
    id: "ra1",
    owner_email: OWNER,
    offer_key: "proof_monitoring",
    subscription_id: "sub_1",
    offer: "pause",
    outcome: "saved",
    resume_at: iso(1),
    created_at: iso(30)
  });
  const calls = stubFetch(t);
  assert.deepEqual(await resumeDuePauses(env), []);
  assert.equal(calls.length, 0);
  assert.equal(await openPause(env, OWNER), null);
});

test("each save offer can be taken once a year", async (t) => {
  const db = createTestD1();
  const env = { ...ENV, WAITLIST_DB: db };
  const token = signIn(db, OWNER);
  proPlan(db, { subscriptionId: "sub_1" });
  const calls = stubFetch(t, (url, n) => Response.json({ code: `SAVE${n}`, status: "active" }));
  const first = await api(env, token, "/api/billing/save", { offer: "discount", reason: "price" });
  assert.equal(first.status, 200, await first.text());
  const again = await api(env, token, "/api/billing/save", { offer: "discount", reason: "price" });
  assert.equal(again.status, 409);
  assert.equal(calls.filter((call) => call.url.endsWith("/discounts")).length, 1);
  const lifecycle = await (await api(env, token, "/api/billing/lifecycle")).json();
  assert.equal(lifecycle.saveOffers.price, null);
});
