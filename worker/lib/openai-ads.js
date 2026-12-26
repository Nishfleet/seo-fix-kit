import { jobScope, paidDataCovers } from "./spend-budget.js";
import {
  OPENAI_ADS_DAYS,
  auditOpenaiAdsAccount,
  parseCampaignInsights,
  parseCampaigns
} from "../../shared/openai-ads-audit.js";
import { cleanText } from "../../shared/text.js";
import { openSecret, sealingConfigured, sealSecret } from "./google.js";
import { safeFetch } from "../../shared/url-safety.js";

const API = "https://api.ads.openai.com/v1";
const TIMEOUT_MS = 30_000;
const MAX_PAGES = 5;
const PAGE_SIZE = 100;
const MAX_PAUSES = 50;

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} OpenaiFetcher */
/** @typedef {{ method?: string, params?: Record<string, unknown>, body?: unknown }} OpenaiCallOptions */
/** @typedef {{ call: (path: string, options?: OpenaiCallOptions) => Promise<any> }} OpenaiAdsClient Calls the OpenAI Ads API; answers are its JSON as sent (vendor JSON) */
/** @typedef {{ owner_email: string, api_key_enc: string, key_hint: string, account_id: string, account_name: string, status: string, last_error: string | null, created_at: string, updated_at: string, last_used_at: string | null }} OpenaiAdsConnectionRow An openai_ads_connections row */

export class OpenaiAdsError extends Error {
  /** @param {string} message @param {{ status?: number, invalidKey?: boolean }} [options] */
  constructor(message, { status = 0, invalidKey = false } = {}) {
    super(message);
    this.name = "OpenaiAdsError";
    this.status = status;
    this.invalidKey = invalidKey;
  }
}

/** @param {Partial<Env>} env Only the OpenAI Ads switch and the sealing key are read */
export function openaiAdsConfigured(env) {
  return env?.OPENAI_ADS_ENABLED === "true" && sealingConfigured(env);
}

/** @param {unknown} ownerEmail */
export const keyContext = (ownerEmail) => `openai-ads-api-key:${String(ownerEmail).toLowerCase()}`;

/** @param {unknown} value */
export function normalizeOpenaiAdsKey(value) {
  const key = String(value || "").trim();
  return /^[A-Za-z0-9_.-]{20,300}$/.test(key) ? key : "";
}

/** @param {string} apiKey @param {OpenaiFetcher} [fetcher] @returns {OpenaiAdsClient} */
export function openaiAdsClient(apiKey, fetcher = safeFetch) {
  /** @param {string} path @param {OpenaiCallOptions} [options] @returns {Promise<any>} OpenAI Ads' JSON answer (vendor JSON) */
  const call = async (path, { method = "GET", params = {}, body } = {}) => {
    const url = new URL(`${API}/${path}`);
    for (const [name, value] of Object.entries(params))
      for (const item of Array.isArray(value) ? value : [value])
        if (item !== undefined && item !== "") url.searchParams.append(name, String(item));
    let response;
    try {
      response = await fetcher(url.toString(), {
        method,
        headers: {
          authorization: `Bearer ${apiKey}`,
          accept: "application/json",
          ...(body ? { "content-type": "application/json" } : {})
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS)
      });
    } catch {
      throw new OpenaiAdsError("OpenAI Ads did not answer. Try again.");
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = payload?.error?.message || payload?.message || `OpenAI Ads answered ${response.status}.`;
      throw new OpenaiAdsError(cleanText(message, 240), {
        status: response.status,
        invalidKey: response.status === 401 || response.status === 403
      });
    }
    return payload;
  };
  return { call };
}

/** @param {OpenaiAdsClient} client @param {string} path @param {Record<string, unknown>} params */
async function allPages(client, path, params) {
  const rows = [];
  let after = "";
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const payload = await client.call(path, { params: { ...params, limit: PAGE_SIZE, ...(after ? { after } : {}) } });
    const items = Array.isArray(payload?.data) ? payload.data : [];
    rows.push(...items);
    after = String(payload?.next_cursor || payload?.last_id || items.at(-1)?.id || "");
    if (!payload?.has_more || !after) break;
  }
  return { data: rows };
}

/** @param {OpenaiAdsClient} client */
export async function fetchOpenaiAdAccount(client) {
  const payload = await client.call("ad_account");
  const account = payload?.ad_account || payload?.data || payload || {};
  return {
    id: cleanText(account.id || "", 64),
    name: cleanText(account.name || "", 120),
    currency: cleanText(account.currency || "USD", 3).toUpperCase(),
    timezone: cleanText(account.timezone || account.time_zone || "UTC", 64),
    status: cleanText(account.status || "", 40)
  };
}

