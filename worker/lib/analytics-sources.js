import { hostKey } from "../../shared/search-data.js";
import { fetchPublicUrl, isPrivateHostname, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { hasAnyPaidPlan } from "./paid-features.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";

export const ANALYTICS_SOURCES = {
  plausible: {
    label: "Plausible",
    fields: ["siteId", "apiKey", "baseUrl"],
    optional: ["baseUrl"],
    defaultBase: "https://plausible.io"
  },
  matomo: { label: "Matomo", fields: ["baseUrl", "siteId", "token"], optional: [] },
  fathom: { label: "Fathom", fields: ["siteId", "apiKey"], optional: [] }
};

export const SEARCH_ENGINE_SOURCES = [
  "Google",
  "Bing",
  "DuckDuckGo",
  "Yahoo!",
  "Ecosia",
  "Yandex",
  "Baidu",
  "Brave",
  "Startpage",
  "Qwant",
  "Naver",
  "Seznam"
];

const SEARCH_HOSTS = [
  ["Google", /(^|\.)google\.[a-z.]{2,7}$/],
  ["Bing", /(^|\.)bing\.com$/],
  ["DuckDuckGo", /(^|\.)duckduckgo\.com$/],
  ["Yahoo!", /(^|\.)yahoo\.[a-z.]{2,7}$/],
  ["Ecosia", /(^|\.)ecosia\.org$/],
  ["Yandex", /(^|\.)yandex\.[a-z.]{2,7}$/],
  ["Baidu", /(^|\.)baidu\.com$/],
  ["Brave", /^search\.brave\.com$/],
  ["Startpage", /(^|\.)startpage\.com$/],
  ["Qwant", /(^|\.)qwant\.com$/],
  ["Naver", /(^|\.)naver\.com$/],
  ["Seznam", /(^|\.)seznam\.cz$/]
];

const FATHOM_API = "https://api.usefathom.com/v1/aggregations";
const FIXED_HOSTS = new Set(["plausible.io", "api.usefathom.com"]);
const REQUEST_TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 1000;

export class AnalyticsSourceError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = "AnalyticsSourceError";
    this.status = status;
  }
}

const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

export function cleanBaseUrl(value) {
  let url;
  try {
    url = new URL(clean(value, 300));
  } catch {
    return { error: "Enter the address you open it at, like https://analytics.example.com." };
  }
  if (url.protocol !== "https:") return { error: "The address must start with https://." };
  if (url.username || url.password || url.port) return { error: "Leave the user name and port out of the address." };
  if (isPrivateHostname(url.hostname) || !url.hostname.includes("."))
    return { error: "That address is private or local. Use the public address of your analytics." };
  const path = url.pathname.replace(/\/index\.php$/, "").replace(/\/+$/, "");
  return { url: `https://${url.hostname.toLowerCase()}${path}` };
}

export function cleanSourceConfig(provider, input = {}) {
  const spec = ANALYTICS_SOURCES[provider];
  if (!spec) return { error: "Pick Plausible, Matomo or Fathom." };
  const config = Object.fromEntries(spec.fields.map((field) => [field, clean(input?.[field], 500)]));
  const missing = spec.fields.filter((field) => !config[field] && !spec.optional.includes(field));
  if (missing.length) return { error: `Fill in ${missing.join(", ")}.` };
  if (provider === "plausible") {
    const base = cleanBaseUrl(config.baseUrl || spec.defaultBase);
    if (base.error) return base;
    config.baseUrl = base.url;
    config.siteId = config.siteId
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/+$/, "");
    if (!/^[a-z0-9.-]+\.[a-z]{2,}(\/[\w.-]+)?$/.test(config.siteId))
      return { error: "Enter the Plausible site domain, like example.com." };
  }
  if (provider === "matomo") {
    const base = cleanBaseUrl(config.baseUrl);
    if (base.error) return base;
    config.baseUrl = base.url;
    if (!/^\d{1,9}$/.test(config.siteId)) return { error: "Enter the Matomo site ID, a number like 1." };
    if (!/^[a-zA-Z0-9]{16,64}$/.test(config.token))
      return { error: "Paste the Matomo auth token from Personal, Security." };
  }
  if (provider === "fathom" && !/^[A-Z0-9]{4,16}$/i.test(config.siteId))
    return { error: "Enter the Fathom site ID, the letters in its embed code, like ABCDEFG." };
  return { config };
}

