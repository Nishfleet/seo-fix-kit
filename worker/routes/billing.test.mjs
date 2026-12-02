import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import { attachLiveTables, createTestD1 } from "../../test/support/d1.mjs";
import {
  getBillingSummary,
  fixRequestNotificationRecipients,
  handleDodoWebhook,
  logOfferEntitlementEvent,
  processDodoPaymentWebhook,
  processDodoSubscriptionWebhook,
  requestFixPack,
  requestMonitoringCheckout,
  requestRepairSprintCheckout,
  seedRepairProposalsForFixRequest
} from "./billing.js";
import { getSavedReport, seedRepairProposalsForReport, updateRepairProposalApproval } from "./reports.js";
import fc from "fast-check";
import {
  DODO_SUBSCRIPTION_ACTIVE_EVENTS,
  DODO_SUBSCRIPTION_EVENTS,
  DODO_SUBSCRIPTION_GRACE_EVENTS,
  DODO_SUBSCRIPTION_INACTIVE_EVENTS,
  DODO_SUBSCRIPTION_NEUTRAL_EVENTS,
  dodoSubscriptionEventKind,
  extractDodoPayment,
  extractDodoSubscription,
  isDodoSubscriptionEvent
} from "../../shared/dodo.js";
import { sha256Hex } from "../lib/security.js";
import { betaRequest, jsonResponse, stubDodoCheckout } from "../../test/support/http.mjs";

test("Fix Pack checkout carries selected repair metadata to Dodo", async () => {
  const env = await fakeBillingEnv();
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/session-1",
    session_id: "dodo-session-1"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1",
        note: "Please repair this title first."
      }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "checkout");
    assert.equal(body.checkoutUrl, "https://checkout.example.com/session-1");
    assert.equal(body.selectedRepair.queueItemId, "queue-1");
    assert.equal(body.selectedRepair.issueId, "issue-1");
    assert.equal(body.selectedRepair.title, "Missing title");
    assert.equal(body.selectedRepair.status, "approved");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(dodoRequests[0].url, "https://test.dodopayments.com/checkouts");
  assert.equal(dodoRequests[0].body.metadata.fix_request_id, env.fixRequests[0].id);
  assert.equal(dodoRequests[0].body.metadata.report_id, env.reportId);
  assert.equal(dodoRequests[0].body.metadata.repair_issue_id, "issue-1");
  assert.equal(dodoRequests[0].body.metadata.repair_queue_item_id, "queue-1");
  assert.equal(dodoRequests[0].body.metadata.repair_title, "Missing title");
  assert.equal(dodoRequests[0].body.metadata.repair_status, "approved");

  assert.equal(env.events.length, 1);
  assert.equal(env.events[0].event, "created");
  const eventDetail = JSON.parse(env.events[0].detail_json);
  assert.equal(eventDetail.selectedRepair.queueItemId, "queue-1");
  assert.equal(eventDetail.selectedRepair.issueId, "issue-1");
});

test("Fix Pack checkout rejects requested closed repairs instead of silently switching targets", async () => {
  const env = await fakeBillingEnv();
  env.queueItems[0].status = "fixed";
  env.queueItems.push({
    ...env.queueItems[0],
    id: "queue-2",
    issue_id: "issue-2",
    title: "Missing meta description",
    status: "open"
  });
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/session-closed-request",
    session_id: "dodo-session-closed-request"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );

    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, "FIX_PACK_REPAIR_SELECTION_UNAVAILABLE");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.selectedRepair, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 0);
  assert.equal(env.events.length, 0);
});

test("Fix Pack checkout rejects mismatched explicit repair identifiers", async () => {
  const env = await fakeBillingEnv();
  env.queueItems.push({
    ...env.queueItems[0],
    id: "queue-2",
    issue_id: "issue-2",
    title: "Missing meta description",
    status: "open"
  });
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/session-mismatched-repair",
    session_id: "dodo-session-mismatched-repair"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        selectedRepair: {
          queueItemId: "queue-1",
          issueId: "issue-2"
        }
      }),
      env
    );

    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.code, "FIX_PACK_REPAIR_SELECTION_UNAVAILABLE");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.selectedRepair, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 0);
  assert.equal(env.events.length, 0);
});

test("Fix Pack checkout has no selected repair when every repair is closed", async () => {
  const env = await fakeBillingEnv();
  env.queueItems[0].status = "ignored";
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/session-no-active-repair",
    session_id: "dodo-session-no-active-repair"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );

    assert.equal(response.status, 409);
    const body = await response.json();
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.selectedRepair, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 0);
  assert.equal(env.events.length, 0);
});

test("Fix Pack checkout returns an existing paid request after its repair closes", async () => {
  const env = await fakeBillingEnv();
  env.queueItems[0].status = "fixed";
  env.repairTablesMissing = true;
  env.fixRequests.push({
    id: "fix-request-paid",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "paid",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-paid",
    checkout_url: "https://checkout.example.com/session-paid",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: "payment-paid",
    paid_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/unexpected",
    session_id: "dodo-session-unexpected"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "paid");
    assert.equal(body.request.status, "paid");
    assert.equal(body.request.id, "fix-request-paid");
    assert.equal(body.selectedRepair, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 1);
});

test("Fix Pack checkout blocks rebuy after refund or dispute statuses", async () => {
  for (const status of ["refunded", "refund_failed", "disputed"]) {
    const env = await fakeBillingEnv();
    env.fixRequests.push({
      id: `fix-request-${status}`,
      report_id: env.reportId,
      owner_email: "owner@example.com",
      target_url: "https://example.com/",
      target_host: "example.com",
      score: 81,
      issue_count: 1,
      status,
      note: "",
      is_test: 0,
      checkout_session_id: `dodo-session-${status}`,
      checkout_url: `https://checkout.example.com/session-${status}`,
      checkout_created_at: new Date().toISOString(),
      checkout_repair_json: JSON.stringify({
        queueItemId: "queue-1",
        issueId: "issue-1",
        status: "approved"
      }),
      product_id: "pdt_fix_pack",
      payment_id: `payment-${status}`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    });
    const { dodoRequests, originalFetch } = stubDodoCheckout({
      checkout_url: "https://checkout.example.com/unexpected-rebuy",
      session_id: "dodo-session-unexpected-rebuy"
    });

    try {
      const response = await requestFixPack(
        betaRequest("/api/beta/fix-request", env.sessionToken, {
          reportId: env.reportId,
          queueItemId: "queue-1"
        }),
        env
      );

      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.mode, status);
      assert.equal(body.checkoutAvailable, false);
      assert.equal(body.selectedRepair, null);
      assert.equal(body.request.status, status);
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(dodoRequests.length, 0);
    assert.equal(env.fixRequests.length, 1);
  }
});

test("Fix Pack checkout materializes repair queue before Dodo metadata", async () => {
  const env = await fakeBillingEnv();
  env.queueItems = [];
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/materialized-repair",
    session_id: "dodo-session-materialized-repair"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        issueId: "issue-1"
      }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.selectedRepair.issueId, "issue-1");
    assert.ok(body.selectedRepair.queueItemId);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(env.queueItems.length, 1);
  assert.equal(env.queueItems[0].issue_id, "issue-1");
  assert.ok(env.queueItems[0].id);
  assert.equal(dodoRequests.length, 1);
  assert.equal(dodoRequests[0].body.metadata.repair_issue_id, "issue-1");
  assert.equal(dodoRequests[0].body.metadata.repair_queue_item_id, env.queueItems[0].id);
  assert.equal(JSON.parse(env.fixRequests[0].checkout_repair_json).queueItemId, env.queueItems[0].id);
});

test("Fix Pack checkout returns migration error when repair queue tables are unavailable", async () => {
  const env = await fakeBillingEnv();
  env.repairTablesMissing = true;
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/unexpected-repair-table-skew",
    session_id: "dodo-session-unexpected-repair-table-skew"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        issueId: "issue-1"
      }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "REPAIR_QUEUE_MIGRATION_MISSING");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.selectedRepair, null);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 0);
  assert.equal(env.events.length, 0);
});

test("Fix Pack checkout preflights checkout repair metadata column before Dodo", async () => {
  const env = await fakeBillingEnv();
  env.missingCheckoutRepairColumn = true;
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/unexpected-checkout-schema-skew",
    session_id: "dodo-session-unexpected-checkout-schema-skew"
  });

  try {
    const response = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "FIX_PACK_CHECKOUT_SCHEMA_MISSING");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.selectedRepair.queueItemId, "queue-1");
    assert.equal(body.request.status, "new");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.fixRequests.length, 1);
  assert.equal(env.events.length, 1);
});

test("Fix Pack checkout refreshes cached checkout when selected repair closes", async () => {
  const env = await fakeBillingEnv();
  const dodoRequests = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/checkouts/preview")) return new Response("{}", { status: 404 });
    const session = `dodo-session-refresh-${dodoRequests.length + 1}`;
    dodoRequests.push({ url: String(url), body: JSON.parse(options.body || "{}"), session });
    return jsonResponse({
      checkout_url: `https://checkout.example.com/${session}`,
      session_id: session
    });
  };

  try {
    const first = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(firstBody.checkoutUrl, "https://checkout.example.com/dodo-session-refresh-1");
    assert.equal(firstBody.selectedRepair.queueItemId, "queue-1");
    assert.equal(env.fixRequests[0].checkout_session_id, "dodo-session-refresh-1");
    assert.deepEqual(JSON.parse(env.fixRequests[0].checkout_repair_json), {
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    });

    env.queueItems[0].status = "fixed";
    env.queueItems.push({
      ...env.queueItems[0],
      id: "queue-2",
      issue_id: "issue-2",
      title: "Missing meta description",
      status: "open"
    });

    const second = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId
      }),
      env
    );
    assert.equal(second.status, 200);
    const secondBody = await second.json();
    assert.equal(secondBody.checkoutUrl, "https://checkout.example.com/dodo-session-refresh-2");
    assert.equal(secondBody.selectedRepair.queueItemId, "queue-2");
    assert.equal(env.fixRequests[0].checkout_session_id, "dodo-session-refresh-2");
    assert.deepEqual(JSON.parse(env.fixRequests[0].checkout_repair_json), {
      queueItemId: "queue-2",
      issueId: "issue-2",
      status: "open"
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 2);
  assert.equal(dodoRequests[0].body.metadata.repair_queue_item_id, "queue-1");
  assert.equal(dodoRequests[1].body.metadata.repair_queue_item_id, "queue-2");

  const stalePayment = extractDodoPayment({
    id: "payment-stale",
    checkout_session_id: "dodo-session-refresh-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: env.fixRequests[0].id,
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });
  const staleResult = await processDodoPaymentWebhook(env, "payment.succeeded", stalePayment, "wh_stale_checkout");
  assert.equal(staleResult.ok, false);
  assert.equal(staleResult.reason, "repair_target_mismatch");
});

test("Fix Pack checkout reuses cached checkout when selected repair is unchanged", async () => {
  const env = await fakeBillingEnv();
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/cached-repair-target",
    session_id: "dodo-session-cached-repair-target"
  });

  try {
    const first = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );
    assert.equal(first.status, 200);

    const second = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );
    assert.equal(second.status, 200);
    const secondBody = await second.json();
    assert.equal(secondBody.checkoutUrl, "https://checkout.example.com/cached-repair-target");
    assert.equal(secondBody.selectedRepair.queueItemId, "queue-1");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(env.fixRequests[0].checkout_session_id, "dodo-session-cached-repair-target");
});

