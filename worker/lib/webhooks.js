import { fetchPublicOnce, isPrivateHostname, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { hmacSha256Hex } from "./security.js";
import { cleanText, parseJson } from "./text.js";
import { chatMessage, chatWebhookKind } from "./slack.js";
import { deliverPushAlerts } from "./web-push.js";
import {
  CHAT_ALWAYS_EVENTS,
  CHAT_DEFAULT_EVENTS,
  WEBHOOK_EVENTS,
  WEBHOOK_LIMITS,
  webhookEventSite
} from "../../shared/webhook-events.js";
import { runBounded } from "./bounded.js";
import { LEGACY_ALL_EVENT_LISTS, LEGACY_CHAT_DEFAULT_LISTS } from "../../shared/legacy-webhook-lists.js";

const WEBHOOK_DELIVERY_TIMEOUT_MS = 5000;
const WEBHOOK_DELIVERY_MAX_ATTEMPTS = 2;
const WEBHOOK_DELIVERY_EVENT_BUDGET_MS = 12000;
const WEBHOOK_DELIVERY_RETRY_BASE_MS = 250;
const WEBHOOK_EVENT_LOG_MAX_CHARS = 100_000;

/** @typedef {{ id: string, url: string, owner_email?: string, secret_version?: number | null, events_json?: string, events_mode?: string | null, sites_json?: string | null }} ApiWebhook */
/** @typedef {import("./web-push.js").PushEventData & { audit?: { audit_id?: string, report_id?: string }, report?: { id?: string } }} WebhookEventData */
/** @typedef {{ status: string, httpStatus: number, error: string, retryable?: boolean }} DeliveryResult */
/** @typedef {{ id: string, webhook_id: string, event_type: string, payload_json: string | null, attempts: number | null }} WebhookEventRow */
/** @typedef {{ maxAttempts?: number, timeoutMs?: number, eventBudgetMs?: number, unsigned?: boolean, chatBody?: string,
 *   fetcher?: (input: string, init?: RequestInit) => Promise<Response>, resolvesToPrivateAddress?: (hostname: string) => boolean | Promise<boolean>,
 *   sleep?: (ms: number) => Promise<unknown> }} DeliveryOptions */
/** @typedef {DeliveryOptions & { skipPush?: boolean, skipWebhook?: (row: ApiWebhook) => boolean, fanOutBudgetMs?: number, nowMs?: number }} FanOutOptions */

/** @param {unknown} events */
function cleanWebhookEvents(events) {
  const allowed = new Set(WEBHOOK_EVENTS);
  const cleaned = (Array.isArray(events) ? events : []).filter((event) => allowed.has(String(event)));
  return cleaned.length ? [...new Set(cleaned)] : ["audit.completed", "audit.failed"];
}

const SLACK_ALERT_EVENTS = [...CHAT_DEFAULT_EVENTS];
const LEGACY_DEFAULTS = new Set(LEGACY_CHAT_DEFAULT_LISTS);
const LEGACY_ALL = new Set(LEGACY_ALL_EVENT_LISTS);
/** @param {unknown[]} list */
const listKey = (list) => [...new Set(list.map(String))].sort().join(" ");

/** @param {{ url?: string, events_json?: string, events_mode?: string | null }} row */
function webhookEventsMode(row = {}) {
  if (row.events_mode === "default" || row.events_mode === "all" || row.events_mode === "chosen")
    return row.events_mode;
  const stored = parseJson(row.events_json, []);
  const key = listKey(Array.isArray(stored) ? stored : []);
  if (chatWebhookKind(row.url)) return LEGACY_DEFAULTS.has(key) || LEGACY_ALL.has(key) ? "default" : "chosen";
  return LEGACY_ALL.has(key) ? "all" : "chosen";
}

/** @param {{ url?: string, events_json?: string, events_mode?: string | null }} row */
function webhookEventList(row = {}) {
  const mode = webhookEventsMode(row);
  if (mode === "all") return [...WEBHOOK_EVENTS];
  if (mode === "default") return [...CHAT_DEFAULT_EVENTS];
  const stored = parseJson(row.events_json, []);
  return Array.isArray(stored) ? stored.filter((event) => WEBHOOK_EVENTS.includes(event)) : [];
}

/** @param {Env} env @param {string} webhookId @param {unknown} [version] */
async function apiWebhookSigningSecret(env, webhookId, version = 0) {
  const seed = String(env.SEOFIXKIT_API_WEBHOOK_SECRET || "");
  if (!seed) throw new Error("Webhook signing is not configured. Set the SEOFIXKIT_API_WEBHOOK_SECRET secret.");
  const round = Number(version) || 0;
  const digest = await hmacSha256Hex(seed, round ? `${webhookId}:v${round}` : webhookId);
  return `whsec_${digest.slice(0, 32)}`;
}

/** @param {Env} env @param {ApiWebhook} webhook @param {string} timestamp @param {string} body */
async function apiWebhookSignature(env, webhook, timestamp, body) {
  const secret = await apiWebhookSigningSecret(env, webhook.id, webhook.secret_version);
  return hmacSha256Hex(secret, `${timestamp}.${body}`);
}

const WEBHOOK_RETRY_DELAYS_MINUTES = [1, 5, 30, 120, 720];
const WEBHOOK_PENDING_STALE_MINUTES = 5;
const WEBHOOK_RETRIES_PER_TICK = 25;
const WEBHOOK_RETRY_CONCURRENCY = 5;
const WEBHOOK_FANOUT_CONCURRENCY = 8;
const WEBHOOK_FANOUT_BUDGET_MS = 20_000;

/** @param {unknown} attempts @param {number} [nowMs] @returns {{ status: string, nextAttemptAt: string | null }} */
function webhookRetryPlan(attempts, nowMs = Date.now()) {
  const delay = WEBHOOK_RETRY_DELAYS_MINUTES[Math.max(Number(attempts) || 0, 1) - 1];
  if (delay === undefined) return { status: "failed", nextAttemptAt: null };
  return { status: "retrying", nextAttemptAt: new Date(nowMs + delay * 60_000).toISOString() };
}

/** @param {string} eventId */
const webhookPayloadKey = (eventId) => `webhook-payloads/${eventId}.json`;

/** @param {Env} env @param {DeliveryOptions} options @param {string} chat */
function deliveryOptions(env, options, chat) {
  return {
    ...options,
    unsigned: Boolean(chat),
    maxAttempts: Math.min(
      Math.max(Number(options.maxAttempts || env.SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS || WEBHOOK_DELIVERY_MAX_ATTEMPTS), 1),
      5
    ),
    timeoutMs: Math.min(Math.max(Number(env.SEOFIXKIT_WEBHOOK_TIMEOUT_MS || WEBHOOK_DELIVERY_TIMEOUT_MS), 1000), 15000),
    eventBudgetMs: Math.min(
      Math.max(Number(env.SEOFIXKIT_WEBHOOK_EVENT_BUDGET_MS || WEBHOOK_DELIVERY_EVENT_BUDGET_MS), 1000),
      30000
    )
  };
}

/** @param {Env} env @param {ApiWebhook} webhook @param {string} eventType @param {WebhookEventData} data @param {string} body
 * @param {DeliveryOptions} options @returns {Promise<DeliveryResult>} */
async function attemptDelivery(env, webhook, eventType, data, body, options) {
  try {
    const chat = chatWebhookKind(webhook.url);
    const deliveryBody = chat
      ? options.chatBody ||
        JSON.stringify(chatMessage(chat, eventType, data, env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"))
      : body;
    return await deliverApiWebhook(env, webhook, eventType, deliveryBody, deliveryOptions(env, options, chat));
  } catch (error) {
    return {
      status: "failed",
      httpStatus: 0,
      error: cleanText(/** @type {Error | undefined} */ (error)?.message || "Webhook delivery failed.", 500),
      retryable: true
    };
  }
}

/** @param {Env} env @param {{ eventId: string, webhookId: string, delivery: DeliveryResult, attempts: unknown, nowMs?: number }} outcome */
async function recordDeliveryOutcome(env, { eventId, webhookId, delivery, attempts, nowMs = Date.now() }) {
  const doneAttempts = Number(attempts || 0) + 1;
  const plan =
    delivery.status === "delivered"
      ? { status: "delivered", nextAttemptAt: null }
      : delivery.retryable === false
        ? { status: "failed", nextAttemptAt: null }
        : webhookRetryPlan(doneAttempts, nowMs);
  const at = new Date(nowMs).toISOString();
  const error = delivery.error ? cleanText(delivery.error, 500) : null;
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(
      `UPDATE api_webhook_events SET status = ?, http_status = ?, error = ?, delivered_at = ?, attempts = ?,
        next_attempt_at = ? WHERE id = ?`
    ).bind(
      plan.status,
      delivery.httpStatus || null,
      error,
      plan.status === "retrying" ? null : at,
      doneAttempts,
      plan.nextAttemptAt,
      eventId
    ),
    env.WAITLIST_DB.prepare(
      `UPDATE api_webhooks SET last_delivery_at = ?, last_delivery_status = ?, last_error = ?, updated_at = ? WHERE
        id = ?`
    ).bind(at, plan.status, error, at, webhookId)
  ]);
  return plan;
}

/** @param {Env} env @param {string} ownerEmail @param {string} eventType @param {object} [data] each event's own payload
 * @param {FanOutOptions} [options] */
async function deliverApiWebhooks(env, ownerEmail, eventType, data = {}, options = {}) {
  const event = /** @type {WebhookEventData} producers send their own shapes; these fields are all optional */ (data);
  const push = Promise.resolve()
    .then(() => (options.skipPush ? null : deliverPushAlerts(env, ownerEmail, eventType, event)))
    .catch((error) => console.error("Push alerts failed", eventType, error));
  try {
    await deliverWebhookRows(env, ownerEmail, eventType, event, options);
  } finally {
    await push;
  }
}

const SITE_SCOPED_ONLY_WHEN_NAMED = new Set(["connection.broken"]);

/** @param {{ sites_json?: string | null }} row @param {unknown} site @param {string} [eventType] */
function webhookCoversSite(row, site, eventType = "") {
  const sites = parseJson(row.sites_json, []);
  if (!Array.isArray(sites) || !sites.length) return true;
  if (!site) return !SITE_SCOPED_ONLY_WHEN_NAMED.has(eventType);
  return sites.includes(site);
}

/** @param {Env} env @param {string} ownerEmail */
async function webhookLimitFor(env, ownerEmail) {
  /** @type {D1Result<{ offer_key: string }>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT offer_key FROM offer_entitlements WHERE owner_email = ? AND status = 'active' AND revoked_at IS NULL`
  )
    .bind(ownerEmail)
    .all();
  const keys = new Set((rows.results || []).map((row) => row.offer_key));
  if (keys.has("agency_workspace")) return WEBHOOK_LIMITS.agency_workspace;
  if (keys.has("proof_monitoring")) return WEBHOOK_LIMITS.proof_monitoring;
  return WEBHOOK_LIMITS.default;
}

/** @param {Env} env @param {string} ownerEmail @param {string} eventType @param {WebhookEventData} data @param {FanOutOptions} options */
async function deliverWebhookRows(env, ownerEmail, eventType, data, options) {
  /** @type {D1Result<ApiWebhook>} */
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM api_webhooks WHERE owner_email = ? AND status = 'active' AND revoked_at IS NULL ORDER BY created_at
      ASC LIMIT ?`
  )
    .bind(ownerEmail, WEBHOOK_LIMITS.agency_workspace)
    .all();
  const site = webhookEventSite(data);
  const webhooks = rows.results.filter(
    (row) =>
      (webhookEventList(row).includes(eventType) ||
        (CHAT_ALWAYS_EVENTS.includes(eventType) && Boolean(chatWebhookKind(row.url)))) &&
      webhookCoversSite(row, site, eventType) &&
      !options.skipWebhook?.(row)
  );
  const deadline = Date.now() + Math.max(Number(options.fanOutBudgetMs || WEBHOOK_FANOUT_BUDGET_MS), 1000);
  const queued = [];
  for (const webhook of webhooks) {
    const now = new Date().toISOString();
    const payload = { id: crypto.randomUUID(), event: eventType, created_at: now, data };
    const body = JSON.stringify(payload);
    const eventId = payload.id;
    const truncated = body.length > WEBHOOK_EVENT_LOG_MAX_CHARS;
    const storedBody = truncated
      ? JSON.stringify({ id: payload.id, event: eventType, created_at: now, truncated: true, bytes: body.length })
      : body;
    await env.WAITLIST_DB.prepare(
      `INSERT INTO api_webhook_events (id, webhook_id, owner_email, event_type, audit_job_id, report_id, status,
        http_status, error, payload_json, created_at, delivered_at, attempts, next_attempt_at) VALUES (?, ?, ?, ?, ?,
        ?, 'pending', NULL, NULL, ?, ?, NULL, 0, ?)`
    )
      .bind(
        eventId,
        webhook.id,
        ownerEmail,
        eventType,
        data.audit?.audit_id || null,
        data.audit?.report_id || data.report?.id || null,
        storedBody,
        now,
        now
      )
      .run();
    queued.push({ webhook, eventId, body, truncated });
  }
  await runBounded(queued, WEBHOOK_FANOUT_CONCURRENCY, async ({ webhook, eventId, body, truncated }) => {
    try {
      if (Date.now() >= deadline) {
        if (truncated) await keepPayloadForRetry(env, eventId, body);
        await env.WAITLIST_DB.prepare(
          `UPDATE api_webhook_events SET status = 'retrying', next_attempt_at = ? WHERE id = ? AND status = 'pending'`
        )
          .bind(new Date().toISOString(), eventId)
          .run();
        return;
      }
      const delivery = await attemptDelivery(env, webhook, eventType, data, body, options);
      if (truncated && delivery.status !== "delivered" && delivery.retryable !== false)
        await keepPayloadForRetry(env, eventId, body);
      await recordDeliveryOutcome(env, { eventId, webhookId: webhook.id, delivery, attempts: 0 });
    } catch (error) {
      console.error("Webhook delivery was not recorded", eventId, error);
    }
  });
}

/** @param {Env} env @param {string} eventId @param {string} body */
const keepPayloadForRetry = (env, eventId, body) =>
  env.REPORTS?.put(webhookPayloadKey(eventId), body).catch((/** @type {unknown} */ error) =>
    console.error("Webhook payload was not kept for retry", eventId, error)
  );

/** @param {Env} env @param {{ id: string, payload_json: string | null }} row
 * @returns {Promise<{ payload: any, body: string } | null>} payload is the stored webhook JSON */
async function retryPayloadBody(env, row) {
  const stored = parseJson(row.payload_json, null);
  if (!stored || typeof stored !== "object") return null;
  if (!stored.truncated) return { payload: stored, body: String(row.payload_json) };
  const object = await env.REPORTS?.get(webhookPayloadKey(row.id));
  const body = object ? await object.text() : "";
  const payload = parseJson(body, null);
  return payload ? { payload, body } : null;
}

/** @param {Env} env @param {number} nowMs */
async function sweepStalePendingWebhooks(env, nowMs) {
  const cutoff = new Date(nowMs - WEBHOOK_PENDING_STALE_MINUTES * 60_000).toISOString();
  /** @type {D1Result<{ id: string, attempts: number | null }>} */
  const stale = await env.WAITLIST_DB.prepare(
    `SELECT id, attempts FROM api_webhook_events WHERE status = 'pending'
      AND COALESCE(next_attempt_at, created_at) < ? ORDER BY created_at ASC LIMIT 50`
  )
    .bind(cutoff)
    .all();
  const at = new Date(nowMs).toISOString();
  for (const row of stale.results) {
    const attempts = Number(row.attempts || 0) + 1;
    const plan = webhookRetryPlan(attempts, nowMs);
    await env.WAITLIST_DB.prepare(
      `UPDATE api_webhook_events SET status = ?, attempts = ?, next_attempt_at = ?, error = COALESCE(error, ?),
        delivered_at = ? WHERE id = ? AND status = 'pending'`
    )
      .bind(
        plan.status,
        attempts,
        plan.status === "retrying" ? at : null,
        "The delivery was interrupted before it finished.",
        plan.status === "failed" ? at : null,
        row.id
      )
      .run();
  }
  return stale.results.length;
}

/** @param {Env} env @param {WebhookEventRow} row @param {string} message @param {number} nowMs */
async function failRetry(env, row, message, nowMs) {
  await recordDeliveryOutcome(env, {
    eventId: row.id,
    webhookId: row.webhook_id,
    delivery: { status: "failed", httpStatus: 0, error: message, retryable: false },
    attempts: row.attempts,
    nowMs
  });
}

/** @param {Env} env @param {WebhookEventRow} row @param {DeliveryOptions} options @param {number} nowMs */
async function retryWebhookDelivery(env, row, options, nowMs) {
  const claimed = await env.WAITLIST_DB.prepare(
    `UPDATE api_webhook_events SET status = 'pending', next_attempt_at = ? WHERE id = ? AND status = 'retrying'`
  )
    .bind(new Date(nowMs).toISOString(), row.id)
    .run();
  if (Number(claimed?.meta?.changes || 0) !== 1) return "skipped";
  /** @type {ApiWebhook | null} */
  const webhook = await env.WAITLIST_DB.prepare(
    `SELECT * FROM api_webhooks WHERE id = ? AND status = 'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(row.webhook_id)
    .first();
  if (!webhook) {
    await failRetry(env, row, "The webhook was turned off or deleted before this event could be delivered.", nowMs);
    return "failed";
  }
  const stored = await retryPayloadBody(env, row).catch(() => null);
  if (!stored) {
    await failRetry(env, row, "This event was too large to keep for another delivery attempt.", nowMs);
    return "failed";
  }
  const delivery = await attemptDelivery(env, webhook, row.event_type, stored.payload.data || {}, stored.body, {
    ...options,
    maxAttempts: 1
  });
  const plan = await recordDeliveryOutcome(env, {
    eventId: row.id,
    webhookId: webhook.id,
    delivery,
    attempts: row.attempts,
    nowMs
  });
  if (plan.status !== "retrying") await env.REPORTS?.delete(webhookPayloadKey(row.id)).catch(() => {});
  return plan.status;
}

/** @param {Env} env @param {DeliveryOptions & { nowMs?: number }} [options] */
async function retryDueWebhookDeliveries(env, options = {}) {
  const nowMs = Number(options.nowMs || Date.now());
  await sweepStalePendingWebhooks(env, nowMs);
  /** @type {D1Result<WebhookEventRow>} */
  const due = await env.WAITLIST_DB.prepare(
    `SELECT id, webhook_id, event_type, payload_json, attempts FROM api_webhook_events WHERE status = 'retrying'
      AND next_attempt_at <= ? ORDER BY next_attempt_at ASC LIMIT ?`
  )
    .bind(new Date(nowMs).toISOString(), WEBHOOK_RETRIES_PER_TICK)
    .all();
  return runBounded(due.results, WEBHOOK_RETRY_CONCURRENCY, (row) =>
    retryWebhookDelivery(env, row, options, nowMs).catch((error) => {
      console.error("Webhook retry failed", row.id, error);
      return "error";
    })
  );
}

/** @description Sends one event to one webhook now, once, and records it in the delivery log. Used for a test event and for a
 * redelivery the owner asks for. A failed manual send is not retried on a schedule: the owner can send it again.
 * @param {any} env
 * @param {Record<string, any>} webhook the api_webhooks row
 * @param {{ id: string, event: string, created_at: string, data?: Record<string, any> }} payload
 * @param {{ body?: string, auditJobId?: string | null, reportId?: string | null }} [extra]
 * @returns {Promise<{ id: string, status: string, httpStatus: number | null, error: string | null }>}
 */
async function sendWebhookEventNow(env, webhook, payload, extra = {}, options = {}) {
  const body = extra.body || JSON.stringify(payload);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const storedBody =
    body.length > WEBHOOK_EVENT_LOG_MAX_CHARS
      ? JSON.stringify({
          id: payload.id,
          event: payload.event,
          created_at: payload.created_at,
          truncated: true,
          bytes: body.length
        })
      : body;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO api_webhook_events (id, webhook_id, owner_email, event_type, audit_job_id, report_id, status,
      http_status, error, payload_json, created_at, delivered_at, attempts, next_attempt_at) VALUES (?, ?, ?, ?, ?, ?,
      'pending', NULL, NULL, ?, ?, NULL, 0, NULL)`
  )
    .bind(
      id,
      webhook.id,
      webhook.owner_email,
      payload.event,
      extra.auditJobId || null,
      extra.reportId || null,
      storedBody,
      now
    )
    .run();
  const delivery = await attemptDelivery(
    env,
    /** @type {ApiWebhook} the api_webhooks row */ (webhook),
    payload.event,
    payload.data || {},
    body,
    {
      ...options,
      maxAttempts: 1
    }
  );
  await recordDeliveryOutcome(env, {
    eventId: id,
    webhookId: webhook.id,
    delivery: { ...delivery, retryable: false },
    attempts: 0
  });
  return {
    id,
    status: delivery.status === "delivered" ? "delivered" : "failed",
    httpStatus: delivery.httpStatus || null,
    error: delivery.error ? cleanText(delivery.error, 500) : null
  };
}

/** @param {Env} env @param {ApiWebhook} webhook @param {string} eventType @param {string} body @param {DeliveryOptions} [options]
 * @returns {Promise<DeliveryResult>} */
async function deliverApiWebhook(env, webhook, eventType, body, options = {}) {
  const maxAttempts = Math.max(Number(options.maxAttempts || WEBHOOK_DELIVERY_MAX_ATTEMPTS), 1);
  const timeoutMs = Math.max(Number(options.timeoutMs || WEBHOOK_DELIVERY_TIMEOUT_MS), 1000);
  const eventBudgetMs = Math.max(Number(options.eventBudgetMs || WEBHOOK_DELIVERY_EVENT_BUDGET_MS), 1000);
  const fetcher = options.fetcher || safeFetch;
  const privateAddressResolver = options.resolvesToPrivateAddress || resolvesToPrivateAddress;
  const sleepFn = options.sleep || sleep;
  const deadline = Date.now() + eventBudgetMs;
  let lastError = "";
  let lastStatus = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return {
        status: "failed",
        httpStatus: lastStatus,
        error: lastError || "Webhook delivery budget exhausted.",
        retryable: true
      };
    }
    const urlStatus = publicWebhookUrlStatus(webhook.url);
    if (!urlStatus.ok) return { status: "failed", httpStatus: lastStatus, error: urlStatus.error, retryable: false };
    if (await privateAddressResolver(new URL(urlStatus.url).hostname)) {
      return {
        status: "failed",
        httpStatus: lastStatus,
        error: "Webhook host resolves to a private or internal address.",
        retryable: false
      };
    }
    const timestamp = String(Math.floor(Date.now() / 1000));
    try {
      const response = await fetchWithTimeout(
        fetcher,
        urlStatus.url,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "user-agent": "SEOFixKit-Webhooks/1.0 (+https://seofixkit.com/bot)",
            "x-seofixkit-event": eventType,
            ...(options.unsigned
              ? {}
              : {
                  "x-seofixkit-signature": `t=${timestamp},v1=${await apiWebhookSignature(env, webhook, timestamp, body)}`
                })
          },
          body,
          redirect: "manual"
        },
        Math.min(timeoutMs, remainingMs)
      );
      lastStatus = response.status;
      if (response.ok) return { status: "delivered", httpStatus: response.status, error: "" };
      lastError = `HTTP ${response.status}`;
      const retryable =
        response.status === 408 || response.status === 429 || (response.status >= 500 && response.status <= 599);
      if (!retryable || attempt === maxAttempts) {
        return { status: "failed", httpStatus: response.status, error: lastError, retryable };
      }
    } catch (error) {
      lastError = cleanText(/** @type {Error | undefined} */ (error)?.message || "Webhook delivery failed.", 500);
      if (attempt === maxAttempts)
        return { status: "failed", httpStatus: lastStatus, error: lastError, retryable: true };
    }
    const sleepMs = Math.min(WEBHOOK_DELIVERY_RETRY_BASE_MS * 2 ** (attempt - 1), 1000, deadline - Date.now());
    if (sleepMs > 0) await sleepFn(sleepMs);
  }

  return { status: "failed", httpStatus: lastStatus, error: lastError || "Webhook delivery failed.", retryable: true };
}

/** @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher @param {string} url @param {RequestInit} options @param {number} timeoutMs */
async function fetchWithTimeout(fetcher, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchPublicOnce(url, { ...options, signal: controller.signal }, { fetcher });
  } catch (error) {
    if (/** @type {Error | undefined} */ (error)?.name === "AbortError") {
      throw new Error(`Webhook delivery timed out after ${timeoutMs}ms.`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {string | URL} value @returns {{ ok: false, error: string, url?: undefined } | { ok: true, url: string, error?: undefined }} */
function publicWebhookUrlStatus(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: "Enter a valid webhook URL, like https://example.com/hooks/seo." };
  }

  if (parsed.protocol !== "https:") return { ok: false, error: "Webhook URLs must start with https://." };

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    isPrivateHostname(host)
  ) {
    return { ok: false, error: "This webhook URL points at a private or local address. Use a public HTTPS URL." };
  }

  parsed.hash = "";
  parsed.username = "";
  parsed.password = "";
  return { ok: true, url: parsed.href };
}

export {
  SLACK_ALERT_EVENTS,
  webhookEventList,
  webhookEventsMode,
  apiWebhookSigningSecret,
  cleanWebhookEvents,
  deliverApiWebhook,
  deliverApiWebhooks,
  WEBHOOK_RETRY_DELAYS_MINUTES,
  publicWebhookUrlStatus,
  webhookCoversSite,
  webhookLimitFor,
  retryDueWebhookDeliveries,
  retryPayloadBody,
  sendWebhookEventNow,
  webhookRetryPlan
};