export function sourceLabel(provider, config = {}) {
  if (provider === "matomo") return `${new URL(config.baseUrl).hostname} site ${config.siteId}`;
  if (provider === "plausible" && config.baseUrl !== ANALYTICS_SOURCES.plausible.defaultBase)
    return `${config.siteId} on ${new URL(config.baseUrl).hostname}`;
  return config.siteId;
}

function plausibleBody(config, range, dimensions) {
  return JSON.stringify({
    site_id: config.siteId,
    metrics: ["visitors", "visits"],
    date_range: [range.startDate, range.endDate],
    dimensions,
    filters: [["is", "visit:source", SEARCH_ENGINE_SOURCES]]
  });
}

function matomoRequest(config, params) {
  const query = new URLSearchParams({
    module: "API",
    idSite: config.siteId,
    format: "JSON",
    segment: "referrerType==search",
    ...params
  });
  return {
    url: `${config.baseUrl}/index.php?${query}`,
    init: {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ token_auth: config.token }).toString()
    }
  };
}

function fathomRequest(config, range, fieldGrouping, dateGrouping = "") {
  const query = new URLSearchParams({
    entity: "pageview",
    entity_id: config.siteId,
    aggregates: "visits,uniques",
    field_grouping: fieldGrouping,
    date_from: `${range.startDate} 00:00:00`,
    date_to: `${range.endDate} 23:59:59`,
    sort_by: "visits:desc",
    limit: "10000"
  });
  if (dateGrouping) query.set("date_grouping", dateGrouping);
  return {
    url: `${FATHOM_API}?${query}`,
    init: { method: "GET", headers: { authorization: `Bearer ${config.apiKey}`, accept: "application/json" } }
  };
}

export function sourceRequests(provider, config, range) {
  if (provider === "plausible") {
    const post = (dimensions) => ({
      url: `${config.baseUrl}/api/v2/query`,
      init: {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
          accept: "application/json"
        },
        body: plausibleBody(config, range, dimensions)
      }
    });
    return { daily: post(["time:day"]), pages: post(["visit:entry_page"]), engines: post(["visit:source"]) };
  }
  if (provider === "matomo") {
    const span = `${range.startDate},${range.endDate}`;
    return {
      daily: matomoRequest(config, { method: "VisitsSummary.get", period: "day", date: span }),
      pages: matomoRequest(config, {
        method: "Actions.getEntryPageUrls",
        period: "range",
        date: span,
        flat: "1",
        filter_limit: String(PAGE_LIMIT)
      }),
      engines: matomoRequest(config, { method: "Referrers.getSearchEngines", period: "range", date: span })
    };
  }
  return {
    daily: fathomRequest(config, range, "referrer_hostname", "day"),
    pages: fathomRequest(config, range, "pathname,referrer_hostname")
  };
}

const count = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
};

export function searchEngineOf(referrer = "") {
  const host = String(referrer || "")
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/:?#].*$/, "")
    .replace(/^www\./, "");
  return SEARCH_HOSTS.find(([, pattern]) => pattern.test(host))?.[0] || "";
}