test("Dodo payment from an older matching checkout is recorded for follow-up", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-old",
    checkout_url: "https://checkout.example.com/session-old",
    checkout_created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
    updated_at: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    jsonResponse({
      checkout_url: "https://checkout.example.com/session-new",
      session_id: "dodo-session-new"
    });

  try {
    const refreshed = await requestFixPack(
      betaRequest("/api/beta/fix-request", env.sessionToken, {
        reportId: env.reportId,
        queueItemId: "queue-1"
      }),
      env
    );
    assert.equal(refreshed.status, 200);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(env.fixRequests[0].checkout_session_id, "dodo-session-new");

  const payment = extractDodoPayment({
    id: "payment-old-session",
    checkout_session_id: "dodo-session-old",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_old_checkout");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-old-session");
  assert.equal(env.fixRequests[0].status_reason, "checkout_session_superseded");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
  const detail = JSON.parse(paymentEvent.detail_json);
  assert.equal(detail.checkoutSessionId, "dodo-session-old");
  assert.equal(detail.checkoutSessionState, "superseded");
});

test("Dodo payment with matching checkout session but wrong repair target is rejected", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-wrong-repair",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-2",
      repair_queue_item_id: "queue-2",
      repair_title: "Wrong repair"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_wrong_repair");

  assert.equal(result.ok, false);
  assert.equal(result.status, "ignored");
  assert.equal(result.reason, "repair_target_mismatch");
  assert.equal(env.fixRequests[0].status, "checkout_created");
  assert.equal(env.fixRequests[0].payment_id, null);
  const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
  assert.ok(rejectedEvent);
  assert.equal(rejectedEvent.reason, "repair_target_mismatch");
});

test("Dodo payment still validates customer email when checkout repair target matches", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-email-mismatch",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "other@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_email_mismatch");

  assert.equal(result.ok, false);
  assert.equal(result.status, "error");
  assert.equal(result.alertReason, "customer_email_mismatch");
  assert.equal(result.adminAlert.reason, "customer_email_mismatch");
  assert.equal(result.reason, "customer_email_mismatch");
  assert.equal(env.fixRequests[0].status, "checkout_created");
  assert.equal(env.fixRequests[0].payment_id, null);
  const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
  assert.ok(rejectedEvent);
  assert.equal(rejectedEvent.reason, "customer_email_mismatch");
});

test("Dodo payment for a checkout target missing after checkout is recorded for follow-up", async () => {
  const env = await fakeBillingEnv();
  env.queueItems = [];
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-missing-repair",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_missing_repair");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-missing-repair");
  assert.equal(env.fixRequests[0].status_reason, "repair_target_missing");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
  const detail = JSON.parse(paymentEvent.detail_json);
  assert.equal(detail.repairTargetState, "missing");
});

test("Dodo payment is recorded when repair queue lookup is unavailable after checkout", async () => {
  const env = await fakeBillingEnv();
  env.repairTablesMissing = true;
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-unavailable-repair",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_unavailable_repair");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(result.paid, true);
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-unavailable-repair");
  assert.equal(env.fixRequests[0].status_reason, "repair_target_unavailable");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
  const detail = JSON.parse(paymentEvent.detail_json);
  assert.equal(detail.repairTargetState, "unavailable");
});

test("Dodo payment for a checkout target closed after checkout is recorded for follow-up", async () => {
  const env = await fakeBillingEnv();
  env.queueItems[0].status = "fixed";
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-closed-repair",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_closed_repair");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(result.paid, true);
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-closed-repair");
  assert.equal(env.fixRequests[0].status_reason, "repair_target_closed");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
  const detail = JSON.parse(paymentEvent.detail_json);
  assert.equal(detail.repairTargetState, "closed");
  assert.equal(detail.repairTargetStatus, "fixed");
});

test("Dodo payment success event preserves selected repair metadata", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push({
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    product_id: "pdt_fix_pack",
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  });

  const payment = extractDodoPayment({
    id: "payment-1",
    checkout_session_id: "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title"
    }
  });

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_1");

  assert.equal(result.ok, true);
  assert.equal(result.paid, true);
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-1");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
  const detail = JSON.parse(paymentEvent.detail_json);
  assert.equal(detail.repairIssueId, "issue-1");
  assert.equal(detail.repairQueueItemId, "queue-1");
  assert.equal(detail.repairTitle, "Missing title");
  assert.equal(detail.checkoutSessionId, "dodo-session-1");
});

test("Dodo webhook drill marker cannot pay a non-test Fix Pack request", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-real",
      is_test: 0
    })
  );

  const payment = extractDodoPayment(
    paymentEventData(env, {
      id: "payment-drill-real",
      metadata: {
        seofixkit_webhook_drill: "1"
      }
    })
  );

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_drill_real");

  assert.equal(result.ok, false);
  assert.equal(result.status, "ignored");
  assert.equal(result.reason, "webhook_drill_requires_test_request");
  assert.equal(env.fixRequests[0].status, "checkout_created");
  assert.equal(env.fixRequests[0].payment_id, null);
  const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
  assert.ok(rejectedEvent);
  assert.equal(rejectedEvent.reason, "webhook_drill_requires_test_request");
});

test("Dodo webhook drill marker can pay only a test Fix Pack request and seed proposals", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-test",
      is_test: 1
    })
  );

  const payment = extractDodoPayment(
    paymentEventData(env, {
      id: "payment-drill-test",
      metadata: {
        seofixkit_webhook_drill: "1"
      }
    })
  );

  const result = await processDodoPaymentWebhook(env, "payment.succeeded", payment, "wh_drill_test");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(result.paid, true);
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-drill-test");
  assert.equal(env.repairProposals.length, 1);
  assert.equal(env.repairProposals[0].fix_request_id, "fix-request-test");
  assert.equal(env.repairProposals[0].issue_id, "issue-1");
  const paymentEvent = env.events.find((event) => event.event === "payment_succeeded");
  assert.ok(paymentEvent);
});

test("billing summary exposes customer delivery readiness from repair proposal state", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-paid",
      status: "paid",
      payment_id: "payment-1",
      paid_at: "2026-06-20T00:00:00.000Z",
      customer_note: "",
      delivery_url: "",
      final_report_id: ""
    })
  );
  env.repairProposals.push({
    fix_request_id: "fix-request-paid",
    owner_email: "owner@example.com",
    approval_status: "pending",
    delivery_status: "draft",
    execution_mode: "generated_proposal"
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    jsonResponse({
      display_price: "$99.00",
      currency: "USD",
      total_amount: 9900
    });

  try {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests.length, 1);
    assert.equal(body.requests[0].repairProposalSummary, undefined);
    assert.equal(body.requests[0].deliveryReadiness.checks, undefined);
    assert.equal(body.requests[0].deliveryReadiness.readyForStart, true);
    assert.equal(body.requests[0].deliveryReadiness.readyForDelivery, false);
    assert.deepEqual(
      body.requests[0].deliveryReadiness.blockers.map((blocker) => blocker.id),
      ["approved_proposal_missing", "customer_note_missing", "delivery_link_missing", "final_rerun_missing"]
    );
    assert.deepEqual(
      body.requests[0].deliveryReadiness.blockers.map((blocker) => blocker.label),
      [undefined, undefined, undefined, undefined]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("billing summary marks delivery blocked when proposal state is unavailable", async () => {
  const env = await fakeBillingEnv();
  env.repairProposalsMissing = true;
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-paid",
      status: "paid",
      payment_id: "payment-1",
      paid_at: "2026-06-20T00:00:00.000Z",
      customer_note: "Ready for review",
      delivery_url: "https://seofixkit.com/beta/reports/final",
      final_report_id: "final"
    })
  );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    jsonResponse({
      display_price: "$99.00",
      currency: "USD",
      total_amount: 9900
    });

  try {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests[0].repairProposalSummary, undefined);
    assert.equal(body.requests[0].deliveryReadiness.checks, undefined);
    assert.deepEqual(
      body.requests[0].deliveryReadiness.blockers.map((blocker) => blocker.id),
      ["proposal_state_unavailable"]
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("billing summary keeps empty Fix Pack state unchanged", async () => {
  const env = await fakeBillingEnv();

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.deepEqual(body.requests, []);
    assert.deepEqual(body.payments, []);
  });
});

test("Pro checkout creates Dodo subscription checkout for verified owner", async () => {
  const env = await fakeBillingEnv();
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/monitoring-1",
    session_id: "dodo-monitoring-session-1"
  });

  try {
    const response = await requestMonitoringCheckout(
      betaRequest("/api/beta/monitoring-checkout", env.sessionToken, { targetHost: "example.com" }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "checkout");
    assert.equal(body.checkoutUrl, "https://checkout.example.com/monitoring-1");
    assert.equal(body.target.targetHost, "example.com");
    assert.equal(body.monitoring.status, "beta_allowance");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(dodoRequests[0].url, "https://test.dodopayments.com/checkouts");
  assert.deepEqual(dodoRequests[0].body.product_cart, [{ product_id: "pdt_monitoring", quantity: 1 }]);
  assert.equal(dodoRequests[0].body.metadata.product_key, "seofixkit_proof_monitoring");
  assert.equal(dodoRequests[0].body.metadata.offer_key, "proof_monitoring");
  assert.equal(dodoRequests[0].body.metadata.owner_email, "owner@example.com");
  assert.equal(dodoRequests[0].body.metadata.target_host, "example.com");
  assert.equal(dodoRequests[0].body.metadata.site_claim_id, "site-claim-1");
  assert.equal(dodoRequests[0].body.metadata.audit_schedule_id, "schedule-1");
});

test("Pro checkout fails closed when subscription product is not configured", async () => {
  const env = await fakeBillingEnv();
  delete env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID;
  const { dodoRequests, originalFetch } = stubDodoCheckout({ checkout_url: "https://checkout.example.com/unexpected" });

  try {
    const response = await requestMonitoringCheckout(
      betaRequest("/api/beta/monitoring-checkout", env.sessionToken, { targetHost: "example.com" }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "MONITORING_CHECKOUT_NOT_CONFIGURED");
    assert.equal(body.checkoutAvailable, false);
    assert.deepEqual(body.missing, ["productId"]);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
});

test("Pro checkout fails closed without an eligible verified site or monitor", async () => {
  for (const setup of [
    {
      label: "no eligible sites",
      prepare(env) {
        env.siteClaims = [];
        env.auditSchedules = [];
      },
      body: {}
    },
    {
      label: "requested host not owned",
      prepare() {},
      body: { targetHost: "other.com" }
    }
  ]) {
    const env = await fakeBillingEnv();
    setup.prepare(env);
    const { dodoRequests, originalFetch } = stubDodoCheckout({
      checkout_url: "https://checkout.example.com/unexpected"
    });

    try {
      const response = await requestMonitoringCheckout(
        betaRequest("/api/beta/monitoring-checkout", env.sessionToken, setup.body),
        env
      );

      assert.equal(response.status, 409, setup.label);
      const body = await response.json();
      assert.equal(body.ok, false, setup.label);
      assert.equal(body.code, "MONITORING_SITE_REQUIRED", setup.label);
      assert.equal(body.checkoutAvailable, false, setup.label);
      assert.ok(Array.isArray(body.eligibleSites), setup.label);
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(dodoRequests.length, 0, setup.label);
  }
});

test("Pro checkout fails closed when entitlement schema is unavailable", async () => {
  const env = await fakeBillingEnv();
  env.missingEntitlementSchema = true;
  const { dodoRequests, originalFetch } = stubDodoCheckout({ checkout_url: "https://checkout.example.com/unexpected" });

  try {
    const response = await requestMonitoringCheckout(
      betaRequest("/api/beta/monitoring-checkout", env.sessionToken, { targetHost: "example.com" }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, "MONITORING_ENTITLEMENT_SCHEMA_MISSING");
    assert.equal(body.checkoutAvailable, false);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
});

test("Pro checkout rejects unsafe provider checkout URLs", async () => {
  const env = await fakeBillingEnv();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    jsonResponse({
      checkout_url: "javascript:alert(1)",
      session_id: "unsafe-session"
    });

  try {
    const response = await requestMonitoringCheckout(
      betaRequest("/api/beta/monitoring-checkout", env.sessionToken, { targetHost: "example.com" }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, "DODO_CHECKOUT_URL_INVALID");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.checkoutUrl, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Repair Sprint checkout creates Dodo checkout for approved proposal queue", async () => {
  const env = await fakeBillingEnv();
  env.repairProposals.push(approvedRepairProposal(env));
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/repair-sprint-1",
    session_id: "dodo-repair-sprint-session-1"
  });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "checkout");
    assert.equal(body.checkoutUrl, "https://checkout.example.com/repair-sprint-1");
    assert.equal(body.offer.offerKey, "repair_sprint");
    assert.equal(body.proposalSummary.approvedExecutable, 1);
    assert.equal(body.repairSprint.checkoutLive, true);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(dodoRequests[0].url, "https://test.dodopayments.com/checkouts");
  assert.deepEqual(dodoRequests[0].body.product_cart, [{ product_id: "pdt_repair_sprint", quantity: 1 }]);
  assert.equal(dodoRequests[0].body.metadata.product_key, "seofixkit_repair_sprint");
  assert.equal(dodoRequests[0].body.metadata.offer_key, "repair_sprint");
  assert.equal(dodoRequests[0].body.metadata.fix_request_id, env.fixRequests[0].id);
  assert.equal(dodoRequests[0].body.metadata.report_id, env.reportId);
  assert.equal(dodoRequests[0].body.metadata.approved_proposal_count, "1");
  assert.equal(env.fixRequests[0].product_id, "pdt_repair_sprint");
  assert.equal(env.repairProposals[0].fix_request_id, env.fixRequests[0].id);
  assert.equal(JSON.parse(env.fixRequests[0].checkout_repair_json).offerKey, "repair_sprint");
});

test("Repair Sprint checkout can use a report-level owner-approved proposal", async () => {
  const env = await fakeBillingEnv();
  const proposalId = "00000000-0000-4000-8000-000000000001";
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: proposalId,
      approval_status: "pending",
      fix_request_id: ""
    })
  );
  const approvalResponse = await updateRepairProposalApproval(
    betaRequest(
      `/api/reports/${env.reportId}/repair-proposals/${proposalId}`,
      env.sessionToken,
      { action: "approve" },
      "PATCH"
    ),
    env
  );
  assert.equal(approvalResponse.status, 200);
  const approvalBody = await approvalResponse.json();
  assert.equal(approvalBody.proposal.approvalStatus, "approved");

  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/repair-sprint-approved",
    session_id: "dodo-repair-sprint-approved"
  });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "checkout");
    assert.equal(body.proposalSummary.approvedExecutable, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(env.repairProposals[0].fix_request_id, env.fixRequests[0].id);
});

