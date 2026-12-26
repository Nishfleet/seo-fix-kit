/** @description Developer and API webhooks: event and site choices, creating, updating, revoking and rotating the secret, and the webhook response shape. */
import { WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";
import {
  apiAccessResponse,
  apiAccessStatus,
  betaAccessResponse,
  betaAccessStatus,
  revokeOwnedRoute
} from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { claimHostFromInput, isSafeUuid, parseJson } from "../../lib/text.js";
import {
  SLACK_ALERT_EVENTS,
  deliverApiWebhook,
  apiWebhookSigningSecret,
  cleanWebhookEvents,
  publicWebhookUrlStatus,
  webhookEventList,
  webhookEventsMode,
  webhookLimitFor
} from "../../lib/webhooks.js";
import { CHAT_LABELS, chatConnectedMessage, chatWebhookKind } from "../../lib/slack.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";

const WebhookEventsInput = z.union([z.array(z.unknown()), z.enum(["default", "all"])]).optional();

const DeveloperWebhookBody = body({
  url: z.string().nullish(),
  events: WebhookEventsInput,
  sites: z.array(z.string().max(300)).max(50).optional()
});

const WebhookUpdateBody = body({
  events: WebhookEventsInput,
  sites: z.array(z.string().max(300)).max(50).optional()
});

/** @param {unknown} events @param {boolean} chat @param {boolean} [everything] */
function webhookEventChoice(events, chat, everything = false) {
  const none = !Array.isArray(events) || !events.length;
  if (events === "all" || (everything && !chat && none && events !== "default"))
    return { mode: "all", events: [...WEBHOOK_EVENTS] };
  if (events === "default" || (chat && (!Array.isArray(events) || !events.length)))
    return { mode: "default", events: [...SLACK_ALERT_EVENTS] };
  if (Array.isArray(events)) {
    if (!events.length)
      return {
        error: 'Pick at least one event, or pass "all" for every event.',
        status: 400
      };
    const unknown = [...new Set(events.filter((event) => !WEBHOOK_EVENTS.includes(/** @type {any} */ (event))))];
    if (unknown.length)
      return {
        error: `Unknown event${unknown.length === 1 ? "" : "s"}: ${unknown.map(String).join(", ")}. Event names are lowercase, like rank.dropped; the full list is in the API reference.`,
        unknown,
        status: 400
      };
  }
  return { mode: "chosen", events: cleanWebhookEvents(events) };
}

/** @typedef {{ id?: string, url?: string, events_json?: string, events_mode?: string | null, sites_json?: string | null, status?: string, created_at?: string, updated_at?: string, last_delivery_at?: string | null, last_delivery_status?: string | null, last_error?: string | null }} ApiWebhookRow An api_webhooks row */

/** @param {string[] | undefined} inputs */
function webhookSiteHosts(inputs) {
  /** @type {string[]} */
  const sites = [];
  for (const input of inputs || []) {
    const host = claimHostFromInput(input).replace(/^www\./, "");
    if (!host) return { error: `“${input}” isn't a domain. Pass sites like example.com.` };
    if (!sites.includes(host)) sites.push(host);
  }
  return { sites };
}

/** @param {Request} request @param {Env} env @param {{ api?: boolean }} [options] api answers a /v1 call made with an API key */
export async function createDeveloperWebhook(request, env, { api = false } = {}) {
  const parsed = await parseJsonBody(request, DeveloperWebhookBody);
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const urlCheck = publicWebhookUrlStatus(body.url || "");
  if (!urlCheck.ok) return jsonNoStore({ error: urlCheck.error }, 400);
  const picked = webhookSiteHosts(body.sites);
  if (picked.error) return jsonNoStore({ error: picked.error }, 400);
  const sites = picked.sites;
  const chat = chatWebhookKind(urlCheck.url);
  const choice = webhookEventChoice(body.events, Boolean(chat), !api);
  if (choice.error)
    return jsonNoStore({ error: choice.error, ...(choice.unknown && { unknown: choice.unknown }) }, 400);
  const [count, limit] = await Promise.all([
    env.WAITLIST_DB.prepare(`SELECT COUNT(*) AS count FROM api_webhooks WHERE owner_email = ? AND status = 'active'`)
      .bind(access.ownerEmail)
      .first(),
    webhookLimitFor(env, access.ownerEmail)
  ]);
  if (Number(count?.count || 0) >= limit) {
    return jsonNoStore(
      {
        error: `Your plan allows ${limit} active webhooks, and you have ${limit}. Turn off a Zap or workflow, or revoke a webhook under Developers, before adding another.`,
        code: "WEBHOOK_LIMIT",
        limit
      },
      429
    );
  }

  const events = choice.events;
  const id = crypto.randomUUID();
  if (chat) {
    const hello = await deliverApiWebhook(
      env,
      { id, url: urlCheck.url },
      "webhook.connected",
      JSON.stringify(chatConnectedMessage(chat, env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com")),
      { unsigned: true, maxAttempts: 1 }
    );
    if (hello.status !== "delivered") {
      return jsonNoStore(
        {
          error: `${CHAT_LABELS[chat]} didn’t accept this URL${hello.httpStatus ? ` (HTTP ${hello.httpStatus})` : ""}. Copy the webhook URL again and paste it here.`
        },
        400
      );
    }
  }

  if (!chat && !env.SEOFIXKIT_API_WEBHOOK_SECRET) {
    return jsonNoStore(
      { error: "Signed webhooks aren't switched on here yet. Email support@seofixkit.com.", code: "WEBHOOKS_OFF" },
      503
    );
  }
  const signingSecret = chat ? "" : await apiWebhookSigningSecret(env, id);
  const now = new Date().toISOString();
  const row = {
    id,
    owner_email: access.ownerEmail,
    url: urlCheck.url,
    events_json: JSON.stringify(events),
    events_mode: choice.mode,
    sites_json: JSON.stringify(sites),
    status: "active",
    created_at: now,
    updated_at: now,
    last_delivery_at: "",
    last_delivery_status: "",
    last_error: "",
    revoked_at: ""
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO api_webhooks (id, owner_email, url, events_json, events_mode, sites_json, status, created_at,
      updated_at, last_delivery_at, last_delivery_status, last_error, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?)`
  )
    .bind(
      row.id,
      row.owner_email,
      row.url,
      row.events_json,
      row.events_mode,
      row.sites_json,
      row.status,
      row.created_at,
      row.updated_at,
      null,
      null,
      null,
      null
    )
    .run();

  if (chat) {
    return jsonNoStore({
      ok: true,
      webhook: apiWebhookResponse(row),
      message: `${CHAT_LABELS[chat]} connected. A test message is in the channel.`
    });
  }
  return jsonNoStore({
    ok: true,
    webhook: apiWebhookResponse(row),
    signingSecret,
    message: "Copy this signing secret now. You will not be able to see it again."
  });
}

/** @param {Request} request @param {Env} env @param {{ api?: boolean }} [options] api answers a /v1 call made with an API key */
export async function updateDeveloperWebhook(request, env, { api = false } = {}) {
  const parsed = await parseJsonBody(request, WebhookUpdateBody);
  const access = api ? await apiAccessStatus(request, env) : await betaAccessStatus(request, env);
  if (!access.ok) return api ? apiAccessResponse(access) : betaAccessResponse(access);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const prefix = api ? "/v1/webhooks/" : "/api/developer/webhooks/";
  const id = decodeURIComponent(new URL(request.url).pathname.slice(prefix.length));
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Webhook not found." }, 404);
  const body = parsed.data;
  if (body.events === undefined && body.sites === undefined)
    return jsonNoStore({ error: "Pass events, sites or both." }, 400);
  /** @type {ApiWebhookRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT * FROM api_webhooks WHERE id = ? AND owner_email = ? AND status = 'active' AND revoked_at IS NULL LIMIT 1`
  )
    .bind(id, access.ownerEmail)
    .first();
  if (!row) return jsonNoStore({ error: "Webhook not found." }, 404);
  const next = { ...row, updated_at: new Date().toISOString() };
  if (body.events !== undefined) {
    const choice = webhookEventChoice(body.events, Boolean(chatWebhookKind(row.url)));
    if (choice.error)
      return jsonNoStore({ error: choice.error, ...(choice.unknown && { unknown: choice.unknown }) }, 400);
    next.events_json = JSON.stringify(choice.events);
    next.events_mode = choice.mode;
  }
  if (body.sites !== undefined) {
    const picked = webhookSiteHosts(body.sites);
    if (picked.error) return jsonNoStore({ error: picked.error }, 400);
    next.sites_json = JSON.stringify(picked.sites);
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE api_webhooks SET events_json = ?, events_mode = ?, sites_json = ?, updated_at = ? WHERE id = ? AND
      owner_email = ?`
  )
    .bind(
      next.events_json,
      next.events_mode ?? webhookEventsMode(row),
      next.sites_json,
      next.updated_at,
      id,
      access.ownerEmail
    )
    .run();
  return jsonNoStore({ ok: true, webhook: apiWebhookResponse(next) });
}

/** @param {Request} request @param {Env} env */
export const apiUpdateWebhook = (request, env) => updateDeveloperWebhook(request, env, { api: true });

const revokeDeveloperWebhook = revokeOwnedRoute("/api/developer/webhooks/", "api_webhooks", "Webhook not found.");

/** @param {Request} request @param {Env} env @param {{ id?: string }} [params] */
export async function rotateDeveloperWebhookSecret(request, env, params = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  /** @type {{ id: string, url: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id, url FROM api_webhooks WHERE id = ? AND owner_email = ? AND status = 'active' AND revoked_at IS NULL`
  )
    .bind(String(params.id || ""), access.ownerEmail)
    .first();
  if (!row) return jsonNoStore({ error: "Webhook not found." }, 404);
  if (chatWebhookKind(row.url)) return jsonNoStore({ error: "Chat webhooks aren't signed." }, 400);
  /** @type {{ secret_version: number } | null} */
  const rotated = await env.WAITLIST_DB.prepare(
    `UPDATE api_webhooks SET secret_version = secret_version + 1, updated_at = ? WHERE id = ? RETURNING secret_version`
  )
    .bind(new Date().toISOString(), row.id)
    .first();
  if (!rotated) return jsonNoStore({ error: "Webhook not found." }, 404);
  return jsonNoStore({
    ok: true,
    signingSecret: await apiWebhookSigningSecret(
      env,
      row.id,
      /** @type {{ secret_version: number }} RETURNING gives the row the select above found */ (rotated).secret_version
    ),
    message: "New signing secret. The old one stopped working. Copy this now: you won't see it again."
  });
}

/** @param {unknown} raw */
function maskedWebhookUrl(raw) {
  try {
    const url = new URL(String(raw || ""));
    return `${url.origin}/…${url.pathname.replace(/\/+$/, "").slice(-4)}`;
  } catch {
    return "";
  }
}

/** @param {Request} request @param {Env} env */
export const apiCreateWebhook = (request, env) => createDeveloperWebhook(request, env, { api: true });

export const apiRevokeWebhook = revokeOwnedRoute("/v1/webhooks/", "api_webhooks", "Webhook not found.", { api: true });

/** @param {ApiWebhookRow} [row] */
export const apiWebhookResponse = (row = {}) => ({
  id: row.id || "",
  url: maskedWebhookUrl(row.url),
  kind: chatWebhookKind(row.url) || "webhook",
  events: webhookEventList(row),
  eventsMode: webhookEventsMode(row),
  sites: parseJson(row.sites_json, []) || [],
  status: row.status || "active",
  createdAt: row.created_at || "",
  updatedAt: row.updated_at || "",
  lastDeliveryAt: row.last_delivery_at || "",
  lastDeliveryStatus: row.last_delivery_status || "",
  lastError: row.last_error || ""
});

export { revokeDeveloperWebhook };