/** @param {string} timezone @param {number} [now] @param {number} [days] */
export function dateRange(timezone, now = Date.now(), days = OPENAI_ADS_DAYS) {
  let today;
  try {
    today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(new Date(now));
  } catch {
    today = new Date(now).toISOString().slice(0, 10);
    timezone = "UTC";
  }
  const start = new Date(`${today}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - days);
  return { type: "date_range", since: start.toISOString().slice(0, 10), until: today, timezone };
}

/** @param {OpenaiAdsClient} client @param {{ now?: number }} [options] */
export async function fetchOpenaiAdsData(client, { now = Date.now() } = {}) {
  const account = await fetchOpenaiAdAccount(client);
  const [campaigns, insights] = await Promise.all([
    allPages(client, "campaigns", {}),
    allPages(client, "ad_account/insights", {
      aggregation_level: "campaign",
      time_granularity: "none",
      "time_ranges[]": JSON.stringify(dateRange(account.timezone, now)),
      "fields[]": ["impressions", "clicks", "spend"],
      "includes[]": "zero_impression_items"
    })
  ]);
  return { account, campaigns: parseCampaignInsights(insights), statuses: parseCampaigns(campaigns) };
}

/** @param {Env} env @param {string} ownerEmail @returns {Promise<OpenaiAdsConnectionRow | null>} */
export async function loadOpenaiAdsConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM openai_ads_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env @param {string} ownerEmail @param {string} apiKey @param {{ id?: string, name?: string }} account */
export async function saveOpenaiAdsConnection(env, ownerEmail, apiKey, account) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, apiKey, keyContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO openai_ads_connections (owner_email, api_key_enc, key_hint, account_id, account_name, status,
      last_error, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO
      UPDATE SET api_key_enc = excluded.api_key_enc, key_hint = excluded.key_hint, account_id = excluded.account_id,
      account_name = excluded.account_name, status = 'active', last_error = NULL, updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, sealed, `…${apiKey.slice(-4)}`, account.id || "", account.name || "", now, now)
    .run();
}

/** @param {Env} env @param {string} ownerEmail */
export async function deleteOpenaiAdsConnection(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM openai_ads_connections WHERE owner_email = ?`).bind(ownerEmail).run();
}

/** @param {Env} env @param {string} ownerEmail @param {string} message */
async function markNeedsNewKey(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE openai_ads_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?
      AND status = 'active'`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

/** @param {Env} env @param {Pick<OpenaiAdsConnectionRow, "owner_email" | "api_key_enc">} connection @param {OpenaiFetcher} [fetcher] @returns {Promise<OpenaiAdsClient>} */
export async function openaiAdsClientFor(env, connection, fetcher = safeFetch) {
  const apiKey = await openSecret(env, connection.api_key_enc, keyContext(connection.owner_email));
  if (!apiKey) {
    await markNeedsNewKey(
      env,
      connection.owner_email,
      "The saved OpenAI Ads key can no longer be read. Paste it again."
    );
    throw new OpenaiAdsError("Paste your OpenAI Ads key again on Sites.", { invalidKey: true });
  }
  const client = openaiAdsClient(apiKey, fetcher);
  return {
    call: async (/** @type {Parameters<OpenaiAdsClient["call"]>} */ ...args) => {
      try {
        return await client.call(...args);
      } catch (error) {
        if (error instanceof OpenaiAdsError && error.invalidKey)
          await markNeedsNewKey(env, connection.owner_email, "OpenAI Ads no longer accepts this key. Paste a new one.");
        throw error;
      }
    }
  };
}

/** @param {Env} env @param {{ owner_email?: unknown, access_mode?: unknown }} job @param {{ fetcher?: OpenaiFetcher, now?: number }} [options] */
export async function openaiAdsAccountForAudit(env, job, { fetcher = safeFetch, now = Date.now() } = {}) {
  const ownerEmail = String(job?.owner_email || "");
  if (!openaiAdsConfigured(env) || !ownerEmail) return null;
  const connection = await loadOpenaiAdsConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return null;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return null;
  try {
    const client = await openaiAdsClientFor(env, connection, fetcher);
    const data = await fetchOpenaiAdsData(client, { now });
    await env.WAITLIST_DB.prepare(`UPDATE openai_ads_connections SET last_used_at = ? WHERE owner_email = ?`)
      .bind(new Date(now).toISOString(), ownerEmail)
      .run();
    return auditOpenaiAdsAccount(data);
  } catch (error) {
    return {
      status: "skipped",
      warnings: [error instanceof OpenaiAdsError ? error.message : "OpenAI Ads could not be read this time."]
    };
  }
}

/** @param {OpenaiAdsClient} client @param {string[]} [campaignIds] */
export async function pauseOpenaiCampaigns(client, campaignIds = []) {
  const outcomes = [];
  for (const id of campaignIds.slice(0, MAX_PAUSES)) {
    try {
      await client.call(`campaigns/${encodeURIComponent(id)}/pause`, { method: "POST", body: {} });
      outcomes.push({ error: "", resourceName: `campaigns/${id}` });
    } catch (error) {
      outcomes.push({
        error: error instanceof OpenaiAdsError ? error.message : "OpenAI Ads refused this change.",
        resourceName: ""
      });
    }
  }
  return outcomes;
}