test("Repair Sprint checkout fails closed when product is not configured", async () => {
  const env = await fakeBillingEnv();
  delete env.DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID;
  env.repairProposals.push(approvedRepairProposal(env));
  const { dodoRequests, originalFetch } = stubDodoCheckout({ checkout_url: "https://checkout.example.com/unexpected" });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "REPAIR_SPRINT_CHECKOUT_NOT_CONFIGURED");
    assert.equal(body.checkoutAvailable, false);
    assert.deepEqual(body.missing, ["productId"]);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
});

test("Repair Sprint checkout blocks refunded and disputed prior requests", async () => {
  for (const status of ["refunded", "refund_failed", "disputed"]) {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: `fix-request-${status}`,
        status,
        payment_id: `payment-${status}`,
        product_id: "pdt_repair_sprint",
        checkout_repair_json: JSON.stringify({
          offerKey: "repair_sprint",
          proposalIds: ["proposal-1"],
          issueIds: ["issue-1"],
          approved: 1,
          executable: 1
        })
      })
    );
    env.repairProposals.push(
      approvedRepairProposal(env, {
        id: "proposal-1",
        fix_request_id: `fix-request-${status}`
      })
    );
    const { dodoRequests, originalFetch } = stubDodoCheckout({
      checkout_url: "https://checkout.example.com/unexpected-sprint-rebuy",
      session_id: "unexpected-sprint-rebuy"
    });

    try {
      const response = await requestRepairSprintCheckout(
        betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
        env
      );

      assert.equal(response.status, 409);
      const body = await response.json();
      assert.equal(body.code, "REPAIR_SPRINT_REBUY_BLOCKED");
      assert.equal(body.checkoutAvailable, false);
      assert.equal(env.fixRequests[0].status, status);
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(dodoRequests.length, 0);
  }
});

test("Repair Sprint checkout lets a declined customer retry self-serve", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-payment-failed",
      status: "payment_failed",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-payment-failed"
    })
  );
  const { dodoRequests, originalFetch } = stubDodoCheckout({
    checkout_url: "https://checkout.example.com/repair-sprint-retry",
    session_id: "dodo-repair-sprint-retry"
  });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.mode, "checkout");
    assert.equal(body.checkoutUrl, "https://checkout.example.com/repair-sprint-retry");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 1);
  assert.equal(env.fixRequests[0].status, "checkout_created");
});

test("Repair Sprint checkout leaves proposals approvable when Dodo checkout fails", async () => {
  const env = await fakeBillingEnv();
  const proposalId = "00000000-0000-4000-8000-000000000002";
  env.repairProposals.push(approvedRepairProposal(env, { id: proposalId }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => jsonResponse({ message: "Dodo is down." }, 503);

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.checkoutAvailable, false);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(env.repairProposals[0].fix_request_id, "");
  assert.equal(env.proposalAttachWrites || 0, 0);

  const dismissResponse = await updateRepairProposalApproval(
    betaRequest(
      `/api/reports/${env.reportId}/repair-proposals/${proposalId}`,
      env.sessionToken,
      { action: "dismiss" },
      "PATCH"
    ),
    env
  );
  assert.equal(dismissResponse.status, 200);
});

test("Repair Sprint checkout fails closed when proposal storage is unavailable", async () => {
  const env = await fakeBillingEnv();
  env.repairProposalsMissing = true;
  const { dodoRequests, originalFetch } = stubDodoCheckout({ checkout_url: "https://checkout.example.com/unexpected" });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.code, "REPAIR_SPRINT_PROPOSAL_STORAGE_UNAVAILABLE");
    assert.equal(body.checkoutAvailable, false);
    assert.equal(body.proposalSummary.status, "unavailable");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
});

test("Repair Sprint checkout reuses cached matching checkout without relinking proposals", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint-cache",
      checkout_session_id: "dodo-repair-sprint-cache",
      checkout_url: "https://checkout.example.com/repair-sprint-cache",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint-cache"
    })
  );
  const { dodoRequests, originalFetch } = stubDodoCheckout({ checkout_url: "https://checkout.example.com/unexpected" });

  try {
    const response = await requestRepairSprintCheckout(
      betaRequest("/api/beta/repair-sprint-checkout", env.sessionToken, { reportId: env.reportId }),
      env
    );

    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.checkoutUrl, "https://checkout.example.com/repair-sprint-cache");
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(dodoRequests.length, 0);
  assert.equal(env.proposalAttachWrites || 0, 0);
});

test("Dodo payment webhook accepts Repair Sprint product when approved proposals match", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint"
    })
  );
  const paymentData = paymentEventData(env, {
    id: "payment-repair-sprint",
    checkout_session_id: "dodo-repair-sprint-session-1",
    fixRequestId: "fix-request-sprint",
    metadata: {
      product_key: "seofixkit_repair_sprint",
      offer_key: "repair_sprint",
      repair_issue_id: "",
      repair_queue_item_id: "",
      repair_title: ""
    }
  });
  paymentData.product_cart = [{ product_id: "pdt_repair_sprint", quantity: 1 }];
  const result = await processDodoPaymentWebhook(
    env,
    "payment.succeeded",
    extractDodoPayment(paymentData),
    "wh_repair_sprint"
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-repair-sprint");
});

test("Dodo payment webhook rejects stale Fix Pack payment after Repair Sprint checkout", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint"
    })
  );
  const staleFixPackPayment = extractDodoPayment(
    paymentEventData(env, {
      id: "payment-stale-fix-pack",
      checkout_session_id: "dodo-old-fix-pack-session",
      fixRequestId: "fix-request-sprint"
    })
  );

  const result = await processDodoPaymentWebhook(
    env,
    "payment.succeeded",
    staleFixPackPayment,
    "wh_stale_fix_pack_sprint"
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "checkout_product_mismatch");
  assert.equal(env.fixRequests[0].payment_id, null);
  const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
  assert.equal(rejectedEvent.reason, "checkout_product_mismatch");
});

test("signed payment webhook records an unattributable product mismatch as a webhook error", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint"
    })
  );
  const data = paymentEventData(env, {
    id: "payment-stale-fix-pack",
    checkout_session_id: "dodo-old-fix-pack-session",
    fixRequestId: "fix-request-sprint"
  });

  const response = await handleDodoWebhook(
    signedDodoWebhookRequest({ type: "payment.succeeded", data }, "wh_signed_product_mismatch", env),
    env,
    null
  );

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.received, true);
  assert.equal(body.ignored, true);
  assert.equal(body.reason, "checkout_product_mismatch");
  assert.equal(env.fixRequests[0].payment_id, null);
  assert.equal(env.dodoWebhookEvents.at(-1).status, "error");
  assert.match(env.dodoWebhookEvents.at(-1).error, /checkout_product_mismatch/);
});

test("Dodo payment webhook rejects a Repair Sprint payment with no stored checkout target", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: ""
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint",
      approval_status: "pending"
    })
  );
  const paymentData = paymentEventData(env, {
    id: "payment-repair-sprint-no-target",
    checkout_session_id: "dodo-repair-sprint-session-1",
    fixRequestId: "fix-request-sprint",
    metadata: {
      product_key: "seofixkit_repair_sprint",
      offer_key: "repair_sprint",
      repair_issue_id: "",
      repair_queue_item_id: "",
      repair_title: ""
    }
  });
  paymentData.product_cart = [{ product_id: "pdt_repair_sprint", quantity: 1 }];

  const result = await processDodoPaymentWebhook(
    env,
    "payment.succeeded",
    extractDodoPayment(paymentData),
    "wh_repair_sprint_no_target"
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "repair_sprint_checkout_target_missing");
  assert.equal(result.status, "error");
  assert.equal(env.fixRequests[0].payment_id, null);
  assert.equal(env.fixRequests[0].status, "checkout_created");
});

test("Dodo Repair Sprint payment still records when repair proposal storage is missing", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposalsMissing = true;
  const paymentData = paymentEventData(env, {
    id: "payment-repair-sprint-no-table",
    checkout_session_id: "dodo-repair-sprint-session-1",
    fixRequestId: "fix-request-sprint",
    metadata: {
      product_key: "seofixkit_repair_sprint",
      offer_key: "repair_sprint",
      repair_issue_id: "",
      repair_queue_item_id: "",
      repair_title: ""
    }
  });
  paymentData.product_cart = [{ product_id: "pdt_repair_sprint", quantity: 1 }];

  const result = await processDodoPaymentWebhook(
    env,
    "payment.succeeded",
    extractDodoPayment(paymentData),
    "wh_repair_sprint_no_table"
  );

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(env.fixRequests[0].status, "paid");
  assert.equal(env.fixRequests[0].payment_id, "payment-repair-sprint-no-table");
});

