import { pickSearchConsoleSite } from "../../shared/search-data.js";
import { runBounded } from "./bounded.js";
import { openSecret, sealingConfigured, sealSecret } from "./google.js";
import { hasPaidFixPack } from "./paid-features.js";
import { cleanText } from "./text.js";

const BING_API = "https://ssl.bing.com/webmaster/api.svc/json";
const REQUEST_TIMEOUT_MS = 12_000;
export const BING_MAX_TARGET_PAGES = 10;
export const BING_MAX_BACKLINK_ROWS = 100;
const BING_CONCURRENCY = 4;

export class BingApiError extends Error {
  /** @param {string} message
   * @param {{ status?: number, invalidKey?: boolean }} [details]
   */
  constructor(message, { status = 0, invalidKey = false } = {}) {
    super(message);
    this.name = "BingApiError";
    this.status = status;
    this.invalidKey = invalidKey;
  }
}

/** @param {Partial<Env>} env */
export function bingConfigured(env) {
  return sealingConfigured(env);
}

/** @param {string} ownerEmail */
export function bingKeyContext(ownerEmail) {
  return `bing-webmaster-api-key:${String(ownerEmail || "").toLowerCase()}`;
}

/** @param {unknown} value */
export function normalizeBingApiKey(value) {
  const key = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{16,128}$/.test(key) ? key : "";
}

/** @param {string} key */
export function bingKeyHint(key) {
  return key.length > 4 ? `…${key.slice(-4)}` : "";
}

/** @param {string} method
 * @param {Record<string, string | number>} params
 * @param {string} apiKey
 * @param {typeof fetch} [fetcher]
 */
async function bingGet(method, params, apiKey, fetcher) {
  // eslint-disable-next-line no-restricted-globals -- fixed vendor host only: ssl.bing.com
  const request = fetcher || fetch;
  const url = new URL(`${BING_API}/${method}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  url.searchParams.set("apikey", apiKey);
  let response;
  try {
    response = await request(url.href, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new BingApiError("Bing Webmaster Tools did not answer. Try again later.");
  }
  /** @type {any} */
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = cleanText(payload?.Message || payload?.message || "", 200);
    const invalidKey =
      response.status === 401 || response.status === 403 || /api ?key|not authori[sz]ed|unauthori[sz]ed/i.test(message);
    throw new BingApiError(
      invalidKey
        ? "Bing Webmaster Tools rejected the saved API key. Paste a new one on the Sites page."
        : `Bing Webmaster Tools returned an error${message ? `: ${message}` : "."}`,
      { status: response.status, invalidKey }
    );
  }
  return payload?.d ?? null;
}

/** @param {string} apiKey
 * @param {typeof fetch} [fetcher]
 * @returns {Promise<{ siteUrl: string, verified: boolean }[]>}
 */
export async function listBingSites(apiKey, fetcher) {
  const sites = await bingGet("GetUserSites", {}, apiKey, fetcher);
  return (Array.isArray(sites) ? sites : [])
    .map((site) => ({ siteUrl: String(site?.Url || ""), verified: site?.IsVerified !== false }))
    .filter((site) => site.siteUrl);
}

/** @param {{ siteUrl: string, verified: boolean }[]} sites
 * @param {string} host
 */
export function pickBingSite(sites, host) {
  return pickSearchConsoleSite(
    sites.map((site) => ({
      siteUrl: site.siteUrl,
      permissionLevel: site.verified ? "siteOwner" : "siteUnverifiedUser"
    })),
    host
  );
}

/** @param {any} linkCounts
 * @param {number} [limit]
 * @returns {string[]}
 */
export function topLinkedPages(linkCounts, limit = BING_MAX_TARGET_PAGES) {
  const seen = new Set();
  return (Array.isArray(linkCounts?.Links) ? linkCounts.Links : [])
    .map((item) => ({ url: String(item?.Url || "").trim(), count: Number(item?.Count) || 0 }))
    .filter((item) => /^https?:\/\//i.test(item.url) && item.count > 0)
    .sort((a, b) => b.count - a.count || a.url.localeCompare(b.url))
    .filter((item) => (seen.has(item.url) ? false : (seen.add(item.url), true)))
    .slice(0, limit)
    .map((item) => item.url);
}

/** @param {{ targetUrl: string, details: any }[]} perTarget
 * @param {number} [limit]
 */
export function bingBacklinkRows(perTarget, limit = BING_MAX_BACKLINK_ROWS) {
  const queues = perTarget.map(({ targetUrl, details }) =>
    (Array.isArray(details?.Details) ? details.Details : [])
      .map((link) => ({
        sourceUrl: String(link?.Url || "").trim(),
        targetUrl,
        anchorText: cleanText(link?.AnchorText || "", 160)
      }))
      .filter((row) => /^https?:\/\//i.test(row.sourceUrl))
  );
  const rows = [];
  const seen = new Set();
  for (let index = 0; rows.length < limit; index += 1) {
    let any = false;
    for (const queue of queues) {
      if (index >= queue.length) continue;
      any = true;
      const row = queue[index];
      const key = `${row.sourceUrl}|${row.targetUrl}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
      if (rows.length >= limit) break;
    }
    if (!any) break;
  }
  return rows;
}

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function loadBingConnection(env, ownerEmail) {
  if (!env.WAITLIST_DB || !ownerEmail) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM bing_webmaster_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} apiKey
 */
