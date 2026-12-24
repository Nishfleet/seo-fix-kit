import { bingDailyRows, buildBingOrganic, BING_WINDOW_DAYS } from "../../shared/bing-organic.js";
import { jobScope, paidDataCovers } from "./spend-budget.js";
import { pickSearchConsoleSite } from "../../shared/search-data.js";
import { runBounded } from "./bounded.js";
import { openSecret, sealingConfigured, sealSecret } from "./google.js";
import { loadSearchHistory, saveSearchHistory } from "./search-history.js";
import { cleanText } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";

const BING_API = "https://ssl.bing.com/webmaster/api.svc/json";
const REQUEST_TIMEOUT_MS = 12_000;
const BING_MAX_TARGET_PAGES = 10;
const BING_MAX_BACKLINK_ROWS = 100;
const BING_CONCURRENCY = 4;

export class BingApiError extends Error {
  constructor(message, { status = 0, invalidKey = false } = {}) {
    super(message);
    this.name = "BingApiError";
    this.status = status;
    this.invalidKey = invalidKey;
  }
}

export function bingConfigured(env) {
  return sealingConfigured(env);
}

export const bingKeyContext = (ownerEmail) => `bing-webmaster-api-key:${ownerEmail.toLowerCase()}`;

export function normalizeBingApiKey(value) {
  const key = String(value ?? "").trim();
  return /^[A-Za-z0-9_-]{16,128}$/.test(key) ? key : "";
}