test("repair proposals seed once per report and get adopted by a fix request", async () => {
  const env = await fakeBillingEnv();
  const reportRow = env.reports[0];
  const report = JSON.parse(reportRow.report_json);

  await seedRepairProposalsForReport(env, report, reportRow, "owner@example.com");
  await seedRepairProposalsForReport(env, report, reportRow, "owner@example.com");

  assert.equal(env.repairProposals.length, 1);
  assert.equal(env.repairProposals[0].fix_request_id, "");
  const seededProposalId = env.repairProposals[0].id;
  env.repairProposals[0].approval_status = "approved";

  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-adopt",
      status: "paid",
      payment_id: "payment-adopt",
      paid_at: new Date().toISOString()
    })
  );
  const seed = await seedRepairProposalsForFixRequest(
    env,
    report,
    env.fixRequests[0],
    reportRow,
    { ownerEmail: "owner@example.com" },
    new Date().toISOString()
  );

  assert.equal(seed.status, "ready");
  assert.equal(seed.created, 0);
  assert.equal(seed.adopted, 1);
  assert.equal(env.repairProposals.length, 1);
  assert.equal(env.repairProposals[0].id, seededProposalId);
  assert.equal(env.repairProposals[0].fix_request_id, "fix-request-adopt");
  assert.equal(env.repairProposals[0].approval_status, "approved");

  const reseed = await seedRepairProposalsForFixRequest(
    env,
    report,
    env.fixRequests[0],
    reportRow,
    { ownerEmail: "owner@example.com" },
    new Date().toISOString()
  );
  assert.equal(reseed.created, 0);
  assert.equal(reseed.adopted, 0);
  assert.equal(env.repairProposals.length, 1);
});

test("repair proposal seeding fails loudly when the proposals table is unavailable", async () => {
  const env = await fakeBillingEnv();
  const reportRow = env.reports[0];
  const report = JSON.parse(reportRow.report_json);
  env.WAITLIST_DB = {
    prepare: () => ({
      bind: () => ({
        all: async () => ({ results: [] }),
        run: async () => {
          throw new Error("D1_ERROR: no such table: repair_proposals");
        }
      })
    })
  };

  await assert.rejects(
    () => seedRepairProposalsForReport(env, report, reportRow, "owner@example.com"),
    /no such table: repair_proposals/
  );
});

test("a saved report still loads when repair proposal seeding fails", async () => {
  const env = await fakeBillingEnv();
  env.repairProposalsMissing = true;
  const response = await getSavedReport(betaRequest(`/api/reports/${env.reportId}`, env.sessionToken), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, env.reportId);
  assert.deepEqual(body.repairProposals, []);
});

test("offer entitlement event logging fails loudly when the event table is unavailable", async () => {
  const env = { WAITLIST_DB: unavailableTable("offer_entitlement_events") };

  await assert.rejects(
    () =>
      logOfferEntitlementEvent(env, {
        ownerEmail: "owner@example.com",
        entitlementId: "entitlement-1",
        event: "subscription_active",
        fromStatus: "",
        toStatus: "active"
      }),
    /no such table: offer_entitlement_events/
  );
});

function unavailableTable(table) {
  return {
    prepare: () => ({
      bind: () => ({
        run: async () => {
          throw new Error(`D1_ERROR: no such table: ${table}`);
        }
      })
    })
  };
}

test("Dodo payment webhook rejects Repair Sprint when approved proposals no longer match", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-sprint",
      checkout_session_id: "dodo-repair-sprint-session-1",
      product_id: "pdt_repair_sprint",
      checkout_repair_json: JSON.stringify({
        offerKey: "repair_sprint",
        proposalIds: ["proposal-1"],
        issueIds: ["issue-1"],
        approved: 1,
        executable: 1
      })
    })
  );
  env.repairProposals.push(
    approvedRepairProposal(env, {
      id: "proposal-1",
      fix_request_id: "fix-request-sprint",
      approval_status: "pending"
    })
  );
  const paymentData = paymentEventData(env, {
    id: "payment-repair-sprint-missing-approval",
    checkout_session_id: "dodo-repair-sprint-session-1",
    fixRequestId: "fix-request-sprint",
    metadata: {
      product_key: "seofixkit_repair_sprint",
      offer_key: "repair_sprint",
      repair_issue_id: "",
      repair_queue_item_id: "",
      repair_title: ""
    }
  });
  paymentData.product_cart = [{ product_id: "pdt_repair_sprint", quantity: 1 }];

  const result = await processDodoPaymentWebhook(
    env,
    "payment.succeeded",
    extractDodoPayment(paymentData),
    "wh_repair_sprint_missing_approval"
  );

  assert.equal(result.ok, false);
  assert.equal(result.reason, "repair_sprint_approval_missing");
  assert.equal(env.fixRequests[0].payment_id, null);
  const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
  assert.equal(rejectedEvent.reason, "repair_sprint_approval_missing");
});

test("Dodo subscription webhook activates Pro entitlement", async () => {
  const env = await fakeBillingEnv();
  const subscription = extractDodoSubscription(
    subscriptionEventData({
      id: "sub-active-1",
      status: "active"
    })
  );

  const result = await processDodoSubscriptionWebhook(env, "subscription.active", subscription, "wh_sub_active");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(result.offerKey, "proof_monitoring");
  assert.equal(result.entitlementStatus, "active");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].owner_email, "owner@example.com");
  assert.equal(env.entitlements[0].offer_key, "proof_monitoring");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].provider, "dodo");
  assert.equal(env.entitlements[0].product_id, "pdt_monitoring");
  assert.equal(env.entitlements[0].subscription_id, "sub-active-1");
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_active");
});

test("signed Dodo subscription webhook activates once and dedupes replay", async () => {
  const env = await fakeBillingEnv();
  const payload = {
    type: "subscription.active",
    data: subscriptionEventData({
      id: "sub-signed-1",
      status: "active"
    })
  };

  const first = await handleDodoWebhook(signedDodoWebhookRequest(payload, "wh_signed_sub_1", env), env, null);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.received, true);
  assert.equal(firstBody.status, "processed");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.dodoWebhookEvents[0].status, "processed");
  assert.equal(env.dodoWebhookEvents[0].payment_id, "sub-signed-1");

  const second = await handleDodoWebhook(signedDodoWebhookRequest(payload, "wh_signed_sub_1", env), env, null);
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.duplicate, true);
  assert.equal(env.entitlements.length, 1);
});

test("Dodo subscription webhook revokes Pro entitlement on cancellation", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-cancel-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_sub_cancel_active");
  const cancelled = extractDodoSubscription(subscriptionEventData({ id: "sub-cancel-1", status: "cancelled" }));

  const result = await processDodoSubscriptionWebhook(env, "subscription.cancelled", cancelled, "wh_sub_cancelled");

  assert.equal(result.ok, true);
  assert.equal(result.entitlementStatus, "cancelled");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].status, "cancelled");
  assert.ok(env.entitlements[0].revoked_at);
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_inactive");
});

test("signed Dodo subscription.paused webhook revokes Pro entitlement", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-paused-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_paused_active");
  const payload = {
    type: "subscription.paused",
    data: subscriptionEventData({
      id: "sub-paused-1",
      status: "paused"
    })
  };

  const response = await handleDodoWebhook(signedDodoWebhookRequest(payload, "wh_paused_1", env), env, null);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.received, true);
  assert.equal(body.status, "processed");
  assert.equal(body.entitlementStatus, "paused");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].status, "paused");
  assert.ok(env.entitlements[0].revoked_at);
  assert.equal(env.dodoWebhookEvents.at(-1).status, "processed");
  assert.equal(env.dodoWebhookEvents.at(-1).payment_id, "sub-paused-1");
});

test("Dodo webhook signature gate rejects missing, wrong-secret, and stale requests with zero mutations", async () => {
  const payload = {
    type: "subscription.active",
    data: subscriptionEventData({
      id: "sub-unsigned-1",
      status: "active"
    })
  };
  const scenarios = [
    {
      label: "missing signature",
      buildRequest(env) {
        return signedDodoWebhookRequest(payload, "wh_missing_signature", env, { includeSignature: false });
      }
    },
    {
      label: "wrong secret",
      buildRequest(env) {
        return signedDodoWebhookRequest(payload, "wh_wrong_secret", env, { secret: "whsec_wrong" });
      }
    },
    {
      label: "stale timestamp",
      buildRequest(env) {
        return signedDodoWebhookRequest(payload, "wh_stale_timestamp", env, {
          timestamp: Math.floor(Date.now() / 1000) - 60 * 60
        });
      }
    }
  ];

  for (const scenario of scenarios) {
    const env = await fakeBillingEnv();
    const response = await handleDodoWebhook(scenario.buildRequest(env), env, null);

    assert.equal(response.status, 400, scenario.label);
    const body = await response.json();
    assert.equal(body.error, "Invalid signature.", scenario.label);

    assert.equal(env.dodoWebhookEvents.length, 0, `${scenario.label}: webhook ledger mutated`);
    assert.equal(env.entitlements.length, 0, `${scenario.label}: entitlement mutated`);
    assert.equal(env.entitlementEvents.length, 0, `${scenario.label}: entitlement event mutated`);
    assert.equal(env.fixRequests.length, 0, `${scenario.label}: fix request mutated`);
    assert.equal(env.events.length, 0, `${scenario.label}: fix request event mutated`);
    assert.equal(env.repairProposals.length, 0, `${scenario.label}: repair proposal mutated`);
  }
});

test("Dodo subscription webhook reactivates recoverable on-hold monitoring", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-on-hold-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_on_hold_active");
  const onHold = extractDodoSubscription(subscriptionEventData({ id: "sub-on-hold-1", status: "on_hold" }));
  await processDodoSubscriptionWebhook(env, "subscription.on_hold", onHold, "wh_on_hold");

  const recovered = extractDodoSubscription(subscriptionEventData({ id: "sub-on-hold-1", status: "active" }));
  const result = await processDodoSubscriptionWebhook(env, "subscription.active", recovered, "wh_on_hold_recovered");

  assert.equal(result.ok, true);
  assert.equal(result.ignored, false);
  assert.equal(result.entitlementStatus, "active");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_active");
});

test("Dodo subscription webhook reactivates failed monitoring after provider recovery", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-failed-recovered-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_failed_recovered_active");
  const failed = extractDodoSubscription(subscriptionEventData({ id: "sub-failed-recovered-1", status: "failed" }));
  await processDodoSubscriptionWebhook(env, "subscription.failed", failed, "wh_failed_recovered_failed");

  const recovered = extractDodoSubscription(subscriptionEventData({ id: "sub-failed-recovered-1", status: "active" }));
  const result = await processDodoSubscriptionWebhook(
    env,
    "subscription.renewed",
    recovered,
    "wh_failed_recovered_renewed"
  );

  assert.equal(result.ok, true);
  assert.equal(result.ignored, false);
  assert.equal(result.entitlementStatus, "active");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);
});

