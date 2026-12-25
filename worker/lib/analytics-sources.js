import { clearConnectionBroken, markConnectionBroken } from "./connection-alerts.js";
import { aiAssistantOf } from "../../shared/ai-assistants.js";
import { paidDataCovers } from "./spend-budget.js";
import { hostKey } from "../../shared/search-data.js";
import { fetchPublicUrl, isPrivateHostname, resolvesToPrivateAddress, safeFetch } from "../../shared/url-safety.js";
import { openJson, sealJson, secretBoxConfigured } from "./secret-box.js";

/** @param {Parameters<typeof aiAssistantOf>[0]} value @returns {string} the assistant name, or "" */
const assistantOf = (value) => String(aiAssistantOf(value) || "");

/** @typedef {{ label: string, fields: string[], optional: string[], defaultBase?: string }} SourceSpec */
/** @typedef {Record<string, string>} SourceConfig A source's saved settings, each a cleaned string */
/** @typedef {{ startDate: string, endDate: string }} DateRange Days as YYYY-MM-DD, both included */
/** @typedef {{ url: string, init: RequestInit }} SourceRequest */
/** @typedef {"Enter the address you open it at, like https://analytics.example.com." | "The address must start with https://." | "Leave the user name and port out of the address." | "That address is private or local. Use the public address of your analytics."} BaseUrlError */
/** @typedef {{ visitors: number, sessions: number }} VisitCount */
/** @typedef {(input: string | URL, init?: RequestInit) => Promise<Response>} SourceFetcher */

/** @type {Record<string, SourceSpec>} */
export const ANALYTICS_SOURCES = {
  plausible: {
    label: "Plausible",
    fields: ["siteId", "apiKey", "baseUrl"],
    optional: ["baseUrl"],
    defaultBase: "https://plausible.io"
  },
  matomo: { label: "Matomo", fields: ["baseUrl", "siteId", "token"], optional: [] },
  fathom: { label: "Fathom", fields: ["siteId", "apiKey"], optional: [] },
  posthog: {
    label: "PostHog",
    fields: ["projectId", "apiKey", "baseUrl"],
    optional: ["baseUrl"],
    defaultBase: "https://us.posthog.com"
  },
  umami: {
    label: "Umami",
    fields: ["websiteId", "apiKey", "baseUrl"],
    optional: ["baseUrl"],
    defaultBase: "https://api.umami.is/v1"
  }
};

export const SOURCE_NAMES = "Plausible, Matomo, Fathom, PostHog or Umami";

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

/** @type {[string, RegExp][]} */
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
const FIXED_HOSTS = new Set(["plausible.io", "api.usefathom.com", "us.posthog.com", "eu.posthog.com", "api.umami.is"]);
const UMAMI_DRILL_DOWN = 3;
const REQUEST_TIMEOUT_MS = 15_000;
const PAGE_LIMIT = 1000;

export class AnalyticsSourceError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 0) {
    super(message);
    this.name = "AnalyticsSourceError";
    this.status = status;
  }
}

/** @param {unknown} value @param {number} [max] */
const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

/** @param {unknown} value @returns {{ error: BaseUrlError, url?: undefined } | { url: string, error?: undefined }} */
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

/** @param {string} provider @param {Record<string, unknown> | null | undefined} [input] */
export function cleanSourceConfig(provider, input = {}) {
  const spec = ANALYTICS_SOURCES[provider];
  if (!spec) return { error: `Pick ${SOURCE_NAMES}.` };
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
  if (provider === "posthog") {
    const base = cleanBaseUrl(config.baseUrl || spec.defaultBase);
    if (base.error) return base;
    config.baseUrl = base.url.replace(/^https:\/\/(us|eu)\.i\.posthog\.com/, "https://$1.posthog.com");
    if (!/^\d{1,12}$/.test(config.projectId))
      return { error: "Enter the PostHog project ID, the number in your project's address." };
    if (!/^phx_[A-Za-z0-9]{20,80}$/.test(config.apiKey))
      return { error: "Paste a PostHog personal API key (it starts with phx_) with Query read access." };
  }
  if (provider === "umami") {
    const base = cleanBaseUrl(config.baseUrl || spec.defaultBase);
    if (base.error) return base;
    config.baseUrl = base.url;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(config.websiteId))
      return { error: "Enter the Umami website ID, the long ID under Settings, Websites, Edit." };
    if (config.apiKey.length < 16) return { error: "Paste the Umami API key, or a token for a self-hosted Umami." };
  }
  return { config };
}

