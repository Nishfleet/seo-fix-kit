import assert from "node:assert/strict";
import test from "node:test";
import fc from "fast-check";
import { buildPaymentNotificationEmail, buildStatusNotificationEmail } from "../shared/fulfillment.js";
import { OFFER_KEYS } from "../shared/offers.js";
import { deliveryNote } from "../worker/lib/fix-pack-delivery.js";
import { buildRecovered, sendLifecycleEmails } from "../worker/lib/lifecycle-emails.js";
import { formatMinorCurrency } from "../worker/lib/plan-pricing.js";
import { notifyPaymentSucceeded } from "../worker/routes/billing/fix-request-notifications.js";
import { createTestD1 } from "./support/d1.mjs";

const ORIGIN = "https://seofixkit.com";
const FIX_REQUEST = {
  id: "fix-1",
  report_id: "",
  owner_email: "sam@acme.dev",
  target_url: "https://acme.example/",
  target_host: "acme.example",
  is_test: 1
};
const amountOf = (/** @type {string} */ text) => Number(text.replace(/[^\d.]/g, ""));

test("a receipt and a plan price show three-decimal currencies at a thousand minor units each", () => {
  fc.assert(
    fc.property(
      fc.constantFrom("BHD", "JOD", "KWD", "OMR", "TND"),
      fc.integer({ min: 1, max: 100_000_000 }),
      (currency, minor) => {
        const { text } = buildPaymentNotificationEmail({
          appOrigin: ORIGIN,
          fixRequest: FIX_REQUEST,
          payment: { amount: minor, currency }
        });
        assert.equal(amountOf(text.match(/^Amount: (.*)$/m)[1]), minor / 1000);
        assert.equal(amountOf(formatMinorCurrency(minor, currency)), minor / 1000);
      }
    )
  );
});

test("a delivery email never counts fewer problems when the rerun found more", () => {
  const count = fc.integer({ min: 0, max: 500 });
  fc.assert(
    fc.property(count, count, (beforeFindings, afterFindings) => {
      const { text, html } = buildStatusNotificationEmail({
        appOrigin: ORIGIN,
        fixRequest: FIX_REQUEST,
        status: "delivered",
        beforeAfter: { beforeFindings, afterFindings }
      });
      for (const body of [text, html]) {
        assert.equal(body.includes("fewer"), afterFindings <= beforeFindings);
      }
    })
  );
});

test("the delivery note says the score went up only when it did", () => {
  const score = fc.integer({ min: 0, max: 100 });
  fc.assert(
    fc.property(score, score, fc.boolean(), (beforeScore, drawn, unchanged) => {
      const afterScore = unchanged ? beforeScore : Math.max(beforeScore, drawn);
      const note = deliveryNote({ beforeScore, afterScore, beforeFindings: 9, afterFindings: 4 });
      assert.equal(note.includes("up from"), afterScore > beforeScore);
    })
  );
});

test("a plan payment email that names a pre-tax amount says tax comes on top", () => {
  fc.assert(
    fc.property(fc.integer({ min: 100, max: 1_000_000 }), (amountMinor) => {
      const email = buildRecovered({
        appOrigin: ORIGIN,
        offerKey: OFFER_KEYS.MONITORING,
        amountMinor,
        currency: "USD",
        paidAt: "2026-12-01T00:00:00Z"
      });
      assert.match(email.text, /Plus any tax that applies\./);
      assert.match(email.html, /Plus any tax that applies\./);
    })
  );
});

test("a failed plan payment email says tax comes on top of the amount", async () => {
  const db = createTestD1();
  const now = new Date("2026-12-01T12:00:00Z");
  db.insert("dodo_webhook_events", {
    webhook_id: "wh-1",
    event_type: "subscription.on_hold",
    status: "processed",
    payload_hash: "hash",
    payload_json: JSON.stringify({ data: { recurring_pre_tax_amount: 2900, currency: "USD" } }),
    first_received_at: now.toISOString(),
    last_received_at: now.toISOString(),
    created_at: now.toISOString(),
    updated_at: now.toISOString()
  });
  db.insert("offer_entitlement_events", {
    id: "event-1",
    owner_email: "sam@acme.dev",
    offer_key: OFFER_KEYS.MONITORING,
    event: "subscription_inactive",
    from_status: "active",
    to_status: "on_hold",
    detail_json: JSON.stringify({ webhookId: "wh-1" }),
    created_at: now.toISOString()
  });
  const { env, sent } = mailer(db);
  await sendLifecycleEmails(env, { now, appOrigin: ORIGIN });
  const email = sent.find((message) => /didn't go through/.test(message.subject));
  assert.match(email.text, /Amount: \$29\.00\nFailed on: 1 Dec 2026\n\nPlus any tax that applies\./);
});

/** @param {any} db @param {number} [failures] */
function mailer(db, failures = 0) {
  /** @type {any[]} */
  const sent = [];
  let left = failures;
  const env = {
    SEOFIXKIT_EMAIL_FROM: "SEO Fix Kit <hello@seofixkit.com>",
    SEOFIXKIT_APP_ORIGIN: ORIGIN,
    WAITLIST_DB: db,
    EMAIL: {
      send: async (/** @type {any} */ message) => {
        if (left > 0) {
          left -= 1;
          throw Object.assign(new Error("temporary outage"), { code: "E_RATE_LIMIT_EXCEEDED" });
        }
        sent.push(message);
        return { messageId: `m${sent.length}` };
      }
    }
  };
  return { env, sent };
}

test("a receipt survives a brief provider failure and is sent exactly once", async () => {
  await fc.assert(
    fc.asyncProperty(fc.integer({ min: 0, max: 1 }), async (failures) => {
      const db = createTestD1();
      const { env, sent } = mailer(db, failures);
      const payment = { amount: 4900, currency: "USD", paymentId: "pay_1" };
      await notifyPaymentSucceeded(env, FIX_REQUEST, payment);
      assert.equal(sent.length, 1);
      await notifyPaymentSucceeded(env, FIX_REQUEST, payment);
      assert.equal(sent.length, 1);
    }),
    { numRuns: 2, examples: [[0], [1]] }
  );
});