export async function saveBingConnection(env, ownerEmail, apiKey) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, apiKey, bingKeyContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO bing_webmaster_connections
       (owner_email, api_key_enc, key_hint, status, last_error, created_at, updated_at)
     VALUES (?, ?, ?, 'active', NULL, ?, ?)
     ON CONFLICT(owner_email) DO UPDATE SET
       api_key_enc = excluded.api_key_enc,
       key_hint = excluded.key_hint,
       status = 'active',
       last_error = NULL,
       updated_at = excluded.updated_at`
  )
    .bind(ownerEmail, sealed, bingKeyHint(apiKey), now, now)
    .run();
}

/** @param {Env} env
 * @param {string} ownerEmail
 */
export async function deleteBingConnection(env, ownerEmail) {
  await env.WAITLIST_DB.prepare(`DELETE FROM bing_webmaster_connections WHERE owner_email = ?`).bind(ownerEmail).run();
}

/** @param {Env} env
 * @param {string} ownerEmail
 * @param {string} message
 */
async function markNeedsNewKey(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE bing_webmaster_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

/** @param {Env} env
 * @param {{ owner_email?: string, access_mode?: string, target_url?: string }} job
 * @param {{ fetcher?: typeof fetch }} [options]
 * @returns {Promise<{ rows: { sourceUrl: string, targetUrl: string, anchorText: string }[], siteUrl: string, warnings: string[] }>}
 */
export async function bingBacklinksForAudit(env, job, { fetcher } = {}) {
  const none = { rows: [], siteUrl: "", warnings: [] };
  const ownerEmail = String(job?.owner_email || "");
  if (!bingConfigured(env) || !ownerEmail) return none;
  const connection = await loadBingConnection(env, ownerEmail).catch(() => null);
  if (!connection || connection.status !== "active") return none;
  if (!(await hasPaidFixPack(env, ownerEmail, { accessMode: job.access_mode }))) return none;
  let host;
  try {
    host = new URL(String(job.target_url || "")).hostname;
  } catch {
    return none;
  }
  const apiKey = await openSecret(env, connection.api_key_enc, bingKeyContext(ownerEmail));
  if (!apiKey) {
    const message = "The saved Bing Webmaster API key can no longer be read. Paste it again on the Sites page.";
    await markNeedsNewKey(env, ownerEmail, message).catch(() => {});
    return { ...none, warnings: [message] };
  }
  try {
    const siteUrl = pickBingSite(await listBingSites(apiKey, fetcher), host);
    if (!siteUrl) {
      return {
        ...none,
        warnings: [`${host} is not a verified site in your Bing Webmaster Tools account, so no backlinks were pulled.`]
      };
    }
    const targets = topLinkedPages(await bingGet("GetLinkCounts", { siteUrl, page: 0 }, apiKey, fetcher));
    const perTarget = await runBounded(targets, BING_CONCURRENCY, async (targetUrl) => ({
      targetUrl,
      details: await bingGet("GetUrlLinks", { siteUrl, link: targetUrl, page: 0 }, apiKey, fetcher).catch((error) => {
        if (error instanceof BingApiError && error.invalidKey) throw error;
        return null;
      })
    }));
    await env.WAITLIST_DB.prepare(`UPDATE bing_webmaster_connections SET last_used_at = ? WHERE owner_email = ?`)
      .bind(new Date().toISOString(), ownerEmail)
      .run()
      .catch(() => {});
    return { rows: bingBacklinkRows(perTarget), siteUrl, warnings: [] };
  } catch (error) {
    if (error instanceof BingApiError && error.invalidKey) {
      await markNeedsNewKey(env, ownerEmail, error.message).catch(() => {});
    }
    return {
      ...none,
      warnings: [cleanText(error?.message || "Bing Webmaster backlinks could not be read.", 240)]
    };
  }
}