/** @param {string} provider @param {SourceConfig} [config] */
export function sourceLabel(provider, config = {}) {
  if (provider === "matomo") return `${new URL(config.baseUrl).hostname} site ${config.siteId}`;
  if (provider === "posthog") return `project ${config.projectId} on ${new URL(config.baseUrl).hostname}`;
  if (provider === "umami")
    return config.baseUrl === ANALYTICS_SOURCES.umami.defaultBase
      ? `website ${config.websiteId.slice(0, 8)}`
      : `website ${config.websiteId.slice(0, 8)} on ${new URL(config.baseUrl).hostname}`;
  if (provider === "plausible" && config.baseUrl !== ANALYTICS_SOURCES.plausible.defaultBase)
    return `${config.siteId} on ${new URL(config.baseUrl).hostname}`;
  return config.siteId;
}

/** @param {SourceConfig} config @param {DateRange} range @param {string[]} dimensions @param {{ search?: boolean }} [options] */
function plausibleBody(config, range, dimensions, { search = true } = {}) {
  return JSON.stringify({
    site_id: config.siteId,
    metrics: ["visitors", "visits"],
    date_range: [range.startDate, range.endDate],
    dimensions,
    ...(search ? { filters: [["is", "visit:source", SEARCH_ENGINE_SOURCES]] } : {})
  });
}

/** @param {SourceConfig} config @param {Record<string, string>} params @param {string} [segment] @returns {SourceRequest} */
function matomoRequest(config, params, segment = "referrerType==search") {
  const query = new URLSearchParams({
    module: "API",
    idSite: config.siteId,
    format: "JSON",
    segment,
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

/** @param {SourceConfig} config @param {DateRange} range @param {string} fieldGrouping @param {string} [dateGrouping] @returns {SourceRequest} */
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

/** @param {string} date */
const hogDate = (date) => `toDateTime('${String(date).replace(/[^\d-]/g, "")} 00:00:00')`;

/** @param {SourceConfig} config @param {DateRange} range @param {string} select @param {string} group @returns {SourceRequest} */
function posthogRequest(config, range, select, group) {
  const end = new Date(`${range.endDate}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const query = `SELECT ${select}, properties.$referring_domain AS ref, count(DISTINCT person_id) AS visitors,
    count(DISTINCT properties.$session_id) AS sessions FROM events WHERE event = '$pageview'
    AND timestamp >= ${hogDate(range.startDate)} AND timestamp < ${hogDate(end.toISOString().slice(0, 10))}
    AND properties.$referring_domain != '$direct' GROUP BY ${group}, ref ORDER BY sessions DESC LIMIT 10000`;
  return {
    url: `${config.baseUrl}/api/projects/${encodeURIComponent(config.projectId)}/query/`,
    init: {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        "content-type": "application/json",
        accept: "application/json"
      },
      body: JSON.stringify({ query: { kind: "HogQLQuery", query: query.replace(/\s+/g, " ") } })
    }
  };
}

/** @param {DateRange} range */
const rangeMs = (range) => ({
  startAt: String(Date.parse(`${range.startDate}T00:00:00Z`)),
  endAt: String(Date.parse(`${range.endDate}T23:59:59Z`))
});

/** @param {string} base */
const umamiApiRoot = (base) => (/\/(v1|api)$/.test(base) ? base : `${base}/api`);

/** @param {SourceConfig} config @param {DateRange} range @param {string} path @param {Record<string, string>} [params] @returns {SourceRequest} */
export function umamiRequest(config, range, path, params = {}) {
  const query = new URLSearchParams({ ...rangeMs(range), ...params });
  return {
    url: `${umamiApiRoot(config.baseUrl)}/websites/${encodeURIComponent(config.websiteId)}/${path}?${query}`,
    init: {
      method: "GET",
      headers: {
        "x-umami-api-key": config.apiKey,
        authorization: `Bearer ${config.apiKey}`,
        accept: "application/json"
      }
    }
  };
}

/** @param {SourceConfig} config @param {DateRange} range @param {string[]} referrers */
export function umamiDrillDown(config, range, referrers) {
  /** @type {Record<string, SourceRequest>} */
  const requests = {};
  for (const domain of referrers.slice(0, UMAMI_DRILL_DOWN)) {
    requests[`daily:${domain}`] = umamiRequest(config, range, "pageviews", {
      unit: "day",
      timezone: "UTC",
      referrer: domain
    });
    requests[`pages:${domain}`] = umamiRequest(config, range, "metrics", { type: "url", referrer: domain });
  }
  return requests;
}

/** @param {string} provider @param {SourceConfig} config @param {DateRange} range @returns {Record<string, SourceRequest>} */
export function sourceRequests(provider, config, range) {
  if (provider === "posthog")
    return {
      daily: posthogRequest(config, range, "toDate(timestamp) AS day", "day"),
      pages: posthogRequest(config, range, "properties.$pathname AS path", "path")
    };
  if (provider === "umami") return { referrers: umamiRequest(config, range, "metrics", { type: "referrer" }) };
  if (provider === "plausible") {
    /** @param {string[]} dimensions @param {{ search?: boolean }} [options] @returns {SourceRequest} */
    const post = (dimensions, options) => ({
      url: `${config.baseUrl}/api/v2/query`,
      init: {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.apiKey}`,
          "content-type": "application/json",
          accept: "application/json"
        },
        body: plausibleBody(config, range, dimensions, options)
      }
    });
    return {
      daily: post(["time:day"]),
      pages: post(["visit:entry_page"]),
      engines: post(["visit:source"]),
      ai: post(["visit:source", "visit:entry_page"], { search: false })
    };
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
      engines: matomoRequest(config, { method: "Referrers.getSearchEngines", period: "range", date: span }),
      ai: matomoRequest(
        config,
        { method: "Referrers.getWebsites", period: "range", date: span, filter_limit: "500" },
        "referrerType==website"
      )
    };
  }
  return {
    daily: fathomRequest(config, range, "referrer_hostname", "day"),
    pages: fathomRequest(config, range, "pathname,referrer_hostname")
  };
}

