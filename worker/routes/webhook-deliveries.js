import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { chatConnectedMessage, chatWebhookKind } from "../lib/slack.js";
import { isSafeUuid, parseJson } from "../lib/text.js";
import { retryPayloadBody, sendWebhookEventNow } from "../lib/webhooks.js";

export const WEBHOOK_TEST_EVENT = "webhook.test";
export const WEBHOOK_MANUAL_SENDS_PER_HOUR = 20;
const DELIVERY_PAGE_MAX = 100;
const DELIVERY_PAGE_DEFAULT = 25;

/** @param {Request} request @param {any} env @param {boolean} api */
async function ownerAccess(request, env, api) {
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  return access.ok ? { access } : { response: api ? apiAccessResponse(access) : betaAccessResponse(access) };
}

/** @param {any} env @param {string} id @param {string} ownerEmail */
const ownedWebhook = (env, id, ownerEmail) =>
  isSafeUuid(id)
    ? env.WAITLIST_DB.prepare(
        `SELECT * FROM api_webhooks WHERE id = ? AND owner_email = ? AND status = 'active' AND revoked_at IS NULL LIMIT 1`
      )
        .bind(id, ownerEmail)
        .first()
    : null;

const notFound = () => jsonNoStore({ error: "Webhook not found." }, 404);

/** @param {Record<string, any>} row */
function deliveryResponse(row) {
  const stored = parseJson(row.payload_json, {}) || {};
  return {
    id: row.id,
    event_id: stored.id || row.id,
    event: row.event_type,
    status: row.status,
    http_status: row.http_status ?? null,
    error: row.error || null,
    attempts: Number(row.attempts || 0),
    next_attempt_at: row.next_attempt_at || null,
    created_at: row.created_at,
    delivered_at: row.delivered_at || null
  };
}

/** @description Counts one manual send (a test or a redelivery) against the webhook's hourly allowance.
 * @param {any} env @param {string} webhookId
 * @returns {Promise<{ ok: true } | { ok: false, retryAfter: number }>}
 */
async function spendManualSend(env, webhookId) {
  const now = new Date();
  const bucket = `webhook-manual:${webhookId}:${now.toISOString().slice(0, 13)}`;
  const row = await env.WAITLIST_DB.prepare(
    `INSERT INTO audit_usage (bucket, count, window_start, updated_at) VALUES (?, 1, ?, ?)
      ON CONFLICT(bucket) DO UPDATE SET count = audit_usage.count + 1, updated_at = excluded.updated_at
      WHERE audit_usage.count < ? RETURNING count`
  )
    .bind(bucket, now.toISOString().slice(0, 13), now.toISOString(), WEBHOOK_MANUAL_SENDS_PER_HOUR)
    .first();
  if (row) return { ok: true };
  return { ok: false, retryAfter: 3600 - (now.getUTCMinutes() * 60 + now.getUTCSeconds()) };
}

/** @param {number} retryAfter */
function tooManySends(retryAfter) {
  const response = jsonNoStore(
    {
      error: `A webhook can get ${WEBHOOK_MANUAL_SENDS_PER_HOUR} test events and redeliveries an hour. Try again later.`,
      code: "WEBHOOK_MANUAL_SEND_LIMIT"
    },
    429
  );
  response.headers.set("retry-after", String(Math.max(retryAfter, 1)));
  return response;
}

/** @param {Awaited<ReturnType<typeof sendWebhookEventNow>>} sent @param {string} eventId */
const sentResponse = (sent, eventId) =>
  jsonNoStore({
    ok: sent.status === "delivered",
    delivery: {
      id: sent.id,
      event_id: eventId,
      status: sent.status,
      http_status: sent.httpStatus,
      error: sent.error
    }
  });

/** @description GET /v1/webhooks/:id/deliveries and /api/developer/webhooks/:id/deliveries: the newest deliveries first.
 * `limit` (1-100, default 25), `before` (a created_at from the last page) and `status` narrow the list.
 */
