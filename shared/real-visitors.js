export const RUM_KEY_PREFIX = "sfk_rum_";
export const RUM_VIEWS_PER_DAY = 2000;
export const RUM_WINDOW_DAYS = 28;
export const RUM_FRESH_DAYS = 7;
export const RUM_KEEP_DAYS = 60;
export const CRAWLER_HITS_KEEP_DAYS = 120;
export const RUM_MAX_BYTES = 4000;
const MIN_VIEWS = 20;
const MIN_PAGE_VIEWS = 10;
const DAY_MS = 86_400_000;

/** @typedef {{ label: string, good: number, poor: number, unit: string, max: number }} RumLimits */
/** @typedef {{ p75: number | null, views: number, rating: string, last7?: number | null, before?: number | null }} RumMetricSummary */
/** @typedef {{ day: string, device?: string, metric: string, bucket: number, views?: number | string | null }} RumBucketRow */
/** @typedef {{ path: string, device: string, views: number | string, lcp_poor?: number | null, inp_poor?: number | null, cls_poor?: number | null, lcp_element?: string | null }} RumPageRow */

export const RUM_METRICS = Object.freeze({
  lcp: { label: "Largest Contentful Paint", good: 2500, poor: 4000, unit: "ms", max: 60_000 },
  inp: { label: "Interaction to Next Paint", good: 200, poor: 500, unit: "ms", max: 60_000 },
  cls: { label: "Cumulative Layout Shift", good: 0.1, poor: 0.25, unit: "", max: 10 },
  fcp: { label: "First Contentful Paint", good: 1800, poor: 3000, unit: "ms", max: 60_000 },
  ttfb: { label: "Time to First Byte", good: 800, poor: 1800, unit: "ms", max: 60_000 }
});
export const CORE_METRICS = ["lcp", "inp", "cls"];
const DEVICES = new Set(["phone", "desktop"]);

/** @type {ReadonlyArray<[string, string[]]>} */
export const AI_REFERRERS = Object.freeze([
  ["ChatGPT", ["chatgpt.com", "chat.openai.com"]],
  ["Perplexity", ["perplexity.ai"]],
  ["Copilot", ["copilot.microsoft.com", "copilot.cloud.microsoft"]],
  ["Gemini", ["gemini.google.com", "bard.google.com"]],
  ["Claude", ["claude.ai"]],
  ["DeepSeek", ["chat.deepseek.com"]],
  ["Grok", ["grok.com"]],
  ["Meta AI", ["meta.ai"]],
  ["Mistral", ["chat.mistral.ai"]],
  ["You.com", ["you.com"]]
]);

export const AI_BROWSERS = Object.freeze({
  Comet: /comet/i,
  "ChatGPT Atlas": /atlas/i,
  Genspark: /genspark/i,
  Fellou: /fellou/i
});

export function aiBrowserOf(hint = "") {
  const text = String(hint || "").slice(0, 40);
  const found = Object.entries(AI_BROWSERS).find(([, pattern]) => pattern.test(text));
  return found ? `${found[0]} browser` : "";
}

/** @param {unknown} referrerHost @param {unknown} [utmSource] */
export function aiEngineOf(referrerHost, utmSource) {
  for (const value of [referrerHost, utmSource]) {
    const host = String(value || "")
      .toLowerCase()
      .replace(/^www\./, "");
    if (!host) continue;
    for (const [engine, domains] of AI_REFERRERS)
      if (domains.some((domain) => host === domain || host.endsWith(`.${domain}`))) return engine;
  }
  return "";
}

/** @param {string} metric @param {number | null | undefined} value */
export function rumRating(metric, value) {
  const limits = /** @type {Record<string, RumLimits | undefined>} */ (RUM_METRICS)[metric];
  if (!limits || value === null || value === undefined) return "";
  if (value <= limits.good) return "good";
  return value <= limits.poor ? "needs-improvement" : "poor";
}

/** @param {string} metric @param {number} value */
export function bucketOf(metric, value) {
  if (metric === "cls") return Math.min(100, Math.floor(value * 100));
  if (value < 1000) return Math.floor(value / 25) * 25;
  if (value < 5000) return Math.floor(value / 100) * 100;
  if (value < 30_000) return Math.floor(value / 500) * 500;
  return 30_000;
}

/** @param {string} metric @param {number} bucket */
const bucketValue = (metric, bucket) => (metric === "cls" ? bucket / 100 : bucket);