test("Dodo subscription webhook does not reactivate a cancelled subscription from stale active events", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-stale-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_stale_active_initial");
  const cancelled = extractDodoSubscription(subscriptionEventData({ id: "sub-stale-1", status: "cancelled" }));
  await processDodoSubscriptionWebhook(env, "subscription.cancelled", cancelled, "wh_stale_cancelled");

  const staleActive = extractDodoSubscription(subscriptionEventData({ id: "sub-stale-1", status: "active" }));
  const result = await processDodoSubscriptionWebhook(
    env,
    "subscription.updated",
    staleActive,
    "wh_stale_active_retry"
  );

  assert.equal(result.ok, true);
  assert.equal(result.ignored, true);
  assert.equal(result.reason, "subscription_previously_revoked");
  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].status, "cancelled");
  assert.ok(env.entitlements[0].revoked_at);
});

test("Dodo subscription.updated with pending or missing status does not activate monitoring", async () => {
  for (const status of ["pending", "missing"]) {
    const env = await fakeBillingEnv();
    const data = subscriptionEventData({
      id: `sub-updated-${status || "missing"}`,
      status
    });
    if (status === "missing") delete data.status;
    const subscription = extractDodoSubscription(data);

    const result = await processDodoSubscriptionWebhook(
      env,
      "subscription.updated",
      subscription,
      `wh_updated_${status || "missing"}`
    );

    assert.equal(result.ok, true, status);
    assert.equal(result.ignored, true, status);
    assert.equal(env.entitlements.length, 0, status);
  }
});

test("Dodo subscription webhook rejects wrong monitoring product", async () => {
  const env = await fakeBillingEnv();
  const subscription = extractDodoSubscription(
    subscriptionEventData({
      id: "sub-wrong-product",
      product_id: "pdt_other"
    })
  );

  const result = await processDodoSubscriptionWebhook(env, "subscription.active", subscription, "wh_sub_wrong_product");

  assert.equal(result.ok, true);
  assert.equal(result.status, "processed");
  assert.equal(result.ignored, true);
  assert.equal(result.reason, "product_mismatch");
  assert.equal(env.entitlements.length, 0);
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_product_identity_rejected");
});

test("Dodo subscription plan_changed revokes monitoring when product changes away", async () => {
  const env = await fakeBillingEnv();
  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-plan-change-1", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_plan_change_active");
  const changed = extractDodoSubscription(
    subscriptionEventData({
      id: "sub-plan-change-1",
      status: "active",
      product_id: "pdt_other"
    })
  );

  const result = await processDodoSubscriptionWebhook(env, "subscription.plan_changed", changed, "wh_plan_changed");

  assert.equal(result.ok, true);
  assert.equal(result.ignored, true);
  assert.equal(result.reason, "product_mismatch");
  assert.equal(env.entitlements[0].status, "product_mismatch");
  assert.ok(env.entitlements[0].revoked_at);
});

test("Dodo subscription webhook rejects missing product cart and quantity mismatch", async () => {
  for (const scenario of [
    {
      label: "missing product",
      data: subscriptionEventData({ id: "sub-missing-product", product_cart: [] }),
      reason: "missing_product_cart"
    },
    {
      label: "top-level quantity mismatch",
      data: subscriptionEventData({
        id: "sub-quantity-mismatch",
        product_id: "pdt_monitoring",
        quantity: 2,
        useTopLevelProduct: true
      }),
      reason: "product_quantity_mismatch"
    }
  ]) {
    const env = await fakeBillingEnv();
    const subscription = extractDodoSubscription(scenario.data);

    const result = await processDodoSubscriptionWebhook(
      env,
      "subscription.active",
      subscription,
      `wh_${scenario.label.replaceAll(" ", "_")}`
    );

    assert.equal(result.ok, true, scenario.label);
    assert.equal(result.ignored, true, scenario.label);
    assert.equal(result.reason, scenario.reason, scenario.label);
    assert.equal(env.entitlements.length, 0, scenario.label);
  }
});

test("Dodo subscription parser does not double-count matching top-level product id", async () => {
  const env = await fakeBillingEnv();
  const data = subscriptionEventData({ id: "sub-duplicate-product" });
  data.product_id = "pdt_monitoring";
  data.quantity = 1;
  const subscription = extractDodoSubscription(data);

  assert.deepEqual(subscription.productIds, ["pdt_monitoring"]);
  assert.equal(subscription.productQuantity, 1);
  const result = await processDodoSubscriptionWebhook(env, "subscription.active", subscription, "wh_duplicate_product");

  assert.equal(result.ok, true);
  assert.equal(result.entitlementStatus, "active");
  assert.equal(env.entitlements.length, 1);
});

test("Dodo subscription webhook refuses activation without monitoring product config", async () => {
  const env = await fakeBillingEnv();
  delete env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID;
  const subscription = extractDodoSubscription(
    subscriptionEventData({
      id: "sub-missing-config"
    })
  );

  const result = await processDodoSubscriptionWebhook(
    env,
    "subscription.active",
    subscription,
    "wh_sub_missing_config"
  );

  assert.equal(result.ok, false);
  assert.equal(result.status, "ignored");
  assert.equal(result.reason, "monitoring_product_not_configured");
  assert.equal(env.entitlements.length, 0);
});

test("Dodo subscription webhook refuses entitlement mutation without a subscription id", async () => {
  const env = await fakeBillingEnv();
  const data = subscriptionEventData({ id: "", subscription_id: "" });
  delete data.id;
  delete data.subscription_id;
  const subscription = extractDodoSubscription(data);

  const result = await processDodoSubscriptionWebhook(env, "subscription.active", subscription, "wh_sub_missing_id");

  assert.equal(result.ok, false);
  assert.equal(result.status, "ignored");
  assert.equal(result.reason, "missing_subscription_id");
  assert.equal(env.entitlements.length, 0);
});

test("billing summary exposes Pro checkout and entitlement state", async () => {
  const env = await fakeBillingEnv();

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.provider.monitoringCheckoutReady, true);
    assert.equal(body.provider.monitoringEntitlementSchemaReady, true);
    assert.deepEqual(body.provider.monitoringMissing, []);
    assert.equal(body.monitoring.status, "beta_allowance");
    assert.equal(body.monitoring.checkoutReady, true);
    assert.equal(body.monitoring.hasEligibleSite, true);
    assert.equal(body.subscriptionState.status, "available");
    assert.deepEqual(body.subscriptions, []);
    const monitoringOffer = body.offers.find((offer) => offer.key === "proof_monitoring");
    assert.equal(monitoringOffer.checkoutLive, true);
    assert.equal(monitoringOffer.statusLabel, "Checkout live");
  });

  const active = extractDodoSubscription(subscriptionEventData({ id: "sub-summary-active", status: "active" }));
  await processDodoSubscriptionWebhook(env, "subscription.active", active, "wh_summary_active");

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    const body = await response.json();

    assert.equal(body.monitoring.status, "active");
    assert.equal(body.subscriptionState.status, "active");
    assert.equal(body.subscriptions.length, 1);
    assert.equal(body.subscriptions[0].offerKey, "proof_monitoring");
  });
});

test("billing summary gates monitoring checkout when entitlement event schema is missing", async () => {
  const env = await fakeBillingEnv();
  env.missingEntitlementEventsSchema = true;

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.provider.monitoringCheckoutReady, false);
    assert.equal(body.provider.monitoringEntitlementSchemaReady, false);
    assert.deepEqual(body.provider.monitoringMissing, []);
    assert.equal(body.monitoring.checkoutReady, false);
    assert.deepEqual(body.monitoring.checkoutMissing, ["entitlementSchema"]);
    assert.equal(body.subscriptionState.status, "not_live");
    const monitoringOffer = body.offers.find((offer) => offer.key === "proof_monitoring");
    assert.equal(monitoringOffer.checkoutLive, false);
  });
});

test("billing summary keeps monitoring checkout gated when product config is missing", async () => {
  const env = await fakeBillingEnv();
  delete env.DODO_SEOFIXKIT_PRODUCT_MONITORING_ID;

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.provider.monitoringCheckoutReady, false);
    assert.deepEqual(body.provider.monitoringMissing, ["productId"]);
    assert.equal(body.monitoring.checkoutReady, false);
    assert.equal(body.subscriptionState.status, "not_live");
    const monitoringOffer = body.offers.find((offer) => offer.key === "proof_monitoring");
    assert.equal(monitoringOffer.checkoutLive, false);
  });
});

test("billing summary marks delivery ready when approved proposal and proof are attached", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-ready",
      status: "in_progress",
      payment_id: "payment-ready",
      paid_at: "2026-06-20T00:00:00.000Z",
      customer_note: "We repaired the title and queued the rerun proof.",
      delivery_url: "https://seofixkit.com/beta/reports/final",
      final_report_id: "final"
    })
  );
  env.repairProposals.push({
    fix_request_id: "fix-request-ready",
    owner_email: "someone-else@example.com",
    approval_status: "approved",
    delivery_status: "draft",
    execution_mode: "generated_proposal"
  });
  env.repairProposals.push({
    fix_request_id: "fix-request-ready",
    owner_email: "owner@example.com",
    approval_status: "approved",
    delivery_status: "draft",
    execution_mode: "generated_proposal"
  });

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests[0].deliveryReadiness.status, "ready");
    assert.equal(body.requests[0].deliveryReadiness.readyForDelivery, true);
    assert.deepEqual(body.requests[0].deliveryReadiness.blockers, []);
    assert.equal(body.requests[0].repairProposalSummary, undefined);
    assert.equal(body.requests[0].checkoutSessionId, undefined);
  });
});

test("billing summary ignores proposal rows from another owner", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-owner-guard",
      status: "paid",
      payment_id: "payment-owner-guard",
      paid_at: "2026-06-20T00:00:00.000Z",
      customer_note: "Ready for proof",
      delivery_url: "https://seofixkit.com/beta/reports/final",
      final_report_id: "final"
    })
  );
  env.repairProposals.push({
    fix_request_id: "fix-request-owner-guard",
    owner_email: "someone-else@example.com",
    approval_status: "pending",
    delivery_status: "draft",
    execution_mode: "generated_proposal"
  });

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests[0].deliveryReadiness.status, "ready");
    assert.equal(body.requests[0].deliveryReadiness.readyForDelivery, true);
    assert.deepEqual(body.requests[0].deliveryReadiness.blockers, []);
  });
});

test("billing summary marks delivered requests delivered without blockers", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-delivered",
      status: "delivered",
      payment_id: "payment-delivered",
      paid_at: "2026-06-20T00:00:00.000Z",
      delivered_at: "2026-06-21T00:00:00.000Z"
    })
  );

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests[0].deliveryReadiness.status, "delivered");
    assert.equal(body.requests[0].deliveryReadiness.readyForStart, true);
    assert.equal(body.requests[0].deliveryReadiness.readyForDelivery, true);
    assert.deepEqual(body.requests[0].deliveryReadiness.blockers, []);
  });
});

test("billing summary hides customer-sensitive billing identifiers", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-paid",
      status: "paid",
      payment_id: "payment-secret",
      checkout_session_id: "checkout-secret",
      paid_at: "2026-06-20T00:00:00.000Z"
    })
  );

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.requests[0].checkoutSessionId, undefined);
    assert.equal(body.requests[0].repairProposalSummary, undefined);
    assert.equal(body.requests[0].deliveryReadiness.checks, undefined);
    assert.equal(body.payments[0].paymentId, undefined);
    assert.equal(body.payments[0].checkoutSessionId, undefined);
    assert.equal(body.payments[0].refundId, undefined);
    assert.equal(body.payments[0].disputeEvent, undefined);
    assert.equal(body.payments[0].displayReference, "Dodo payment record");
  });
});

