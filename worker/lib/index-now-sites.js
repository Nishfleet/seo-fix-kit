import {
  INDEX_NOW_KEY_ISSUE,
  INDEX_NOW_SITE_ENDPOINT,
  indexNowKeyMatches,
  siteIndexNowKeyUrl,
  siteIndexNowPayload
} from "../../shared/index-now.js";
import { customerSiteRequest } from "./fix-connections.js";
import { hmacSha256Hex } from "./secret-box.js";
import { safeFetch } from "../../shared/url-safety.js";

const PING_TIMEOUT_MS = 8000;

/** @typedef {(url: string, init?: RequestInit) => Promise<Response>} IndexNowFetcher */
/** @typedef {{ siteRequest?: typeof customerSiteRequest }} SiteRequestOptions */

/** @type {IndexNowFetcher} */
function indexNowFetch(url, init) {
  if (url !== INDEX_NOW_SITE_ENDPOINT) return Promise.reject(new Error(`Refusing to call ${url}.`));
  return safeFetch(url, { ...init, redirect: "manual" });
}

/** @param {Partial<Env>} env @param {unknown} siteHost */
export async function indexNowKeyFor(env, siteHost) {
  const secret = env.INDEX_NOW_SITE_SECRET || env.FIX_APPLY_ENCRYPTION_KEY;
  if (!secret || !siteHost) return "";
  return (await hmacSha256Hex(secret, `indexnow:${String(siteHost).toLowerCase()}`)).slice(0, 32);
}

/** @param {Partial<Env>} env @param {string} origin @param {unknown} siteHost @param {SiteRequestOptions} [options] */
export async function indexNowStatus(env, origin, siteHost, { siteRequest = customerSiteRequest } = {}) {
  const key = await indexNowKeyFor(env, siteHost);
  if (!key) return { key: "", live: false, state: "off" };
  try {
    const response = await siteRequest(
      siteIndexNowKeyUrl(origin, key),
      { headers: { accept: "text/plain", "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)" } },
      { followRedirects: true }
    );
    const body = response.ok ? (await response.text()).slice(0, 512) : "";
    if (indexNowKeyMatches(body, key)) return { key, live: true, state: "live" };
    return { key, live: false, state: response.ok ? "mismatch" : "missing" };
  } catch {
    return { key, live: false, state: "missing" };
  }
}

/** @param {Partial<Env>} env @param {{ origin?: string, url?: string }} report @param {unknown} siteHost @param {SiteRequestOptions} [options] */
export async function indexNowOps(env, report, siteHost, options) {
  const origin = report.origin || report.url;
  if (!origin) return [];
  const status = await indexNowStatus(env, origin, siteHost, options);
  if (!status.key || status.live) return [];
  return [
    {
      pageUrl: new URL("/robots.txt", origin).href,
      key: "indexNowKey",
      value: status.key,
      issueIds: [INDEX_NOW_KEY_ISSUE]
    }
  ];
}

/** @param {Partial<Env>} env @param {{ origin: string, siteHost: unknown, urls: string[] }} ping @param {SiteRequestOptions & { fetcher?: IndexNowFetcher }} [options] */
export async function pingIndexNow(
  env,
  { origin, siteHost, urls },
  { siteRequest = customerSiteRequest, fetcher = indexNowFetch } = {}
) {
  const status = await indexNowStatus(env, origin, siteHost, { siteRequest });
  if (!status.live) return { sent: 0, state: status.state };
  const payload = siteIndexNowPayload(origin, status.key, urls);
  if (!payload.urlList.length) return { sent: 0, state: "live" };
  try {
    const response = await fetcher(INDEX_NOW_SITE_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(PING_TIMEOUT_MS)
    });
    return { sent: response.ok ? payload.urlList.length : 0, state: "live", status: response.status };
  } catch {
    return { sent: 0, state: "live", status: 0 };
  }
}