/** @param {{ bucket: number, views: number }[]} rows @param {string} metric */
export function p75(rows, metric) {
  const sorted = rows.filter((row) => row.views > 0).sort((a, b) => a.bucket - b.bucket);
  const total = sorted.reduce((sum, row) => sum + row.views, 0);
  if (!total) return null;
  let seen = 0;
  for (const row of sorted) {
    seen += row.views;
    if (seen >= total * 0.75) return bucketValue(metric, row.bucket);
  }
  return bucketValue(metric, /** @type {{ bucket: number }} */ (sorted.at(-1)).bucket);
}

/** @param {unknown} value */
function cleanPath(value) {
  let path = String(value || "/").slice(0, 400);
  if (!path.startsWith("/")) return "/";
  path = path.split(/[?#]/)[0] || "/";
  return path.slice(0, 200);
}

/** @param {unknown} value */
function cleanElement(value) {
  let out = "";
  for (const char of String(value || "").slice(0, 120)) if (/[\w#.\-: >()[\]="']/.test(char)) out += char;
  return out.slice(0, 80);
}

/** @param {Record<string, any>} body */
function missingSource(body) {
  const host = String(body.r || "")
    .toLowerCase()
    .replace(/^www\./, "")
    .slice(0, 100);
  if (/^[a-z0-9.-]+$/.test(host)) return `site:${host}`;
  if (typeof body.rp === "string" && body.rp.startsWith("/")) return `page:${cleanPath(body.rp)}`;
  return "direct";
}

/** @param {{ path: string, source: string, views?: number | string | null }[]} [rows] */
export function summarizeMissingPages(rows = []) {
  const pages = new Map();
  for (const row of rows) {
    const views = Number(row.views || 0);
    const page = pages.get(row.path) || { path: row.path, views: 0, sources: new Map() };
    page.views += views;
    page.sources.set(row.source, (page.sources.get(row.source) || 0) + views);
    pages.set(row.path, page);
  }
  return [...pages.values()]
    .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
    .slice(0, 20)
    .map((page) => ({
      path: page.path,
      views: page.views,
      sources: [...page.sources]
        .map(([source, views]) => {
          const [kind, ...rest] = source.split(":");
          return { kind, from: rest.join(":"), views };
        })
        .sort((a, b) => b.views - a.views)
        .slice(0, 5)
    }));
}

/** @param {Record<string, any> | null | undefined} body */
export function cleanRumView(body) {
  if (!body || typeof body !== "object") return null;
  const key = String(body.k || "");
  if (!key.startsWith(RUM_KEY_PREFIX) || key.length > 80) return null;
  /** @type {Record<string, number>} */
  const metrics = {};
  for (const [metric, limits] of Object.entries(RUM_METRICS)) {
    const raw = body[metric];
    if (raw === null || raw === undefined || raw === "") continue;
    const value = Number(raw);
    if (Number.isFinite(value) && value >= 0 && value <= limits.max) metrics[metric] = value;
  }
  if (!Object.keys(metrics).length) return null;
  return {
    key,
    path: cleanPath(body.p),
    device: DEVICES.has(body.d) ? body.d : "desktop",
    metrics,
    element: cleanElement(body.el),
    aiEngine: aiEngineOf(String(body.r || "").slice(0, 100), String(body.u || "").slice(0, 60)) || aiBrowserOf(body.b),
    missing: [404, 410].includes(Number(body.s)) ? missingSource(body) : ""
  };
}

/** @param {unknown} value */
function hostnameOf(value) {
  try {
    return new URL(String(value || "")).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** @param {unknown} origin @param {unknown} host */
export function originMatches(origin, host) {
  const hostname = hostnameOf(origin);
  const bare = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return Boolean(bare) && (hostname === bare || hostname.endsWith(`.${bare}`));
}

/** @param {number} now @param {number} days */
const dayBefore = (now, days) => new Date(now - days * DAY_MS).toISOString().slice(0, 10);

/** @param {RumBucketRow[]} rows */
function metricsFrom(rows) {
  const byMetric = new Map();
  for (const row of rows) {
    if (!byMetric.has(row.metric)) byMetric.set(row.metric, new Map());
    const buckets = byMetric.get(row.metric);
    buckets.set(row.bucket, (buckets.get(row.bucket) || 0) + Number(row.views || 0));
  }
  /** @type {Record<string, RumMetricSummary>} */
  const out = {};
  for (const metric of Object.keys(RUM_METRICS)) {
    const buckets = byMetric.get(metric);
    if (!buckets) continue;
    const list = [...buckets].map(([bucket, views]) => ({ bucket, views }));
    const views = list.reduce((sum, row) => sum + row.views, 0);
    const value = p75(list, metric);
    out[metric] = { p75: value, views, rating: views >= MIN_VIEWS ? rumRating(metric, value) : "" };
  }
  return out;
}

/** @param {{ buckets?: RumBucketRow[], pages?: RumPageRow[], now?: number }} [options] */
export function summarizeRum({ buckets = [], pages = [], now = Date.now() } = {}) {
  const since = dayBefore(now, RUM_WINDOW_DAYS);
  const freshSince = dayBefore(now, RUM_FRESH_DAYS);
  const rows = buckets.filter((row) => row.day >= since);
  /** @param {RumBucketRow[]} list @param {string} metric */
  const views = (list, metric) =>
    list.filter((row) => row.metric === metric).reduce((sum, row) => sum + Number(row.views || 0), 0);
  const total = Math.max(views(rows, "lcp"), views(rows, "ttfb"));
  if (total < MIN_VIEWS) return { status: /** @type {const} */ ("waiting"), views: total, windowDays: RUM_WINDOW_DAYS };
  /** @type {Record<string, { views: number, metrics: Record<string, RumMetricSummary>, passes: boolean }>} */
  const devices = {};
  for (const device of DEVICES) {
    const mine = rows.filter((row) => row.device === device);
    const fresh = metricsFrom(mine.filter((row) => row.day >= freshSince));
    const before = metricsFrom(mine.filter((row) => row.day < freshSince));
    const all = metricsFrom(mine);
    if (!Object.keys(all).length) continue;
    for (const [metric, entry] of Object.entries(all)) {
      entry.last7 = fresh[metric]?.views >= MIN_VIEWS ? fresh[metric].p75 : null;
      entry.before = before[metric]?.views >= MIN_VIEWS ? before[metric].p75 : null;
    }
    devices[device] = {
      views: Math.max(views(mine, "lcp"), views(mine, "ttfb")),
      metrics: all,
      passes: CORE_METRICS.every((metric) => !all[metric]?.rating || all[metric].rating === "good")
    };
  }
  const daily = [...new Set(rows.map((row) => row.day))].sort().map((day) => {
    const metrics = metricsFrom(rows.filter((row) => row.day === day));
    return {
      day,
      views: metrics.lcp?.views || metrics.ttfb?.views || 0,
      ...Object.fromEntries(CORE_METRICS.map((metric) => [metric, metrics[metric]?.p75 ?? null]))
    };
  });
  const slowPages = pages
    .filter((page) => Number(page.views) >= MIN_PAGE_VIEWS)
    .map((page) => {
      /** @param {number | null | undefined} count */
      const share = (count) => Math.round((Number(count || 0) / Number(page.views)) * 100);
      return {
        path: page.path,
        device: page.device,
        views: Number(page.views),
        lcpPoor: share(page.lcp_poor),
        inpPoor: share(page.inp_poor),
        clsPoor: share(page.cls_poor),
        lcpElement: page.lcp_element || ""
      };
    })
    .filter((page) => page.lcpPoor >= 25 || page.inpPoor >= 25 || page.clsPoor >= 25)
    .sort((a, b) => b.lcpPoor + b.inpPoor + b.clsPoor - (a.lcpPoor + a.inpPoor + a.clsPoor) || b.views - a.views)
    .slice(0, 10);
  return {
    status: /** @type {const} */ ("ready"),
    windowDays: RUM_WINDOW_DAYS,
    freshDays: RUM_FRESH_DAYS,
    views: total,
    lastDay: daily.at(-1)?.day || "",
    devices,
    daily,
    slowPages
  };
}

/** @param {{ engine: string, path: string, views?: number | string | null }[]} [rows] */
export function summarizeAiVisits(rows = []) {
  const engines = new Map();
  const pages = new Map();
  for (const row of rows) {
    const views = Number(row.views || 0);
    engines.set(row.engine, (engines.get(row.engine) || 0) + views);
    const page = pages.get(row.path) || { path: row.path, views: 0, engines: new Map() };
    page.views += views;
    page.engines.set(row.engine, (page.engines.get(row.engine) || 0) + views);
    pages.set(row.path, page);
  }
  const total = [...engines.values()].reduce((sum, views) => sum + views, 0);
  /** @param {Map<string, number>} map */
  const sorted = (map) =>
    [...map]
      .map(([engine, views]) => ({ engine, views }))
      .sort((a, b) => b.views - a.views || a.engine.localeCompare(b.engine));
  return {
    total,
    windowDays: RUM_WINDOW_DAYS,
    engines: sorted(engines),
    pages: [...pages.values()]
      .sort((a, b) => b.views - a.views || a.path.localeCompare(b.path))
      .slice(0, 15)
      .map((page) => ({ path: page.path, views: page.views, engines: sorted(page.engines) }))
  };
}

export const OWN_SITE_RUM = Object.freeze({
  key: "sfk_rum_seofixkit_com",
  host: "seofixkit.com",
  owner: "rum@seofixkit.com"
});

export const ownRumAttribute = () => ` data-rum="${OWN_SITE_RUM.key}"`;

/** @param {{ scriptUrl: string, key: string }} options */
export const rumSnippet = ({ scriptUrl, key }) => `<script async src="${scriptUrl}" data-key="${key}"></script>`;

export const RUM_SCRIPT = `(function () {
  var s = document.currentScript;
  if (!s || !window.PerformanceObserver || !navigator.sendBeacon) return;
  var key = s.getAttribute("data-key");
  var rate = parseFloat(s.getAttribute("data-sample") || "1");
  if (!key || Math.random() >= rate) return;
  if (document.prerendering || (performance.getEntriesByType("navigation")[0] || {}).type === "back_forward") return;
  var endpoint = new URL("/api/rum", s.src).href;
  var v = { k: key, p: location.pathname, d: /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "phone" : "desktop", cls: 0 };
  var nav = performance.getEntriesByType("navigation")[0];
  if (nav) v.ttfb = Math.round(Math.max(0, nav.responseStart - (nav.activationStart || 0)));
  if (nav && nav.responseStatus) v.s = nav.responseStatus;
  try {
    var from = document.referrer ? new URL(document.referrer) : null;
    if (from && from.hostname !== location.hostname) v.r = from.hostname;
    else if (from && v.s >= 400) v.rp = from.pathname;
    var utm = new URLSearchParams(location.search).get("utm_source");
    if (utm) v.u = utm.slice(0, 60);
    var brands = ((navigator.userAgentData && navigator.userAgentData.brands) || []).map(function (x) { return x.brand; });
    var hint = (brands.join(" ") + " " + navigator.userAgent).match(/Comet|ChatGPT ?Atlas|Genspark|Fellou/i);
    if (hint) v.b = hint[0];
  } catch (e) {}
  function watch(type, fn, extra) {
    try {
      var o = new PerformanceObserver(function (list) { list.getEntries().forEach(fn); });
      var opts = { type: type, buffered: true };
      for (var k in extra) opts[k] = extra[k];
      o.observe(opts);
      return o;
    } catch (e) { return null; }
  }
  function describe(el) {
    if (!el || !el.tagName) return "";
    var name = el.tagName.toLowerCase();
    if (el.id) return name + "#" + el.id;
    var cls = typeof el.className === "string" ? el.className.trim().split(/\\s+/)[0] : "";
    return cls ? name + "." + cls : name;
  }
  watch("paint", function (e) { if (e.name === "first-contentful-paint") v.fcp = Math.round(e.startTime); });
  var lcpDone = false;
  var lcp = watch("largest-contentful-paint", function (e) {
    if (lcpDone) return;
    v.lcp = Math.round(e.startTime);
    v.el = describe(e.element);
  });
  ["keydown", "click"].forEach(function (type) {
    addEventListener(type, function () { lcpDone = true; if (lcp) lcp.takeRecords(); }, { once: true, capture: true });
  });
  var win = 0, first = 0, last = 0;
  watch("layout-shift", function (e) {
    if (e.hadRecentInput) return;
    if (win && e.startTime - last < 1000 && e.startTime - first < 5000) win += e.value;
    else { win = e.value; first = e.startTime; }
    last = e.startTime;
    if (win > v.cls) v.cls = Math.round(win * 1000) / 1000;
  });
  var seen = {};
  function interaction(e) {
    if (!e.interactionId) return;
    if (!seen[e.interactionId] || e.duration > seen[e.interactionId]) seen[e.interactionId] = e.duration;
  }
  var events = watch("event", interaction, { durationThreshold: 40 });
  watch("first-input", interaction);
  var sent = false;
  function send(force) {
    if (sent || (!force && document.visibilityState !== "hidden")) return;
    sent = true;
    if (events) events.takeRecords().forEach(interaction);
    var list = Object.keys(seen).map(function (k) { return seen[k]; }).sort(function (a, b) { return b - a; });
    if (list.length) v.inp = Math.round(list[Math.min(list.length - 1, Math.floor(list.length / 50))]);
    navigator.sendBeacon(endpoint, JSON.stringify(v));
  }
  addEventListener("visibilitychange", function () { send(false); }, true);
  addEventListener("pagehide", function () { send(true); }, true);
})();
`;