test("billing summary uses customer-safe payment history references", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-payment",
      report_id: "report-payment",
      status: "paid",
      payment_id: "payment-secret",
      paid_at: "2026-06-20T00:00:00.000Z"
    })
  );
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-refund",
      report_id: "report-refund",
      status: "refunded",
      payment_id: "payment-refund-secret",
      refund_id: "refund-secret",
      paid_at: "2026-06-20T00:00:00.000Z",
      refunded_at: "2026-06-21T00:00:00.000Z"
    })
  );
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-dispute",
      report_id: "report-dispute",
      status: "disputed",
      payment_id: "payment-dispute-secret",
      dispute_event: "chargeback",
      paid_at: "2026-06-20T00:00:00.000Z",
      disputed_at: "2026-06-21T00:00:00.000Z"
    })
  );
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-failed",
      report_id: "report-failed",
      status: "payment_failed",
      checkout_session_id: "checkout-failed-secret"
    })
  );

  await withDodoPricing(async () => {
    const response = await getBillingSummary(betaRequest("/api/billing/summary", env.sessionToken), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    const references = new Set(body.payments.map((payment) => payment.displayReference));
    assert.deepEqual(
      references,
      new Set(["Dodo payment record", "Dodo refund record", "Dodo dispute record", "Dodo payment attempt"])
    );
    for (const payment of body.payments) {
      assert.equal(payment.paymentId, undefined);
      assert.equal(payment.checkoutSessionId, undefined);
      assert.equal(payment.refundId, undefined);
      assert.equal(payment.disputeEvent, undefined);
    }
  });
});

test("signed payment.failed marks an unpaid Fix Pack payment_failed and grants nothing", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(checkoutFixRequest(env, { id: "fix-request-1" }));
  const payload = {
    type: "payment.failed",
    data: paymentEventData(env, { id: "payment-failed-1", status: "failed" })
  };

  const response = await handleDodoWebhook(signedDodoWebhookRequest(payload, "wh_failed_1", env), env, null);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.received, true);
  assert.equal(body.ok, true);
  assert.equal(body.status, "processed");
  assert.equal(body.paid, false);
  assert.equal(body.fixRequestId, "fix-request-1");

  const fixRequest = env.fixRequests[0];
  assert.equal(fixRequest.status, "payment_failed");
  assert.equal(fixRequest.payment_id, "payment-failed-1");
  assert.equal(fixRequest.checkout_session_id, "dodo-session-1");
  assert.equal(fixRequest.paid_at, null);

  const failureEvent = env.events.find((event) => event.event === "payment_failed");
  assert.ok(failureEvent);
  assert.equal(failureEvent.from_status, "checkout_created");
  assert.equal(failureEvent.to_status, "payment_failed");
  assert.equal(failureEvent.reason, "payment.failed");
  assert.equal(env.events.filter((event) => event.event === "payment_succeeded").length, 0);
  assert.equal(env.entitlements.length, 0);
  assert.equal(env.repairProposals.length, 0);
  assert.equal(env.dodoWebhookEvents.at(-1).status, "processed");
  assert.equal(env.dodoWebhookEvents.at(-1).payment_id, "payment-failed-1");
});

test("signed payment failure never regresses already-paid Fix Packs and keeps payment identity", async () => {
  for (const status of ["paid", "in_progress"]) {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: `fix-request-${status}`,
        status,
        payment_id: "payment-paid",
        paid_at: "2026-06-20T00:00:00.000Z"
      })
    );
    const payload = {
      type: "payment.failed",
      data: paymentEventData(env, {
        id: "payment-late",
        status: "failed",
        fixRequestId: `fix-request-${status}`
      })
    };

    const response = await handleDodoWebhook(signedDodoWebhookRequest(payload, `wh_late_${status}`, env), env, null);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true, status);
    assert.equal(body.paid, false, status);

    const fixRequest = env.fixRequests[0];
    assert.equal(fixRequest.status, status, status);
    assert.equal(fixRequest.payment_id, "payment-paid", status);
    assert.equal(fixRequest.paid_at, "2026-06-20T00:00:00.000Z", status);

    const failureEvent = env.events.find((event) => event.event === "payment_failed");
    assert.ok(failureEvent, status);
    assert.equal(failureEvent.from_status, status, status);
    assert.equal(failureEvent.to_status, status, status);
    assert.equal(env.events.filter((event) => event.event === "payment_succeeded").length, 0, status);
    assert.equal(env.entitlements.length, 0, status);
    assert.equal(env.repairProposals.length, 0, status);
  }
});

test("signed refund.succeeded closes a paid Fix Pack to refunded exactly once", async () => {
  const env = await fakeBillingEnv();
  env.fixRequests.push(
    checkoutFixRequest(env, {
      id: "fix-request-1",
      status: "paid",
      payment_id: "payment-paid",
      paid_at: "2026-06-20T00:00:00.000Z"
    })
  );
  const refundData = {
    id: "refund-1",
    payment_id: "payment-paid",
    refund_id: "refund-1",
    total_amount: 9900,
    currency: "USD",
    status: "succeeded",
    metadata: { fix_request_id: "fix-request-1" }
  };

  const first = await handleDodoWebhook(
    signedDodoWebhookRequest({ type: "refund.succeeded", data: refundData }, "wh_refund_1", env),
    env,
    null
  );
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  assert.equal(firstBody.received, true);
  assert.equal(firstBody.ok, true);
  assert.equal(firstBody.status, "processed");
  assert.equal(firstBody.refunded, true);

  const fixRequest = env.fixRequests[0];
  assert.equal(fixRequest.status, "refunded");
  assert.equal(fixRequest.refund_id, "refund-1");
  assert.equal(fixRequest.refund_amount, 9900);
  assert.equal(fixRequest.refund_currency, "USD");
  assert.ok(fixRequest.refunded_at);
  const refundedAt = fixRequest.refunded_at;

  const refundEvent = env.events.find((event) => event.event === "refund_succeeded");
  assert.ok(refundEvent);
  assert.equal(refundEvent.from_status, "paid");
  assert.equal(refundEvent.to_status, "refunded");
  assert.equal(refundEvent.reason, "refund-1");

  const second = await handleDodoWebhook(
    signedDodoWebhookRequest({ type: "refund.succeeded", data: refundData }, "wh_refund_2", env),
    env,
    null
  );
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.refunded, true);
  assert.equal(env.fixRequests[0].status, "refunded");
  assert.equal(env.fixRequests[0].refund_id, "refund-1");
  assert.equal(env.fixRequests[0].refunded_at, refundedAt);
});

test("signed refund.failed marks refund_failed but keeps an already-refunded Fix Pack refunded", async () => {
  {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: "fix-request-1",
        status: "paid",
        payment_id: "payment-paid",
        paid_at: "2026-06-20T00:00:00.000Z"
      })
    );
    const data = {
      id: "payment-paid",
      payment_id: "payment-paid",
      refund_id: "refund-fail-1",
      total_amount: 9900,
      currency: "USD",
      status: "failed",
      metadata: { fix_request_id: "fix-request-1" }
    };
    const response = await handleDodoWebhook(
      signedDodoWebhookRequest({ type: "refund.failed", data }, "wh_refund_fail_1", env),
      env,
      null
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.refundFailed, true);
    assert.equal(env.fixRequests[0].status, "refund_failed");
    assert.equal(env.fixRequests[0].refund_id, "refund-fail-1");
    const failureEvent = env.events.find((event) => event.event === "refund_failed");
    assert.equal(failureEvent.from_status, "paid");
    assert.equal(failureEvent.to_status, "refund_failed");
  }
  {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: "fix-request-1",
        status: "refunded",
        payment_id: "payment-paid",
        refund_id: "refund-keep",
        refunded_at: "2026-06-21T00:00:00.000Z",
        paid_at: "2026-06-20T00:00:00.000Z"
      })
    );
    const data = {
      id: "payment-paid",
      payment_id: "payment-paid",
      refund_id: "refund-new",
      total_amount: 9900,
      currency: "USD",
      status: "failed",
      metadata: { fix_request_id: "fix-request-1" }
    };
    const response = await handleDodoWebhook(
      signedDodoWebhookRequest({ type: "refund.failed", data }, "wh_refund_fail_2", env),
      env,
      null
    );
    assert.equal(response.status, 200);
    const fixRequest = env.fixRequests[0];
    assert.equal(fixRequest.status, "refunded");
    assert.equal(fixRequest.refund_id, "refund-keep");
    assert.equal(fixRequest.refunded_at, "2026-06-21T00:00:00.000Z");
    const failureEvent = env.events.find((event) => event.event === "refund_failed");
    assert.equal(failureEvent.from_status, "refunded");
    assert.equal(failureEvent.to_status, "refunded");
  }
});

test("signed dispute webhooks dispute paid Fix Packs but preserve delivered ones", async () => {
  for (const eventType of ["dispute.opened", "dispute.lost"]) {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: "fix-request-1",
        status: "paid",
        payment_id: "payment-paid",
        paid_at: "2026-06-20T00:00:00.000Z"
      })
    );
    const data = {
      id: "payment-paid",
      payment_id: "payment-paid",
      status: "disputed",
      metadata: { fix_request_id: "fix-request-1" }
    };
    const response = await handleDodoWebhook(
      signedDodoWebhookRequest({ type: eventType, data }, `wh_dispute_${eventType.replace(".", "_")}`, env),
      env,
      null
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.disputed, true, eventType);
    const fixRequest = env.fixRequests[0];
    assert.equal(fixRequest.status, "disputed", eventType);
    assert.equal(fixRequest.dispute_event, eventType, eventType);
    assert.ok(fixRequest.disputed_at, eventType);
    const disputeEvent = env.events.find((event) => event.event === "dispute_event");
    assert.equal(disputeEvent.from_status, "paid", eventType);
    assert.equal(disputeEvent.to_status, "disputed", eventType);
  }
  {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: "fix-request-delivered",
        status: "delivered",
        payment_id: "payment-paid",
        paid_at: "2026-06-20T00:00:00.000Z",
        delivered_at: "2026-06-21T00:00:00.000Z"
      })
    );
    const data = {
      id: "payment-paid",
      payment_id: "payment-paid",
      status: "disputed",
      metadata: { fix_request_id: "fix-request-delivered" }
    };
    const response = await handleDodoWebhook(
      signedDodoWebhookRequest({ type: "dispute.opened", data }, "wh_dispute_delivered", env),
      env,
      null
    );
    assert.equal(response.status, 200);
    const fixRequest = env.fixRequests[0];
    assert.equal(fixRequest.status, "delivered");
    assert.equal(fixRequest.dispute_event, "dispute.opened");
    assert.ok(fixRequest.disputed_at);
    const disputeEvent = env.events.find((event) => event.event === "dispute_event");
    assert.equal(disputeEvent.from_status, "delivered");
    assert.equal(disputeEvent.to_status, "delivered");
  }
});

