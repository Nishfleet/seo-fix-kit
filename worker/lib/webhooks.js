import { isPrivateHostname, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { hmacSha256Hex } from "./security.js";
import { cleanText, parseJson } from "./text.js";
import { chatMessage, chatWebhookKind } from "./slack.js";
import { deliverPushAlerts } from "./web-push.js";

const WEBHOOK_DELIVERY_TIMEOUT_MS = 5000;
const WEBHOOK_DELIVERY_MAX_ATTEMPTS = 2;
const WEBHOOK_DELIVERY_EVENT_BUDGET_MS = 12000;
const WEBHOOK_DELIVERY_RETRY_BASE_MS = 250;
const WEBHOOK_EVENT_LOG_MAX_CHARS = 100_000;

function cleanWebhookEvents(events) {
  const allowed = new Set([
    "ai_visibility.citation_lost",
    "audit.completed",
    "audit.failed",
    "large_crawl.created",
    "large_crawl.ready_to_merge",
    "lead.created",
    "page.critical_change",
    "rank.dropped",
    "repair_action.drafted",
    "repair_action.approved",
    "repair_action.applied",
    "repair_action.fixed",
    "repair_action.regressed",
    "repair_action.client_approved",
    "repair_action.client_rejected",
    "traffic.dropped",
    "site.expiring",
    "crawlers.silent",
    "connection.broken",
    "comment.mentioned"
  ]);
  const cleaned = (Array.isArray(events) ? events : []).filter((event) => allowed.has(String(event)));
  return cleaned.length ? [...new Set(cleaned)] : ["audit.completed", "audit.failed"];
}

const SLACK_ALERT_EVENTS = [
  "audit.completed",
  "audit.failed",
  "rank.dropped",
  "repair_action.fixed",
  "repair_action.regressed",
  "traffic.dropped",
  "site.expiring",
  "crawlers.silent",
  "ai_visibility.citation_lost",
  "connection.broken"
];

async function apiWebhookSigningSecret(env, webhookId, version = 0) {
  const seed = String(env.SEOFIXKIT_API_WEBHOOK_SECRET || "");
  if (!seed) throw new Error("Webhook signing is not configured. Set the SEOFIXKIT_API_WEBHOOK_SECRET secret.");
  const round = Number(version) || 0;
  const digest = await hmacSha256Hex(seed, round ? `${webhookId}:v${round}` : webhookId);
  return `whsec_${digest.slice(0, 32)}`;
}

async function apiWebhookSignature(env, webhook, timestamp, body) {
  const secret = await apiWebhookSigningSecret(env, webhook.id, webhook.secret_version);
  return hmacSha256Hex(secret, `${timestamp}.${body}`);
}

async function deliverApiWebhooks(env, ownerEmail, eventType, data = {}, options = {}) {
  await deliverPushAlerts(env, ownerEmail, eventType, data);
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM api_webhooks WHERE owner_email = ? AND status = 'active' AND revoked_at IS NULL ORDER BY created_at
      ASC LIMIT 20`
  )
    .bind(ownerEmail)
    .all();
  const webhooks = rows.results.filter(
    (row) =>
      parseJson(row.events_json, []).includes(eventType) ||
      (["traffic.dropped", "crawlers.silent", "connection.broken", "comment.mentioned"].includes(eventType) &&
        Boolean(chatWebhookKind(row.url)))
  );
  for (const webhook of webhooks) {
    const now = new Date().toISOString();
    const payload = { id: crypto.randomUUID(), event: eventType, created_at: now, data };
    const body = JSON.stringify(payload);
    const eventId = payload.id;
    const storedBody =
      body.length > WEBHOOK_EVENT_LOG_MAX_CHARS
        ? JSON.stringify({ id: payload.id, event: eventType, created_at: now, truncated: true, bytes: body.length })
        : body;
    await env.WAITLIST_DB.prepare(
      `INSERT INTO api_webhook_events (id, webhook_id, owner_email, event_type, audit_job_id, report_id, status,
        http_status, error, payload_json, created_at, delivered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        eventId,
        webhook.id,
        ownerEmail,
        eventType,
        data.audit?.audit_id || null,
        data.audit?.report_id || data.report?.id || null,
        "pending",
        null,
        null,
        storedBody,
        now,
        null
      )
      .run();
    try {
      const chat = chatWebhookKind(webhook.url);
      const deliveryBody = chat
        ? JSON.stringify(chatMessage(chat, eventType, data, env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"))
        : body;
      const delivery = await deliverApiWebhook(env, webhook, eventType, deliveryBody, {
        ...options,
        unsigned: Boolean(chat),
        maxAttempts: Math.min(
          Math.max(Number(env.SEOFIXKIT_WEBHOOK_MAX_ATTEMPTS || WEBHOOK_DELIVERY_MAX_ATTEMPTS), 1),
          5
        ),
        timeoutMs: Math.min(
          Math.max(Number(env.SEOFIXKIT_WEBHOOK_TIMEOUT_MS || WEBHOOK_DELIVERY_TIMEOUT_MS), 1000),
          15000
        ),
        eventBudgetMs: Math.min(
          Math.max(Number(env.SEOFIXKIT_WEBHOOK_EVENT_BUDGET_MS || WEBHOOK_DELIVERY_EVENT_BUDGET_MS), 1000),
          30000
        )
      });
      const deliveredAt = new Date().toISOString();
      await env.WAITLIST_DB.batch([
        env.WAITLIST_DB.prepare(
          `UPDATE api_webhook_events SET status = ?, http_status = ?, error = ?, delivered_at = ? WHERE id = ?`
        ).bind(delivery.status, delivery.httpStatus || null, delivery.error || null, deliveredAt, eventId),
        env.WAITLIST_DB.prepare(
          `UPDATE api_webhooks SET last_delivery_at = ?, last_delivery_status = ?, last_error = ?, updated_at = ? WHERE
            id = ?`
        ).bind(deliveredAt, delivery.status, delivery.error || null, deliveredAt, webhook.id)
      ]);
    } catch (error) {
      const deliveredAt = new Date().toISOString();
      const message = cleanText(error?.message || "Webhook delivery failed.", 500);
      await env.WAITLIST_DB.batch([
        env.WAITLIST_DB.prepare(
          `UPDATE api_webhook_events SET status = 'failed', error = ?, delivered_at = ? WHERE id = ?`
        ).bind(message, deliveredAt, eventId),
        env.WAITLIST_DB.prepare(
          `UPDATE api_webhooks SET last_delivery_at = ?, last_delivery_status = 'failed', last_error = ?, updated_at =
            ? WHERE id = ?`
        ).bind(deliveredAt, message, deliveredAt, webhook.id)
      ]);
    }
  }
}

async function deliverApiWebhook(env, webhook, eventType, body, options = {}) {
  const maxAttempts = Math.max(Number(options.maxAttempts || WEBHOOK_DELIVERY_MAX_ATTEMPTS), 1);
  const timeoutMs = Math.max(Number(options.timeoutMs || WEBHOOK_DELIVERY_TIMEOUT_MS), 1000);
  const eventBudgetMs = Math.max(Number(options.eventBudgetMs || WEBHOOK_DELIVERY_EVENT_BUDGET_MS), 1000);
  // eslint-disable-next-line no-restricted-globals -- deliverApiWebhook checks publicWebhookUrlStatus and the private-address resolver, and never follows redirects
  const fetcher = options.fetcher || fetch;
  const privateAddressResolver = options.resolvesToPrivateAddress || resolvesToPrivateAddress;
  const sleepFn = options.sleep || sleep;
  const deadline = Date.now() + eventBudgetMs;
  let lastError = "";
  let lastStatus = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      return { status: "failed", httpStatus: lastStatus, error: lastError || "Webhook delivery budget exhausted." };
    }
    const urlStatus = publicWebhookUrlStatus(webhook.url);
    if (!urlStatus.ok) return { status: "failed", httpStatus: lastStatus, error: urlStatus.error };
    if (await privateAddressResolver(new URL(urlStatus.url).hostname)) {
      return {
        status: "failed",
        httpStatus: lastStatus,
        error: "Webhook host resolves to a private or internal address."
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
            "user-agent": "SEO Fix Kit Webhooks",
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
      if (
        !(response.status === 408 || response.status === 429 || (response.status >= 500 && response.status <= 599)) ||
        attempt === maxAttempts
      ) {
        return { status: "failed", httpStatus: response.status, error: lastError };
      }
    } catch (error) {
      lastError = cleanText(error?.message || "Webhook delivery failed.", 500);
      if (attempt === maxAttempts) return { status: "failed", httpStatus: lastStatus, error: lastError };
    }
    const sleepMs = Math.min(WEBHOOK_DELIVERY_RETRY_BASE_MS * 2 ** (attempt - 1), 1000, deadline - Date.now());
    if (sleepMs > 0) await sleepFn(sleepMs);
  }

  return { status: "failed", httpStatus: lastStatus, error: lastError || "Webhook delivery failed." };
}

async function fetchWithTimeout(fetcher, url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetcher(url, { ...options, signal: controller.signal });
  } catch (error) {
    if (error?.name === "AbortError") {
      throw new Error(`Webhook delivery timed out after ${timeoutMs}ms.`, { cause: error });
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  apiWebhookSigningSecret,
  cleanWebhookEvents,
  deliverApiWebhook,
  deliverApiWebhooks,
  publicWebhookUrlStatus
};