function pathOf(value = "") {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text)) {
    try {
      return new URL(text).pathname || "/";
    } catch {
      return "";
    }
  }
  if (text === "index" || text === "/index") return "/";
  return (text.startsWith("/") ? text : `/${text}`).split(/[?#]/)[0];
}

function addTo(map, key, visitors, sessions) {
  if (!key) return;
  const entry = map.get(key) || { visitors: 0, sessions: 0 };
  entry.visitors += visitors;
  entry.sessions += sessions;
  map.set(key, entry);
}

function plausibleRows(payload) {
  return (Array.isArray(payload?.results) ? payload.results : []).map((row) => ({
    key: String(row?.dimensions?.[0] ?? ""),
    visitors: count(row?.metrics?.[0]),
    sessions: count(row?.metrics?.[1])
  }));
}

function matomoRows(payload) {
  if (payload && !Array.isArray(payload) && payload.result === "error") return [];
  return Array.isArray(payload) ? payload : [];
}

function fathomRows(payload) {
  return (Array.isArray(payload) ? payload : []).filter((row) => searchEngineOf(row?.referrer_hostname));
}

export function mapSourceResponses(provider, payloads = {}) {
  const days = new Map();
  const pages = new Map();
  const engines = new Map();
  if (provider === "plausible") {
    for (const row of plausibleRows(payloads.daily)) addTo(days, row.key.slice(0, 10), row.visitors, row.sessions);
    for (const row of plausibleRows(payloads.pages)) addTo(pages, pathOf(row.key), row.visitors, row.sessions);
    for (const row of plausibleRows(payloads.engines)) addTo(engines, row.key, row.visitors, row.sessions);
  } else if (provider === "matomo") {
    const daily = payloads.daily && !Array.isArray(payloads.daily) ? payloads.daily : {};
    for (const [date, row] of Object.entries(daily)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      const visits = count(row?.nb_visits);
      addTo(days, date, count(row?.nb_uniq_visitors) || visits, visits);
    }
    for (const row of matomoRows(payloads.pages)) {
      const visits = count(row?.entry_nb_visits ?? row?.nb_visits);
      addTo(pages, pathOf(row?.url || row?.label), count(row?.entry_nb_uniq_visitors) || visits, visits);
    }
    for (const row of matomoRows(payloads.engines)) {
      const visits = count(row?.nb_visits);
      addTo(engines, String(row?.label || ""), count(row?.nb_uniq_visitors) || visits, visits);
    }
  } else {
    for (const row of fathomRows(payloads.daily)) {
      addTo(days, String(row?.date || "").slice(0, 10), count(row?.uniques), count(row?.visits));
      addTo(engines, searchEngineOf(row.referrer_hostname), count(row?.uniques), count(row?.visits));
    }
    for (const row of fathomRows(payloads.pages))
      addTo(pages, pathOf(row?.pathname), count(row?.uniques), count(row?.visits));
  }
  const daily = [...days]
    .filter(([date]) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .map(([date, value]) => ({ date, ...value }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const ranked = (map, name) =>
    [...map]
      .map(([key, value]) => ({ [name]: key, ...value }))
      .sort((a, b) => b.sessions - a.sessions || b.visitors - a.visitors);
  const totals = daily.reduce(
    (sum, day) => ({ visitors: sum.visitors + day.visitors, sessions: sum.sessions + day.sessions }),
    { visitors: 0, sessions: 0 }
  );
  return {
    provider,
    label: ANALYTICS_SOURCES[provider]?.label || provider,
    daily,
    pages: ranked(pages, "path").slice(0, PAGE_LIMIT),
    engines: ranked(engines, "source").slice(0, 20),
    totals
  };
}

function errorMessage(provider, status, payload) {
  const label = ANALYTICS_SOURCES[provider].label;
  if (status === 401 || status === 403) return `${label} did not accept that key. Check it and try again.`;
  if (status === 404) return `${label} could not find that site. Check the site ID.`;
  const detail = clean(payload?.error || payload?.message || "", 200);
  return detail ? `${label}: ${detail}` : `${label} answered ${status || "with an error"}. Try again.`;
}

function vendorFetch(input, init) {
  // eslint-disable-next-line no-restricted-globals -- plausible.io and api.usefathom.com, or a customer https base checked by cleanBaseUrl and a DNS private-address check in fetchSourceTraffic
  return fetch(input, init);
}

export async function fetchSourceTraffic(provider, config, range, options = {}) {
  const fetcher = options.fetcher || vendorFetch;
  const resolver = options.privateAddressResolver || ((host) => resolvesToPrivateAddress(host, fetcher));
  const requests = sourceRequests(provider, config, range);
  const payloads = {};
  await Promise.all(
    Object.entries(requests).map(async ([key, { url, init }]) => {
      const host = new URL(url).hostname;
      let response;
      try {
        const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
        response = FIXED_HOSTS.has(host)
          ? await fetcher(url, { ...init, signal, redirect: "manual" })
          : (
              await fetchPublicUrl(
                fetcher,
                url,
                { ...init, signal },
                { maxRedirects: 0, privateAddressResolver: resolver }
              )
            ).response;
      } catch (error) {
        throw new AnalyticsSourceError(
          /private|internal|public|redirect/i.test(String(error?.message))
            ? "That address is private, local or redirects elsewhere. Use the public https address of your analytics."
            : `${ANALYTICS_SOURCES[provider].label} did not answer. Try again in a minute.`
        );
      }
      const payload = await response.json().catch(() => null);
      if (response.status >= 300)
        throw new AnalyticsSourceError(errorMessage(provider, response.status, payload), response.status);
      if (provider === "matomo" && payload && !Array.isArray(payload) && payload.result === "error") {
        throw new AnalyticsSourceError(
          /token|access|permission|login/i.test(String(payload.message || ""))
            ? "Matomo did not accept that token for this site. Check it has view access."
            : errorMessage(provider, 400, payload),
          403
        );
      }
      if (payload === null) throw new AnalyticsSourceError(errorMessage(provider, response.status, null));
      payloads[key] = payload;
    })
  );
  return mapSourceResponses(provider, payloads);
}

export const analyticsPagesFromTraffic = (traffic) =>
  (traffic?.pages || []).map((page) => ({ path: page.path, sessions: page.sessions, keyEvents: 0, revenue: 0 }));

const sealContext = (ownerEmail, host) => `analytics-source:${ownerEmail}:${host}`;

export async function listAnalyticsSources(env, ownerEmail) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT target_host, provider, label, created_at FROM analytics_sources WHERE owner_email = ? ORDER BY target_host
      LIMIT 200`
  )
    .bind(ownerEmail)
    .all();
  return (rows.results || []).map((row) => ({
    host: row.target_host,
    provider: row.provider,
    providerLabel: ANALYTICS_SOURCES[row.provider]?.label || row.provider,
    label: row.label,
    connectedAt: row.created_at
  }));
}

export async function saveAnalyticsSource(env, ownerEmail, host, provider, config) {
  const key = hostKey(host);
  const label = sourceLabel(provider, config);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO analytics_sources (owner_email, target_host, provider, config_sealed, label, created_at) VALUES (?, ?,
      ?, ?, ?, ?) ON CONFLICT(owner_email, target_host) DO UPDATE SET provider = excluded.provider, config_sealed =
      excluded.config_sealed, label = excluded.label, created_at = excluded.created_at`
  )
    .bind(
      ownerEmail,
      key,
      provider,
      await sealJson(env, config, sealContext(ownerEmail, key)),
      label,
      new Date().toISOString()
    )
    .run();
  return { host: key, provider, providerLabel: ANALYTICS_SOURCES[provider].label, label };
}

export async function deleteAnalyticsSource(env, ownerEmail, host) {
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM analytics_sources WHERE owner_email = ? AND target_host = ?`
  )
    .bind(ownerEmail, hostKey(host))
    .run();
  return result.meta?.changes || 0;
}

export async function trafficSourceForAudit(env, { ownerEmail, host, accessMode, range }, options = {}) {
  if (!ownerEmail || !secretBoxConfigured(env)) return null;
  const key = hostKey(host);
  const row = await env.WAITLIST_DB.prepare(
    `SELECT provider, config_sealed FROM analytics_sources WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(ownerEmail, key)
    .first();
  if (!row || !ANALYTICS_SOURCES[row.provider]) return null;
  if (!(await hasAnyPaidPlan(env, ownerEmail, { accessMode }))) return null;
  const label = ANALYTICS_SOURCES[row.provider].label;
  let config;
  try {
    config = await openJson(env, row.config_sealed, sealContext(ownerEmail, key));
  } catch {
    return {
      provider: row.provider,
      label,
      traffic: null,
      warning: `Reconnect ${label} on the Sites page. Its saved key can't be read.`
    };
  }
  try {
    return { provider: row.provider, label, traffic: await fetchSourceTraffic(row.provider, config, range, options) };
  } catch (error) {
    const message = error instanceof AnalyticsSourceError ? error.message : `${label} did not answer.`;
    return { provider: row.provider, label, traffic: null, warning: `${label} data could not be read: ${message}` };
  }
}