test("signed refund and dispute webhooks with mismatched payment identity mutate nothing", async () => {
  for (const eventType of ["refund.succeeded", "dispute.opened"]) {
    const env = await fakeBillingEnv();
    env.fixRequests.push(
      checkoutFixRequest(env, {
        id: "fix-request-1",
        status: "paid",
        payment_id: "payment-paid",
        paid_at: "2026-06-20T00:00:00.000Z"
      })
    );
    const data = {
      id: "payment-other",
      payment_id: "payment-other",
      refund_id: "refund-other",
      total_amount: 9900,
      currency: "USD",
      status: "succeeded",
      metadata: { fix_request_id: "fix-request-1" }
    };
    const response = await handleDodoWebhook(
      signedDodoWebhookRequest({ type: eventType, data }, `wh_mismatch_${eventType.replace(".", "_")}`, env),
      env,
      null
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.received, true, eventType);
    assert.equal(body.ignored, true, eventType);
    assert.equal(body.reason, "payment_id_mismatch", eventType);

    const fixRequest = env.fixRequests[0];
    assert.equal(fixRequest.status, "paid", eventType);
    assert.equal(fixRequest.payment_id, "payment-paid", eventType);
    assert.equal(fixRequest.refund_id, null, eventType);
    assert.equal(fixRequest.dispute_event, null, eventType);
    const rejectedEvent = env.events.find((event) => event.event === "payment_identity_rejected");
    assert.equal(rejectedEvent.reason, "payment_id_mismatch", eventType);
    assert.equal(env.dodoWebhookEvents.at(-1).status, "error", eventType);
    assert.match(env.dodoWebhookEvents.at(-1).error, /payment_id_mismatch/, eventType);
  }
});

test("signed second subscription active while the first entitlement is active grants zero duplicate entitlements", async () => {
  const env = await fakeBillingEnv();
  const first = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-1", status: "active" })
      },
      "wh_second_sub_1",
      env
    ),
    env,
    null
  );
  assert.equal(first.status, 200);
  assert.equal(env.entitlements.length, 1);
  const firstEntitlementId = env.entitlements[0].id;

  const second = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-2", status: "active" })
      },
      "wh_second_sub_2",
      env
    ),
    env,
    null
  );
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.received, true);
  assert.equal(body.ok, false);
  assert.equal(body.status, "error");
  assert.equal(body.ignored, true);
  assert.equal(body.reason, "duplicate_subscription_needs_cancel");
  assert.equal(body.entitlementStatus, "active");
  assert.equal(body.entitlementId, firstEntitlementId);

  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].id, firstEntitlementId);
  assert.equal(env.entitlements[0].subscription_id, "sub-1");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);
  const ignoredEvent = env.entitlementEvents.at(-1);
  assert.equal(ignoredEvent.event, "subscription_ignored");
  assert.equal(ignoredEvent.from_status, "active");
  assert.equal(ignoredEvent.to_status, "active");
  assert.equal(env.dodoWebhookEvents.length, 2);
  assert.equal(env.dodoWebhookEvents[0].status, "processed");
  assert.equal(env.dodoWebhookEvents[1].status, "error");
  assert.match(env.dodoWebhookEvents[1].error, /^duplicate_subscription_needs_cancel: sub-2 \(active sub-1\)/);
});

test("signed second subscription active after the first is cancelled grants exactly one fresh entitlement", async () => {
  const env = await fakeBillingEnv();
  await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-1", status: "active" })
      },
      "wh_cancel_flow_1",
      env
    ),
    env,
    null
  );
  const cancelled = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.cancelled",
        data: subscriptionEventData({ id: "sub-1", status: "cancelled" })
      },
      "wh_cancel_flow_2",
      env
    ),
    env,
    null
  );
  assert.equal(cancelled.status, 200);

  const second = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-2", status: "active" })
      },
      "wh_cancel_flow_3",
      env
    ),
    env,
    null
  );
  assert.equal(second.status, 200);
  const body = await second.json();
  assert.equal(body.ok, true);
  assert.equal(body.ignored, false);
  assert.equal(body.entitlementStatus, "active");

  assert.equal(env.entitlements.length, 2);
  const firstEntitlement = env.entitlements.find((row) => row.subscription_id === "sub-1");
  const secondEntitlement = env.entitlements.find((row) => row.subscription_id === "sub-2");
  assert.ok(firstEntitlement);
  assert.ok(secondEntitlement);
  assert.equal(firstEntitlement.status, "cancelled");
  assert.ok(firstEntitlement.revoked_at);
  assert.equal(secondEntitlement.status, "active");
  assert.equal(secondEntitlement.revoked_at, null);
  assert.equal(env.entitlements.filter((row) => row.status === "active").length, 1);
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_active");
  assert.equal(env.dodoWebhookEvents.length, 3);
  assert.ok(env.dodoWebhookEvents.every((row) => row.status === "processed"));
});

test("signed second subscription adopts an unattached active entitlement instead of double-granting", async () => {
  const env = await fakeBillingEnv();
  const now = new Date().toISOString();
  env.entitlements.push({
    id: "ent-unattached",
    owner_email: "owner@example.com",
    offer_key: "proof_monitoring",
    status: "active",
    source: "beta",
    provider: "dodo",
    product_id: "pdt_monitoring",
    subscription_id: "",
    limits_json: "{}",
    current_period_start: "",
    current_period_end: "",
    created_at: now,
    updated_at: now,
    revoked_at: null
  });

  const response = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-2", status: "active" })
      },
      "wh_adopt_sub_2",
      env
    ),
    env,
    null
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.ignored, false);
  assert.equal(body.entitlementStatus, "active");
  assert.equal(body.entitlementId, "ent-unattached");

  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].id, "ent-unattached");
  assert.equal(env.entitlements[0].subscription_id, "sub-2");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_active");
});

test("signed subscription.renewed reactivates the same entitlement row without a second grant", async () => {
  const env = await fakeBillingEnv();
  const first = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.active",
        data: subscriptionEventData({ id: "sub-renew-1", status: "active" })
      },
      "wh_renew_1",
      env
    ),
    env,
    null
  );
  assert.equal(first.status, 200);
  assert.equal(env.entitlements.length, 1);
  const entitlementId = env.entitlements[0].id;

  const renewed = await handleDodoWebhook(
    signedDodoWebhookRequest(
      {
        type: "subscription.renewed",
        data: subscriptionEventData({ id: "sub-renew-1", status: "active" })
      },
      "wh_renew_2",
      env
    ),
    env,
    null
  );
  assert.equal(renewed.status, 200);
  const body = await renewed.json();
  assert.equal(body.ok, true);
  assert.equal(body.ignored, false);
  assert.equal(body.entitlementStatus, "active");
  assert.equal(body.entitlementId, entitlementId);

  assert.equal(env.entitlements.length, 1);
  assert.equal(env.entitlements[0].id, entitlementId);
  assert.equal(env.entitlements[0].subscription_id, "sub-renew-1");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);
  assert.equal(env.entitlementEvents.at(-1).event, "subscription_active");
  assert.equal(env.entitlementEvents.at(-1).from_status, "active");
});