function listWebhookDeliveries({ api = false } = {}) {
  /** @param {Request} request @param {Env} env @param {{ id?: string, deliveryId?: string }} [params] */
  return async (request, env, params = {}) => {
    const owner = await ownerAccess(request, env, api);
    if (owner.response) return owner.response;
    const webhook = await ownedWebhook(env, String(params.id || ""), owner.access.ownerEmail);
    if (!webhook) return notFound();
    const url = new URL(request.url);
    const limit = Math.min(
      Math.max(Number(url.searchParams.get("limit")) || DELIVERY_PAGE_DEFAULT, 1),
      DELIVERY_PAGE_MAX
    );
    const before = url.searchParams.get("before") || "";
    if (before && Number.isNaN(Date.parse(before)))
      return jsonNoStore({ error: "before must be a created_at time from the list." }, 400);
    const status = url.searchParams.get("status") || "";
    if (status && !["pending", "retrying", "delivered", "failed"].includes(status))
      return jsonNoStore({ error: "status must be pending, retrying, delivered or failed." }, 400);
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT id, event_type, status, http_status, error, attempts, next_attempt_at, created_at, delivered_at,
        payload_json FROM api_webhook_events WHERE webhook_id = ? AND owner_email = ?
        AND (? = '' OR created_at < ?) AND (? = '' OR status = ?)
        ORDER BY created_at DESC, id DESC LIMIT ?`
    )
      .bind(webhook.id, owner.access.ownerEmail, before, before, status, status, limit + 1)
      .all();
    const page = (rows.results || []).slice(0, limit);
    return jsonNoStore({
      deliveries: page.map(deliveryResponse),
      has_more: (rows.results || []).length > limit,
      next_before: (rows.results || []).length > limit ? page[page.length - 1].created_at : null
    });
  };
}

/** @description POST /v1/webhooks/:id/deliveries/:deliveryId/redeliver: sends the same event body again, once, now. */
function redeliverWebhookEvent({ api = false } = {}) {
  /** @param {Request} request @param {Env} env @param {{ id?: string, deliveryId?: string }} [params] */
  return async (request, env, params = {}) => {
    const owner = await ownerAccess(request, env, api);
    if (owner.response) return owner.response;
    const webhook = await ownedWebhook(env, String(params.id || ""), owner.access.ownerEmail);
    if (!webhook) return notFound();
    const deliveryId = String(params.deliveryId || "");
    /** @type {{ id: string, event_type: string, payload_json: string | null, audit_job_id: string | null, report_id: string | null } | null} */
    const row = isSafeUuid(deliveryId)
      ? await env.WAITLIST_DB.prepare(
          `SELECT id, event_type, payload_json, audit_job_id, report_id FROM api_webhook_events WHERE id = ?
            AND webhook_id = ? AND owner_email = ? LIMIT 1`
        )
          .bind(deliveryId, webhook.id, owner.access.ownerEmail)
          .first()
      : null;
    if (!row) return jsonNoStore({ error: "Delivery not found." }, 404);
    const stored = await retryPayloadBody(env, row).catch(() => null);
    if (!stored)
      return jsonNoStore(
        { error: "This event was too large to keep, so it can't be sent again.", code: "WEBHOOK_EVENT_NOT_KEPT" },
        409
      );
    const allowed = await spendManualSend(env, webhook.id);
    if (!allowed.ok) return tooManySends(allowed.retryAfter);
    const sent = await sendWebhookEventNow(env, webhook, stored.payload, {
      body: stored.body,
      auditJobId: row.audit_job_id,
      reportId: row.report_id
    });
    return sentResponse(sent, stored.payload.id);
  };
}

/** @description POST /v1/webhooks/:id/test: sends a signed webhook.test event (or a connected message to a chat webhook). */
function sendWebhookTestEvent({ api = false } = {}) {
  /** @param {Request} request @param {Env} env @param {{ id?: string, deliveryId?: string }} [params] */
  return async (request, env, params = {}) => {
    const owner = await ownerAccess(request, env, api);
    if (owner.response) return owner.response;
    const webhook = await ownedWebhook(env, String(params.id || ""), owner.access.ownerEmail);
    if (!webhook) return notFound();
    const allowed = await spendManualSend(env, webhook.id);
    if (!allowed.ok) return tooManySends(allowed.retryAfter);
    const payload = {
      id: crypto.randomUUID(),
      event: WEBHOOK_TEST_EVENT,
      created_at: new Date().toISOString(),
      data: { webhook_id: webhook.id, message: "This is a test event from SEO Fix Kit." }
    };
    const chat = chatWebhookKind(webhook.url);
    const sent = await sendWebhookEventNow(
      env,
      webhook,
      payload,
      {},
      chat
        ? {
            chatBody: JSON.stringify(chatConnectedMessage(chat, env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"))
          }
        : {}
    );
    return sentResponse(sent, payload.id);
  };
}

export const appListWebhookDeliveries = listWebhookDeliveries();
export const apiListWebhookDeliveries = listWebhookDeliveries({ api: true });
export const appRedeliverWebhookEvent = redeliverWebhookEvent();
export const apiRedeliverWebhookEvent = redeliverWebhookEvent({ api: true });
export const appSendWebhookTestEvent = sendWebhookTestEvent();
export const apiSendWebhookTestEvent = sendWebhookTestEvent({ api: true });