/** @param {unknown} value */
const count = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : 0;
};

/** @param {unknown} [referrer] */
export function searchEngineOf(referrer = "") {
  const host = String(referrer || "")
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/[/:?#].*$/, "")
    .replace(/^www\./, "");
  return SEARCH_HOSTS.find(([, pattern]) => pattern.test(host))?.[0] || "";
}

/** @param {unknown} [value] */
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

/** @param {Map<string, VisitCount>} map @param {string} key @param {number} visitors @param {number} sessions */
function addTo(map, key, visitors, sessions) {
  if (!key) return;
  const entry = map.get(key) || { visitors: 0, sessions: 0 };
  entry.visitors += visitors;
  entry.sessions += sessions;
  map.set(key, entry);
}

/** @param {any} payload Plausible's JSON answer */
function plausibleRows(payload) {
  return (Array.isArray(payload?.results) ? payload.results : []).map((/** @type {any} */ row) => ({
    key: String(row?.dimensions?.[0] ?? ""),
    visitors: count(row?.metrics?.[0]),
    sessions: count(row?.metrics?.[1])
  }));
}

/** @param {any} payload Matomo's JSON answer @returns {any[]} */
function matomoRows(payload) {
  if (payload && !Array.isArray(payload) && payload.result === "error") return [];
  return Array.isArray(payload) ? payload : [];
}

/** @param {any} payload Fathom's JSON answer @returns {any[]} */
function fathomRows(payload) {
  return (Array.isArray(payload) ? payload : []).filter((/** @type {any} */ row) =>
    searchEngineOf(row?.referrer_hostname)
  );
}

/** @param {any} payload PostHog's JSON answer @returns {any[][]} */
const hogRows = (payload) => (Array.isArray(payload?.results) ? payload.results : []).filter(Array.isArray);
/** @param {any} payload Umami's JSON answer @returns {any[]} */
const umamiRows = (payload) => (Array.isArray(payload) ? payload : []);
/** @param {any} payload Umami's JSON answer @param {string} key @returns {any[]} */
const umamiSeries = (payload, key) => (Array.isArray(payload?.[key]) ? payload[key] : []);

/** @param {string} provider @param {Record<string, any>} [payloads] each request's JSON answer, by request name */
export function mapSourceResponses(provider, payloads = {}) {
  /** @type {Map<string, VisitCount>} */
  const days = new Map();
  /** @type {Map<string, VisitCount>} */
  const pages = new Map();
  /** @type {Map<string, VisitCount>} */
  const engines = new Map();
  /** @type {Map<string, VisitCount>} */
  const aiSources = new Map();
  /** @type {Map<string, VisitCount>} */
  const aiPages = new Map();
  /** @param {string | undefined} name @param {number} sessions @param {string} [path] */
  const addAi = (name, sessions, path = "") => {
    if (!name || !sessions) return;
    addTo(aiSources, name, sessions, sessions);
    if (path) addTo(aiPages, path, sessions, sessions);
  };
  if (provider === "posthog") {
    for (const [day, ref, visitors, sessions] of hogRows(payloads.daily)) {
      const engine = searchEngineOf(ref);
      if (engine) {
        addTo(days, String(day || "").slice(0, 10), count(visitors), count(sessions));
        addTo(engines, engine, count(visitors), count(sessions));
      } else addAi(assistantOf(ref), count(sessions));
    }
    for (const [path, ref, visitors, sessions] of hogRows(payloads.pages)) {
      if (searchEngineOf(ref)) addTo(pages, pathOf(path), count(visitors), count(sessions));
      else if (assistantOf(ref)) addTo(aiPages, pathOf(path), count(sessions), count(sessions));
    }
  } else if (provider === "umami") {
    for (const row of umamiRows(payloads.referrers)) {
      const engine = searchEngineOf(row?.x);
      if (engine) addTo(engines, engine, count(row?.y), count(row?.y));
      else addAi(assistantOf(row?.x), count(row?.y));
    }
    for (const [key, payload] of Object.entries(payloads)) {
      if (key.startsWith("daily:")) {
        const views = umamiSeries(payload, "sessions").length
          ? umamiSeries(payload, "sessions")
          : umamiSeries(payload, "pageviews");
        for (const point of views)
          addTo(days, String(point?.x ?? point?.t ?? "").slice(0, 10), count(point?.y), count(point?.y));
      }
      if (key.startsWith("pages:"))
        for (const row of umamiRows(payload)) addTo(pages, pathOf(row?.x), count(row?.y), count(row?.y));
    }
  } else if (provider === "plausible") {
    for (const row of Array.isArray(payloads.ai?.results) ? payloads.ai.results : []) {
      const [source, entry] = row?.dimensions || [];
      addAi(assistantOf(source), count(row?.metrics?.[1]), pathOf(entry));
    }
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
    for (const row of matomoRows(payloads.ai)) addAi(assistantOf(row?.label), count(row?.nb_visits));
  } else {
    for (const row of Array.isArray(payloads.daily) ? payloads.daily : [])
      addAi(assistantOf(row?.referrer_hostname), count(row?.visits));
    for (const row of Array.isArray(payloads.pages) ? payloads.pages : [])
      if (assistantOf(row?.referrer_hostname))
        addTo(aiPages, pathOf(row?.pathname), count(row?.visits), count(row?.visits));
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
  /** @template {string} K @param {Map<string, VisitCount>} map @param {K} name @returns {(VisitCount & Record<K, string>)[]} */
  const ranked = (map, name) =>
    [...map]
      .map(([key, value]) => /** @type {VisitCount & Record<K, string>} */ ({ [name]: key, ...value }))
      .sort((a, b) => b.sessions - a.sessions || b.visitors - a.visitors);
  /** @param {VisitCount[]} rows */
  const sum = (rows) =>
    rows.reduce(
      (total, row) => ({ visitors: total.visitors + row.visitors, sessions: total.sessions + row.sessions }),
      { visitors: 0, sessions: 0 }
    );
  const rankedEngines = ranked(engines, "source").slice(0, 20);
  const totals = provider === "umami" ? sum(rankedEngines) : sum(daily);
  const aiRanked = ranked(aiSources, "source");
  return {
    provider,
    label: ANALYTICS_SOURCES[provider]?.label || provider,
    daily,
    pages: ranked(pages, "path").slice(0, PAGE_LIMIT),
    engines: rankedEngines,
    totals,
    aiReferrals: {
      sessions: aiRanked.reduce((total, row) => total + row.sessions, 0),
      sources: aiRanked.map((row) => ({ source: row.source, sessions: row.sessions })),
      pages: ranked(aiPages, "path")
        .slice(0, 10)
        .map((row) => ({ path: row.path, sessions: row.sessions }))
    }
  };
}

/** @param {string} provider @param {number} status @param {any} payload the source's JSON answer */
function errorMessage(provider, status, payload) {
  const label = ANALYTICS_SOURCES[provider].label;
  if (status === 401 || status === 403) return `${label} did not accept that key. Check it and try again.`;
  if (status === 404) return `${label} could not find that site. Check the site ID.`;
  const detail = clean(payload?.error || payload?.message || "", 200);
  return detail ? `${label}: ${detail}` : `${label} answered ${status || "with an error"}. Try again.`;
}

/** @param {string} provider @param {SourceConfig} config @param {DateRange} range
 * @param {{ fetcher?: SourceFetcher, privateAddressResolver?: (hostname: string) => boolean | Promise<boolean> }} [options] */
export async function fetchSourceTraffic(provider, config, range, options = {}) {
  const fetcher = options.fetcher || safeFetch;
  const resolver =
    options.privateAddressResolver || ((/** @type {string} */ host) => resolvesToPrivateAddress(host, fetcher));
  /** @type {Record<string, any>} */
  const payloads = {};
  /** @param {Record<string, SourceRequest>} requests */
  const run = (requests) => Promise.all(Object.entries(requests).map(([key, request]) => fetchOne(key, request)));
  /** @param {string} key @param {SourceRequest} request */
  const fetchOne = async (key, { url, init }) => {
    const host = new URL(url).hostname;
    /** @type {Response} */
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
        /private|internal|public|redirect/i.test(String(/** @type {Error | undefined} */ (error)?.message))
          ? "That address is private, local or redirects elsewhere. Use the public https address of your analytics."
          : `${ANALYTICS_SOURCES[provider].label} did not answer. Try again in a minute.`
      );
    }
    /** @type {any} */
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
  };
  await run(sourceRequests(provider, config, range));
  if (provider === "umami") {
    const searchReferrers = umamiRows(payloads.referrers)
      .filter((row) => searchEngineOf(row?.x))
      .sort((a, b) => count(b?.y) - count(a?.y))
      .map((row) => String(row.x));
    await run(umamiDrillDown(config, range, searchReferrers));
  }
  return mapSourceResponses(provider, payloads);
}