async function withDodoPricing(callback) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    jsonResponse({
      display_price: "$99.00",
      currency: "USD",
      total_amount: 9900
    });
  try {
    return await callback();
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function fakeBillingEnv() {
  const sessionToken = "test-session";
  const tokenHash = await sha256Hex(sessionToken);
  const reportId = "example-com-report-1";
  const now = new Date().toISOString();
  const report = {
    id: reportId,
    url: "https://example.com/",
    score: 81,
    summary: { totalFindings: 1 },
    findings: [
      {
        id: "issue-1",
        severity: "critical",
        title: "Missing title",
        pageUrl: "https://example.com/",
        evidence: "Rendered title is missing.",
        fix: "Add a descriptive title.",
        confidence: "verified",
        source: "rendered"
      }
    ],
    repairPlan: []
  };
  const db = createTestD1();
  const env = {
    WAITLIST_DB: db,
    sessionToken,
    reportId,
    DODO_SEOFIXKIT_API_KEY: "dodo-key",
    DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "pdt_fix_pack",
    DODO_SEOFIXKIT_PRODUCT_MONITORING_ID: "pdt_monitoring",
    DODO_SEOFIXKIT_PRODUCT_REPAIR_SPRINT_ID: "pdt_repair_sprint",
    DODO_SEOFIXKIT_CHECKOUT_HOST_ALLOWLIST: "checkout.example.com",
    DODO_SEOFIXKIT_BRAND_ID: "brand-1",
    DODO_SEOFIXKIT_ENVIRONMENT: "test",
    DODO_SEOFIXKIT_WEBHOOK_SECRET: "whsec_test"
  };
  attachLiveTables(env, db, {
    sessions: "beta_sessions",
    reports: "audit_reports",
    queueItems: "repair_queue_items",
    actions: "repair_agent_actions",
    siteClaims: "site_claims",
    auditSchedules: "audit_schedules",
    fixRequests: "fix_requests",
    repairProposals: "repair_proposals",
    proposalEvents: "repair_proposal_events",
    entitlements: "offer_entitlements",
    entitlementEvents: "offer_entitlement_events",
    dodoWebhookEvents: "dodo_webhook_events",
    payments: "fix_request_payments",
    monitoringCheckouts: "monitoring_checkout_sessions",
    events: "fix_request_events"
  });
  env.sessions = [
    {
      token_hash: tokenHash,
      owner_email: "owner@example.com",
      invite_id: null,
      access_mode: "founder-override",
      expires_at: new Date(Date.now() + 60_000).toISOString(),
      revoked_at: null
    }
  ];
  env.reports = [
    {
      id: reportId,
      url: "https://example.com/",
      target_host: "example.com",
      owner_email: "owner@example.com",
      owner_invite_id: null,
      score: 81,
      summary_json: JSON.stringify(report.summary),
      report_json: JSON.stringify(report),
      expires_at: new Date(Date.now() + 60_000).toISOString()
    }
  ];
  env.queueItems = [
    {
      id: "queue-1",
      report_id: reportId,
      owner_email: "owner@example.com",
      issue_id: "issue-1",
      title: "Missing title",
      severity: "critical",
      page_url: "https://example.com/",
      page_label: "home",
      proof: "Rendered title is missing.",
      fix: "Add a descriptive title.",
      snippet: "",
      acceptance: "Rendered title exists.",
      confidence: "verified",
      source: "rendered",
      source_kind: "finding",
      estimated_effort: "",
      work_type: "",
      action_mode: "cms_draft",
      status: "approved",
      rerun_status: "not_run",
      last_rerun_report_id: "",
      created_at: now,
      updated_at: now,
      updated_by_email: "owner@example.com"
    }
  ];
  env.actions = [
    {
      id: "action-1",
      report_id: reportId,
      owner_email: "owner@example.com",
      queue_item_id: "queue-1",
      issue_id: "issue-1",
      action_mode: "cms_draft",
      action_type: "metadata_copy",
      approval_state: "approved",
      execution_state: "not_started",
      rerun_state: "not_run",
      source_proof: "Rendered title is missing.",
      proposed_change: "Private draft title copy",
      acceptance: "Rendered title exists.",
      rerun_report_id: "",
      created_at: now,
      updated_at: now,
      approved_at: now,
      applied_at: "",
      updated_by_email: "owner@example.com"
    }
  ];
  env.siteClaims = [
    {
      id: "site-claim-1",
      owner_email: "owner@example.com",
      host: "example.com",
      status: "verified",
      revoked_at: null,
      updated_at: now
    }
  ];
  env.auditSchedules = [
    {
      id: "schedule-1",
      owner_email: "owner@example.com",
      target_url: "https://example.com/",
      target_host: "example.com",
      status: "active",
      interval_days: 7,
      max_pages: 10,
      updated_at: now
    }
  ];
  const dropOnSet = (flag, tables) =>
    Object.defineProperty(env, flag, {
      set: (missing) => {
        if (!missing) return;
        db.sqlite.exec("PRAGMA foreign_keys = OFF");
        for (const table of tables) db.sqlite.exec(`DROP TABLE IF EXISTS ${table}`);
      }
    });
  dropOnSet("repairTablesMissing", ["repair_agent_actions", "repair_queue_items"]);
  dropOnSet("repairProposalsMissing", ["repair_proposal_events", "repair_proposals"]);
  dropOnSet("missingEntitlementEventsSchema", ["offer_entitlement_events"]);
  dropOnSet("missingEntitlementSchema", ["offer_entitlement_events", "offer_entitlements"]);
  Object.defineProperty(env, "missingCheckoutRepairColumn", {
    set: () => {
      db.sqlite.exec("ALTER TABLE fix_requests DROP COLUMN checkout_repair_json");
    }
  });
  env.proposalAttachWrites = 0;
  db.beforeStatement = (sql) => {
    if (
      sql.includes("UPDATE repair_proposals") &&
      sql.includes("SET fix_request_id") &&
      !sql.includes("COALESCE(fix_request_id, '') = ''")
    )
      env.proposalAttachWrites += 1;
  };
  return env;
}

function checkoutFixRequest(env, overrides = {}) {
  return {
    id: "fix-request-1",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    target_url: "https://example.com/",
    target_host: "example.com",
    score: 81,
    issue_count: 1,
    status: "checkout_created",
    note: "",
    is_test: 0,
    checkout_session_id: "dodo-session-1",
    checkout_url: "https://checkout.example.com/session-1",
    checkout_created_at: new Date().toISOString(),
    checkout_repair_json: JSON.stringify({
      queueItemId: "queue-1",
      issueId: "issue-1",
      status: "approved"
    }),
    product_id: "pdt_fix_pack",
    payment_id: null,
    paid_at: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides
  };
}

function approvedRepairProposal(env, overrides = {}) {
  const now = new Date().toISOString();
  return {
    id: "proposal-1",
    fix_request_id: "",
    report_id: env.reportId,
    owner_email: "owner@example.com",
    issue_id: "issue-1",
    issue_title: "Missing title",
    target_url: "https://example.com/",
    target_host: "example.com",
    severity: "critical",
    source: "rendered",
    priority: 1,
    execution_mode: "generated_proposal",
    approval_status: "approved",
    delivery_status: "draft",
    generated_title: "Add a descriptive title",
    generated_summary: "The rendered page is missing a title.",
    proof_json: "{}",
    proposal_json: "{}",
    acceptance_json: "[]",
    created_at: now,
    updated_at: now,
    ...overrides
  };
}

function paymentEventData(env, overrides = {}) {
  return {
    id: overrides.id || "payment-1",
    checkout_session_id: overrides.checkout_session_id || "dodo-session-1",
    status: "succeeded",
    total_amount: 9900,
    currency: "USD",
    brand_id: "brand-1",
    customer: { email: "owner@example.com" },
    product_cart: [{ product_id: "pdt_fix_pack", quantity: 1 }],
    metadata: {
      product_key: "seofixkit_fix_pack",
      fix_request_id: overrides.fixRequestId || env.fixRequests[0]?.id || "fix-request-1",
      report_id: env.reportId,
      repair_issue_id: "issue-1",
      repair_queue_item_id: "queue-1",
      repair_title: "Missing title",
      ...(overrides.metadata || {})
    }
  };
}

function subscriptionEventData(overrides = {}) {
  const payload = {
    id: overrides.id || "sub-1",
    subscription_id: overrides.subscription_id || overrides.id || "sub-1",
    status: overrides.status || "active",
    brand_id: overrides.brand_id || "brand-1",
    customer: { email: overrides.customerEmail || "owner@example.com" },
    product_cart:
      overrides.product_cart === undefined
        ? [{ product_id: overrides.product_id || "pdt_monitoring", quantity: overrides.quantity || 1 }]
        : overrides.product_cart,
    current_period_start: "2026-06-20T00:00:00.000Z",
    current_period_end: "2026-07-20T00:00:00.000Z",
    metadata: {
      product_key: "seofixkit_proof_monitoring",
      offer_key: "proof_monitoring",
      owner_email: "owner@example.com",
      target_host: "example.com",
      site_claim_id: "site-claim-1",
      audit_schedule_id: "schedule-1",
      ...(overrides.metadata || {})
    }
  };
  if (overrides.useTopLevelProduct) {
    delete payload.product_cart;
    payload.product_id = overrides.product_id || "pdt_monitoring";
    payload.quantity = overrides.quantity || 1;
  }
  return payload;
}

function signedDodoWebhookRequest(payload, webhookId, env, options = {}) {
  const body = JSON.stringify(payload);
  const timestamp = String(options.timestamp ?? Math.floor(Date.now() / 1000));
  const headers = {
    "content-type": "application/json",
    "webhook-id": webhookId,
    "webhook-timestamp": timestamp
  };
  if (options.includeSignature !== false) {
    const secret = options.secret ?? env.DODO_SEOFIXKIT_WEBHOOK_SECRET;
    const signature = createHmac("sha256", dodoWebhookSecretBytes(secret))
      .update(`${webhookId}.${timestamp}.${body}`)
      .digest("base64");
    headers["webhook-signature"] = `v1,${signature}`;
  }
  return new Request("https://seofixkit.test/api/webhooks/dodo", {
    method: "POST",
    headers,
    body
  });
}

function dodoWebhookSecretBytes(secret) {
  const normalized = String(secret || "")
    .trim()
    .replace(/^whsec_/, "");
  try {
    return Buffer.from(atob(normalized), "binary");
  } catch {
    return Buffer.from(secret);
  }
}

test("a Fix Pack notification never goes to a deleted account's pseudonym", () => {
  const env = { SEOFIXKIT_ADMIN_EMAIL: "admin@example.com" };
  const pseudonym = "deleted-account:3f7c1b2e-4a5d-4e6f-8a9b-0c1d2e3f4a5b";

  assert.deepEqual(fixRequestNotificationRecipients(env, { owner_email: pseudonym }), [
    { type: "admin", email: "admin@example.com" }
  ]);
  assert.deepEqual(fixRequestNotificationRecipients(env, { owner_email: "Leaver@Example.com" }), [
    { type: "owner", email: "leaver@example.com" },
    { type: "admin", email: "admin@example.com" }
  ]);
});

test("property: dodoSubscriptionEventKind partitions every event type", () => {
  const known = [
    ...DODO_SUBSCRIPTION_ACTIVE_EVENTS,
    ...DODO_SUBSCRIPTION_INACTIVE_EVENTS,
    ...DODO_SUBSCRIPTION_GRACE_EVENTS,
    ...DODO_SUBSCRIPTION_NEUTRAL_EVENTS
  ];
  assert.equal(new Set(known).size, known.length, "no event type sits in two groups");
  assert.equal(DODO_SUBSCRIPTION_EVENTS.size, known.length);
  for (const type of [
    "subscription.active",
    "subscription.on_hold",
    "subscription.renewed",
    "subscription.paused",
    "subscription.plan_changed",
    "subscription.cancelled",
    "subscription.failed",
    "subscription.expired",
    "subscription.updated",
    "subscription.past_due",
    "subscription.unpaused",
    "subscription.update_payment_method",
    "subscription.canceled"
  ]) {
    assert.ok(DODO_SUBSCRIPTION_EVENTS.has(type), `${type} is handled by name`);
  }
  fc.assert(
    fc.property(fc.string(), (suffix) => {
      const type = `subscription.${suffix}`;
      const kind = dodoSubscriptionEventKind(type);
      assert.equal(isDodoSubscriptionEvent(type), true);
      assert.equal(kind, DODO_SUBSCRIPTION_EVENTS.has(type) ? kind : "unknown");
      assert.notEqual(kind, "");
    }),
    { numRuns: 500 }
  );
  fc.assert(
    fc.property(
      fc.string().filter((type) => !type.startsWith("subscription.")),
      (type) => {
        assert.equal(isDodoSubscriptionEvent(type), false);
        assert.equal(dodoSubscriptionEventKind(type), "");
      }
    ),
    { numRuns: 500 }
  );
  for (const notText of [undefined, null, 42, {}, ["subscription.active"]]) {
    assert.equal(dodoSubscriptionEventKind(notText), "");
  }
});

const subscriptionEventTypeArb = fc.oneof(
  fc.constantFrom(
    "subscription.past_due",
    "subscription.update_payment_method",
    "subscription.trial_ending",
    "subscription.scheduled_change"
  ),
  fc.string({ maxLength: 24 }).map((suffix) => `subscription.${suffix}`)
);
const subscriptionStatusArb = fc.constantFrom(
  "active",
  "past_due",
  "on_hold",
  "cancelled",
  "paused",
  "expired",
  "failed",
  "",
  "weird"
);

test("property: any signed subscription.* webhook is recorded as a subscription and never errors", async () => {
  let n = 0;
  await fc.assert(
    fc.asyncProperty(
      subscriptionEventTypeArb,
      subscriptionStatusArb,
      fc.boolean(),
      async (type, status, startActive) => {
        n += 1;
        const env = await fakeBillingEnv();
        const id = `sub-prop-${n}`;
        if (startActive) {
          const active = extractDodoSubscription(subscriptionEventData({ id, status: "active" }));
          await processDodoSubscriptionWebhook(env, "subscription.active", active, `wh_prop_active_${n}`);
        }
        const before = env.entitlements.map((row) => ({ status: row.status, revoked_at: row.revoked_at }));
        const response = await handleDodoWebhook(
          signedDodoWebhookRequest({ type, data: subscriptionEventData({ id, status }) }, `wh_prop_${n}`, env),
          env,
          null
        );
        assert.equal(response.status, 200, type);
        const row = env.dodoWebhookEvents.at(-1);
        assert.equal(row.event_type, type);
        assert.equal(row.payment_id, id, "keyed by the subscription id, not parsed as a payment");
        assert.notEqual(row.status, "error", `${type} landed as ${row.status}: ${row.error}`);
        const kind = dodoSubscriptionEventKind(type);
        if (kind !== "active" && kind !== "inactive") {
          assert.equal(row.status, kind === "unknown" ? "ignored" : "processed");
          assert.deepEqual(
            env.entitlements.map((r) => ({ status: r.status, revoked_at: r.revoked_at })),
            before,
            `${type} must not change access`
          );
        }
        assert.equal(env.fixRequests.length, 0);
      }
    ),
    { numRuns: 120 }
  );
});

test("past_due keeps Pro through Dodo's retries, unpaused gives it back after a pause", async () => {
  const env = await fakeBillingEnv();
  const sub = (status) => extractDodoSubscription(subscriptionEventData({ id: "sub-dunning-1", status }));
  await processDodoSubscriptionWebhook(env, "subscription.active", sub("active"), "wh_dun_1");

  const pastDue = await processDodoSubscriptionWebhook(env, "subscription.past_due", sub("past_due"), "wh_dun_2");
  assert.equal(pastDue.reason, "subscription_past_due_grace");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);

  await processDodoSubscriptionWebhook(env, "subscription.on_hold", sub("on_hold"), "wh_dun_3");
  assert.equal(env.entitlements[0].status, "on_hold", "the hold after failed retries still revokes");

  await processDodoSubscriptionWebhook(env, "subscription.paused", sub("paused"), "wh_dun_4");
  const unpaused = await processDodoSubscriptionWebhook(env, "subscription.unpaused", sub("active"), "wh_dun_5");
  assert.equal(unpaused.entitlementStatus, "active");
  assert.equal(env.entitlements[0].status, "active");
  assert.equal(env.entitlements[0].revoked_at, null);

  const card = await processDodoSubscriptionWebhook(
    env,
    "subscription.update_payment_method",
    sub("cancelled"),
    "wh_dun_6"
  );
  assert.equal(card.status, "processed");
  assert.equal(env.entitlements[0].status, "active", "a card update never revokes, whatever status it carries");
  assert.equal(env.entitlements.length, 1);
});