export async function bingGet(method, params, apiKey) {
  const url = new URL(`${BING_API}/${method}`);
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, String(value));
  url.searchParams.set("apikey", apiKey);
  let response;
  try {
    response = await safeFetch(url.href, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new BingApiError("Bing Webmaster Tools did not answer. Try again later.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = cleanText(payload?.Message || payload?.message || "", 200);
    const invalidKey = response.status === 401 || response.status === 403 || /\bInvalidApiKey\b/.test(message);
    throw new BingApiError(
      invalidKey
        ? "Bing Webmaster Tools rejected the saved API key. Paste a new one on the Sites page."
        : `Bing Webmaster Tools returned an error${message ? `: ${message}` : "."}`,
      { status: response.status, invalidKey }
    );
  }
  return payload?.d ?? null;
}

export async function bingPost(method, body, apiKey) {
  const url = new URL(`${BING_API}/${method}`);
  url.searchParams.set("apikey", apiKey);
  let response;
  try {
    response = await safeFetch(url.href, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", accept: "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch {
    throw new BingApiError("Bing Webmaster Tools did not answer. Try again later.");
  }
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = cleanText(payload?.Message || payload?.message || "", 200);
    const invalidKey = response.status === 401 || response.status === 403;
    throw new BingApiError(
      invalidKey
        ? "Bing Webmaster Tools rejected the saved API key. Paste a new one on the Sites page."
        : `Bing Webmaster Tools returned an error${message ? `: ${message}` : "."}`,
      { status: response.status, invalidKey }
    );
  }
  return payload?.d ?? null;
}

export async function openBingKey(env, ownerEmail) {
  const connection = await loadBingConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return { connection, apiKey: "" };
  const apiKey = await openSecret(env, connection.api_key_enc, bingKeyContext(ownerEmail));
  return { connection, apiKey: apiKey || "" };
}

export async function listBingSites(apiKey) {
  const sites = await bingGet("GetUserSites", {}, apiKey);
  return (Array.isArray(sites) ? sites : [])
    .map((site) => ({ siteUrl: String(site?.Url || ""), verified: site?.IsVerified !== false }))
    .filter((site) => site.siteUrl);
}

export const pickBingSite = (sites, host) =>
  pickSearchConsoleSite(
    sites.map((site) => ({
      siteUrl: site.siteUrl,
      permissionLevel: site.verified ? "siteOwner" : "siteUnverifiedUser"
    })),
    host
  );

function topLinkedPages(linkCounts) {
  const seen = new Set();
  return (Array.isArray(linkCounts?.Links) ? linkCounts.Links : [])
    .map((item) => ({ url: String(item?.Url || "").trim(), count: Number(item?.Count) || 0 }))
    .filter((item) => /^https?:\/\//i.test(item.url) && item.count > 0)
    .sort((a, b) => b.count - a.count || a.url.localeCompare(b.url))
    .filter((item) => (seen.has(item.url) ? false : (seen.add(item.url), true)))
    .slice(0, BING_MAX_TARGET_PAGES)
    .map((item) => item.url);
}

function bingBacklinkRows(perTarget) {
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
  for (let index = 0; rows.length < BING_MAX_BACKLINK_ROWS; index += 1) {
    let any = false;
    for (const queue of queues) {
      if (index >= queue.length) continue;
      any = true;
      const row = queue[index];
      const key = `${row.sourceUrl}|${row.targetUrl}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
      if (rows.length >= BING_MAX_BACKLINK_ROWS) break;
    }
    if (!any) break;
  }
  return rows;
}

export async function loadBingConnection(env, ownerEmail) {
  return env.WAITLIST_DB.prepare(`SELECT * FROM bing_webmaster_connections WHERE owner_email = ? LIMIT 1`)
    .bind(ownerEmail)
    .first();
}

export async function saveBingConnection(env, ownerEmail, apiKey) {
  const now = new Date().toISOString();
  const sealed = await sealSecret(env, apiKey, bingKeyContext(ownerEmail));
  await env.WAITLIST_DB.prepare(
    `INSERT INTO bing_webmaster_connections (owner_email, api_key_enc, key_hint, status, last_error, created_at,
      updated_at) VALUES (?, ?, ?, 'active', NULL, ?, ?) ON CONFLICT(owner_email) DO UPDATE SET api_key_enc =
      excluded.api_key_enc, key_hint = excluded.key_hint, status = 'active', last_error = NULL, updated_at =
      excluded.updated_at`
  )
    .bind(ownerEmail, sealed, apiKey.length > 4 ? `…${apiKey.slice(-4)}` : "", now, now)
    .run();
}

export async function deleteBingConnection(env, ownerEmail) {
  await deleteBingOrganicCache(env, ownerEmail);
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`DELETE FROM bing_search_history WHERE owner_email = ?`).bind(ownerEmail),
    env.WAITLIST_DB.prepare(`DELETE FROM bing_webmaster_connections WHERE owner_email = ?`).bind(ownerEmail)
  ]);
}

export async function markNeedsNewKey(env, ownerEmail, message) {
  await env.WAITLIST_DB.prepare(
    `UPDATE bing_webmaster_connections SET status = 'needs_reconnect', last_error = ?, updated_at = ? WHERE owner_email = ?
      AND status = 'active'`
  )
    .bind(cleanText(message, 240), new Date().toISOString(), ownerEmail)
    .run();
}

export async function bingBacklinksForAudit(env, job) {
  const none = { rows: [], siteUrl: "", warnings: [] };
  const ownerEmail = String(job.owner_email || "");
  if (!bingConfigured(env) || !ownerEmail) return none;
  const connection = await loadBingConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return none;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return none;
  let host;
  try {
    host = new URL(String(job.target_url)).hostname;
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
    const siteUrl = pickBingSite(await listBingSites(apiKey), host);
    if (!siteUrl) {
      return {
        ...none,
        warnings: [`${host} is not a verified site in your Bing Webmaster Tools account, so no backlinks were pulled.`]
      };
    }
    const targets = topLinkedPages(await bingGet("GetLinkCounts", { siteUrl, page: 0 }, apiKey));
    const perTarget = await runBounded(targets, BING_CONCURRENCY, async (targetUrl) => ({
      targetUrl,
      details: await bingGet("GetUrlLinks", { siteUrl, link: targetUrl, page: 0 }, apiKey).catch((error) => {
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
    return { ...none, warnings: [cleanText(error?.message || "Bing Webmaster backlinks could not be read.", 240)] };
  }
}

const BING_MAX_SUBMIT_URLS = 10;

export function fixedPageUrls(report = {}, host = "") {
  const fixed = report?.reportDelta?.status === "ready" ? report.reportDelta.fixedIssues || [] : [];
  const urls = [];
  for (const issue of fixed) {
    try {
      const url = new URL(String(issue.pageUrl || ""));
      if (!/^https?:$/.test(url.protocol) || url.hostname.replace(/^www\./, "") !== String(host).replace(/^www\./, ""))
        continue;
      url.hash = "";
      if (!urls.includes(url.href)) urls.push(url.href);
    } catch {
      continue;
    }
    if (urls.length >= BING_MAX_SUBMIT_URLS) break;
  }
  return urls;
}

export async function submitFixedPagesToBing(env, job, report) {
  let host;
  try {
    host = new URL(String(job?.target_url)).hostname;
  } catch {
    return { submitted: 0 };
  }
  return submitUrlsToBing(env, String(job?.owner_email || ""), job?.access_mode, host, fixedPageUrls(report, host));
}

export async function submitUrlsToBing(env, ownerEmail, accessMode, host, urlList) {
  if (!bingConfigured(env) || !ownerEmail || !host || !urlList?.length) return { submitted: 0 };
  const connection = await loadBingConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return { submitted: 0, reason: "not-connected" };
  if (!(await paidDataCovers(env, ownerEmail, { accessMode }, { host }))) return { submitted: 0 };
  const apiKey = await openSecret(env, connection.api_key_enc, bingKeyContext(ownerEmail));
  if (!apiKey) return { submitted: 0 };
  try {
    const siteUrl = pickBingSite(await listBingSites(apiKey), host);
    if (!siteUrl) return { submitted: 0, reason: "site-not-verified" };
    const url = new URL(`${BING_API}/SubmitUrlBatch`);
    url.searchParams.set("apikey", apiKey);
    const response = await safeFetch(url.href, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8", accept: "application/json" },
      body: JSON.stringify({ siteUrl, urlList }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
    if (response.status === 401 || response.status === 403) {
      await markNeedsNewKey(
        env,
        ownerEmail,
        "Bing Webmaster Tools rejected the saved API key. Paste a new one on the Sites page."
      );
      return { submitted: 0 };
    }
    return { submitted: response.ok ? urlList.length : 0 };
  } catch (error) {
    console.error("Bing URL submission failed", error);
    return { submitted: 0 };
  }
}

const BING_ORGANIC_CACHE_MS = 6 * 60 * 60 * 1000;
const BING_HISTORY_TABLE = { table: "bing_search_history" };

const BING_ORGANIC_PREFIX = "bing-organic/";
const BING_ORGANIC_KEEP_MS = 2 * 24 * 60 * 60 * 1000;
const BING_ORGANIC_PRUNE_PAGES = 5;

async function sha256HexOf(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function bingOrganicOwnerPrefix(ownerEmail) {
  return `${BING_ORGANIC_PREFIX}${await sha256HexOf(`owner|${ownerEmail}`)}/`;
}

export async function bingOrganicCacheKey(ownerEmail, siteUrl) {
  return `${await bingOrganicOwnerPrefix(ownerEmail)}${await sha256HexOf(`${ownerEmail}|${siteUrl}`)}.json`;
}

async function deleteListed(env, prefix, keep = () => false, maxPages = Infinity) {
  if (!env.REPORTS?.list) return 0;
  let cursor;
  let deleted = 0;
  for (let page = 0; page < maxPages; page += 1) {
    const listed = await env.REPORTS.list({ prefix, cursor });
    const keys = (listed.objects || []).filter((object) => !keep(object)).map((object) => object.key);
    if (keys.length) await env.REPORTS.delete(keys);
    deleted += keys.length;
    if (!listed.truncated) break;
    cursor = listed.cursor;
  }
  return deleted;
}

export async function deleteBingOrganicCache(env, ownerEmail) {
  return deleteListed(env, await bingOrganicOwnerPrefix(ownerEmail));
}

export async function pruneBingOrganicCache(env, now = Date.now()) {
  return deleteListed(
    env,
    BING_ORGANIC_PREFIX,
    (object) => now - new Date(object.uploaded).getTime() < BING_ORGANIC_KEEP_MS,
    BING_ORGANIC_PRUNE_PAGES
  );
}

async function readBingOrganicCache(env, key, now) {
  if (!env.REPORTS) return null;
  const object = await env.REPORTS.get(key).catch(() => null);
  const cached = object ? await object.json().catch(() => null) : null;
  return cached?.status === "ready" && now - Date.parse(cached.checkedAt) < BING_ORGANIC_CACHE_MS ? cached : null;
}

export async function fetchBingOrganic(apiKey, siteUrl, fetchMethod = bingGet) {
  const read = (method) =>
    fetchMethod(method, { siteUrl }, apiKey).catch((error) => {
      if (error instanceof BingApiError && error.invalidKey) throw error;
      return null;
    });
  const [traffic, queries, pages, crawlStats, crawlIssues] = await Promise.all([
    read("GetRankAndTrafficStats"),
    read("GetQueryStats"),
    read("GetPageStats"),
    read("GetCrawlStats"),
    read("GetCrawlIssues")
  ]);
  return { traffic, queries, pages, crawlStats, crawlIssues };
}

export async function bingOrganicForAudit(env, job, { now = Date.now(), fetchMethod = bingGet } = {}) {
  const none = { bingOrganic: null, warnings: [] };
  const ownerEmail = String(job?.owner_email || "");
  if (!bingConfigured(env) || !ownerEmail) return none;
  const connection = await loadBingConnection(env, ownerEmail);
  if (!connection || connection.status !== "active") return none;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode: job.access_mode }, jobScope(job)))) return none;
  let host;
  try {
    host = new URL(String(job.target_url)).hostname;
  } catch {
    return none;
  }
  const apiKey = await openSecret(env, connection.api_key_enc, bingKeyContext(ownerEmail));
  if (!apiKey) return none;
  try {
    const sites = await fetchMethod("GetUserSites", {}, apiKey);
    const siteUrl = pickBingSite(
      (Array.isArray(sites) ? sites : [])
        .map((site) => ({ siteUrl: String(site?.Url || ""), verified: site?.IsVerified !== false }))
        .filter((site) => site.siteUrl),
      host
    );
    if (!siteUrl) return none;
    const cacheKey = await bingOrganicCacheKey(ownerEmail, siteUrl);
    const cached = await readBingOrganicCache(env, cacheKey, now);
    if (cached) return { bingOrganic: cached, warnings: [] };
    const raw = await fetchBingOrganic(apiKey, siteUrl, fetchMethod);
    const stored = await loadSearchHistory(env, ownerEmail, siteUrl, BING_HISTORY_TABLE).catch(() => []);
    const allDaily = bingDailyRows(raw.traffic);
    const history = allDaily.length
      ? await saveSearchHistory(
          env,
          ownerEmail,
          siteUrl,
          stored,
          allDaily,
          { daily: { startDate: allDaily[0].day, endDate: allDaily.at(-1).day } },
          BING_HISTORY_TABLE
        )
      : stored;
    const bingOrganic = buildBingOrganic({
      siteUrl,
      ...raw,
      history,
      windowDays: BING_WINDOW_DAYS,
      checkedAt: new Date(now).toISOString()
    });
    if (bingOrganic.status !== "ready") return none;
    if (env.REPORTS) {
      await env.REPORTS.put(cacheKey, JSON.stringify(bingOrganic), {
        httpMetadata: { contentType: "application/json" }
      }).catch(() => {});
    }
    return { bingOrganic, warnings: [] };
  } catch (error) {
    if (error instanceof BingApiError && error.invalidKey) {
      await markNeedsNewKey(env, ownerEmail, error.message).catch(() => {});
    }
    return { ...none, warnings: [cleanText(error?.message || "Bing Webmaster data could not be read.", 240)] };
  }
}