/** @param {{ pages?: { path: string, sessions: number }[] } | null | undefined} traffic */
export const analyticsPagesFromTraffic = (traffic) =>
  (traffic?.pages || []).map((page) => ({ path: page.path, sessions: page.sessions, keyEvents: 0, revenue: 0 }));

/** @param {string} ownerEmail @param {string} host */
export const sealContext = (ownerEmail, host) => `analytics-source:${ownerEmail}:${host}`;

/** @param {Env} env @param {string} ownerEmail */
export async function listAnalyticsSources(env, ownerEmail) {
  /** @type {D1Result<{ target_host: string, provider: string, label: string, created_at: string }>} */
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

/** @param {Env} env @param {string} ownerEmail @param {unknown} host @param {string} provider @param {SourceConfig} config */
export async function saveAnalyticsSource(env, ownerEmail, host, provider, config) {
  const key = hostKey(host);
  await clearConnectionBroken(env, ownerEmail, "analytics", key);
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

/** @param {Env} env @param {string} ownerEmail @param {unknown} host */
export async function deleteAnalyticsSource(env, ownerEmail, host) {
  await clearConnectionBroken(env, ownerEmail, "analytics", hostKey(host));
  const result = await env.WAITLIST_DB.prepare(
    `DELETE FROM analytics_sources WHERE owner_email = ? AND target_host = ?`
  )
    .bind(ownerEmail, hostKey(host))
    .run();
  return result.meta?.changes || 0;
}

/** @param {Env} env @param {{ ownerEmail: string, host: unknown, accessMode?: string, range: DateRange }} audit
 * @param {{ fetcher?: SourceFetcher, privateAddressResolver?: (hostname: string) => boolean | Promise<boolean> }} [options] */
export async function trafficSourceForAudit(env, { ownerEmail, host, accessMode, range }, options = {}) {
  if (!ownerEmail || !secretBoxConfigured(env)) return null;
  const key = hostKey(host);
  /** @type {{ provider: string, config_sealed: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT provider, config_sealed FROM analytics_sources WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(ownerEmail, key)
    .first();
  if (!row || !ANALYTICS_SOURCES[row.provider]) return null;
  if (!(await paidDataCovers(env, ownerEmail, { accessMode }, { host: key }))) return null;
  const label = ANALYTICS_SOURCES[row.provider].label;
  /** @param {string} reason */
  const broken = (reason) => markConnectionBroken(env, ownerEmail, "analytics", key, { label, reason, site: key });
  /** @type {SourceConfig} */
  let config;
  try {
    config = await openJson(env, row.config_sealed, sealContext(ownerEmail, key));
  } catch {
    await broken("The saved key can no longer be read.");
    return {
      provider: row.provider,
      label,
      traffic: null,
      warning: `Reconnect ${label} on the Sites page. Its saved key can't be read.`
    };
  }
  try {
    const traffic = await fetchSourceTraffic(row.provider, config, range, options);
    await clearConnectionBroken(env, ownerEmail, "analytics", key);
    return { provider: row.provider, label, traffic };
  } catch (error) {
    const message = error instanceof AnalyticsSourceError ? error.message : `${label} did not answer.`;
    if (error instanceof AnalyticsSourceError && [401, 403].includes(error.status)) await broken(message);
    return { provider: row.provider, label, traffic: null, warning: `${label} data could not be read: ${message}` };
  }
}
