import { createAgentBrowserTally } from "./agent-browsers.js";
import { registrableDomain } from "./link-graph.js";
import { aiReferrerName } from "./link-opportunities.js";

export const MAX_LOG_BYTES = 25_000_000;
export const MAX_LOG_LINES = 500_000;
const TOP_LIMIT = 20;
const DAY_MS = 86_400_000;

export const CRAWLERS = [
  {
    name: "Googlebot",
    pattern: /Googlebot(?!-Image|-Video|-News)\//i,
    ranges: "googlebot",
    search: true,
    purpose: "search"
  },
  { name: "Bingbot", pattern: /bingbot\//i, ranges: "bingbot", search: true, purpose: "search" },
  {
    name: "OAI-SearchBot",
    pattern: /OAI-SearchBot/i,
    ranges: "oai-searchbot",
    answers: true,
    ai: true,
    purpose: "ai-search"
  },
  { name: "ChatGPT-User", pattern: /ChatGPT-User/i, ranges: "chatgpt-user", answers: true, ai: true, purpose: "user" },
  { name: "GPTBot", pattern: /GPTBot/i, ranges: "gptbot", ai: true, purpose: "training" },
  {
    name: "PerplexityBot",
    pattern: /PerplexityBot/i,
    ranges: "perplexitybot",
    answers: true,
    ai: true,
    purpose: "ai-search"
  },
  {
    name: "Perplexity-User",
    pattern: /Perplexity-User/i,
    ranges: "perplexity-user",
    answers: true,
    ai: true,
    purpose: "user"
  },
  {
    name: "Claude-SearchBot",
    pattern: /Claude-SearchBot/i,
    ranges: "anthropic",
    answers: true,
    ai: true,
    purpose: "ai-search"
  },
  { name: "Claude-User", pattern: /Claude-User/i, ranges: "anthropic", answers: true, ai: true, purpose: "user" },
  { name: "ClaudeBot", pattern: /ClaudeBot/i, ranges: "anthropic", ai: true, purpose: "training" },
  {
    name: "Google-Agent",
    pattern: /Google-Agent/i,
    ranges: "google-user-agents",
    answers: true,
    ai: true,
    purpose: "user"
  },
  {
    name: "Google-GeminiNotebook",
    pattern: /Google-(?:GeminiNotebook|NotebookLM)/i,
    ranges: "google-user-fetchers",
    answers: true,
    ai: true,
    purpose: "user"
  },
  {
    name: "Google product crawlers",
    pattern: /Googlebot-(?:Image|Video|News)|Storebot-Google|Google-InspectionTool|GoogleOther|Google-CloudVertexBot/i,
    ranges: "googlebot",
    purpose: "search"
  },
  {
    name: "Google ads checkers",
    pattern: /AdsBot-Google|Mediapartners-Google|Google-Adwords/i,
    ranges: "google-special",
    purpose: "ads"
  },
  {
    name: "Google special-case crawlers",
    pattern:
      /pageburst|GoogleDocs|Google-Calendar-Importer|Google-Edu|PlayStore-Google|Google-analytics-postbacks|Google-Cloud-Tasks|GoogleImageProxy|Google Web Preview/i,
    ranges: "google-special-or-user",
    purpose: "user"
  },
  {
    name: "Google fetchers",
    pattern:
      /FeedFetcher-Google|Google-Read-Aloud|Google-Apps-Script|AppEngine-Google|Google-Site-Verification|Google-Safety|APIs-Google|GoogleProducer|Google Favicon|Google-PageRenderer/i,
    ranges: "google-user-fetchers",
    purpose: "user"
  },
  { name: "OAI-AdsBot", pattern: /OAI-?AdsBot/i, purpose: "ads" },
  { name: "MistralAI-User", pattern: /MistralAI-User/i, answers: true, ai: true, purpose: "user" },
  { name: "Meta-ExternalAgent", pattern: /meta-externalagent/i, ai: true, purpose: "training" },
  { name: "Meta-WebIndexer", pattern: /meta-webindexer/i, answers: true, ai: true, purpose: "ai-search" },
  { name: "Meta-ExternalFetcher", pattern: /meta-externalfetcher/i, answers: true, ai: true, purpose: "user" },
  { name: "Applebot", pattern: /Applebot\//i, purpose: "search" },
  { name: "DuckDuckBot", pattern: /DuckDuckBot/i, purpose: "search" },
  { name: "Slurp", pattern: /Yahoo! Slurp/i, purpose: "search" },
  { name: "YandexBot", pattern: /YandexBot/i, purpose: "search" },
  { name: "Baiduspider", pattern: /Baiduspider/i, purpose: "search" },
  { name: "Amzn-SearchBot", pattern: /Amzn-SearchBot/i, answers: true, ai: true, purpose: "ai-search" },
  { name: "Amzn-User", pattern: /Amzn-User/i, answers: true, ai: true, purpose: "user" },
  { name: "Amazonbot", pattern: /Amazonbot/i, ai: true, purpose: "training" },
  { name: "Bytespider", pattern: /Bytespider/i, ai: true, purpose: "training" },
  { name: "CCBot", pattern: /CCBot/i, ai: true, purpose: "training" }
];

export const CRAWLER_RANGE_SOURCES = {
  googlebot: "https://developers.google.com/static/search/apis/ipranges/googlebot.json",
  bingbot: "https://www.bing.com/toolbox/bingbot.json",
  "oai-searchbot": "https://openai.com/searchbot.json",
  "chatgpt-user": "https://openai.com/chatgpt-user.json",
  gptbot: "https://openai.com/gptbot.json",
  perplexitybot: "https://www.perplexity.ai/perplexitybot.json",
  "perplexity-user": "https://www.perplexity.ai/perplexity-user.json",
  anthropic: "https://claude.com/crawling/bots.json",
  "google-special": "https://developers.google.com/static/search/apis/ipranges/special-crawlers.json",
  "google-special-or-user": [
    "https://developers.google.com/static/search/apis/ipranges/special-crawlers.json",
    "https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers.json",
    "https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers-google.json"
  ],
  "google-user-fetchers": [
    "https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers.json",
    "https://developers.google.com/static/search/apis/ipranges/user-triggered-fetchers-google.json"
  ],
  "google-user-agents": [
    "https://developers.google.com/static/crawling/ipranges/user-triggered-agents.json",
    "https://developers.google.com/static/search/apis/ipranges/user-triggered-agents.json"
  ]
};

export function classifyCrawler(userAgent = "") {
  return CRAWLERS.find((crawler) => crawler.pattern.test(userAgent)) || null;
}

export const BOT_PURPOSES = Object.freeze({
  search: "Search engines",
  training: "AI training",
  "ai-search": "AI search index",
  user: "Fetched for a person's question"
});

const PURPOSE_OF = new Map(CRAWLERS.map((crawler) => [crawler.name, crawler.purpose || "search"]));

export const purposeOf = (crawlerName = "") => PURPOSE_OF.get(crawlerName) || "search";

export function purposeFunnel(rows = [], limit = TOP_LIMIT) {
  const totals = { search: 0, training: 0, "ai-search": 0, user: 0 };
  const pages = new Map();
  for (const row of rows) {
    const hits = Number(row.hits) || 0;
    if (!hits || !row.path) continue;
    const purpose = purposeOf(row.crawler);
    if (!(purpose in totals)) continue;
    totals[purpose] += hits;
    if (purpose === "search") continue;
    const page = pages.get(row.path) || { path: row.path, training: 0, "ai-search": 0, user: 0 };
    page[purpose] += hits;
    pages.set(row.path, page);
  }
  const list = [...pages.values()];
  const trainingOnly = list.filter((page) => page.training && !page["ai-search"] && !page.user);
  return {
    totals,
    aiPages: list.length,
    indexedForAnswers: list.filter((page) => page["ai-search"]).length,
    fetchedForPeople: list.filter((page) => page.user).length,
    trainingOnlyCount: trainingOnly.length,
    trainingOnly: trainingOnly
      .sort((a, b) => b.training - a.training || (a.path < b.path ? -1 : 1))
      .slice(0, limit)
      .map((page) => page.path),
    pages: list
      .sort(
        (a, b) =>
          b.user - a.user || b["ai-search"] - a["ai-search"] || b.training - a.training || (a.path < b.path ? -1 : 1)
      )
      .slice(0, limit)
  };
}

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

function clfTime(value = "") {
  const match = value.match(/^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-])(\d{2})(\d{2})$/);
  if (!match || !(match[2] in MONTHS)) return "";
  const [, day, month, year, hour, minute, second, sign, offsetHours, offsetMinutes] = match;
  const offset = (Number(offsetHours) * 60 + Number(offsetMinutes)) * (sign === "+" ? 1 : -1);
  const ms =
    Date.UTC(Number(year), MONTHS[month], Number(day), Number(hour), Number(minute), Number(second)) - offset * 60_000;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function isoTime(value) {
  if (value === undefined || value === null || value === "") return "";
  const number = Number(value);
  let ms;
  if (Number.isFinite(number))
    ms = number > 1e17 ? number / 1e6 : number > 1e14 ? number / 1e3 : number > 1e11 ? number : number * 1000;
  else ms = Date.parse(String(value));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
}

function requestPath(value = "") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("/")) return raw;
  try {
    const url = new URL(raw);
    return `${url.pathname}${url.search}`;
  } catch {
    return "";
  }
}

const CLF =
  /^(\S+) \S+ \S+ \[([^\]]+)\] "(?:([A-Z]+) )?(\S+)(?: [^"]*)?" (\d{3}) \S+(?: "((?:[^"\\]|\\.)*)" "((?:[^"\\]|\\.)*)")?/;

const SIGNATURE_AGENT_KEYS = [
  "signature_agent",
  "signatureAgent",
  "Signature-Agent",
  "signature-agent",
  "http_signature_agent"
];

function signatureAgentOf(entry) {
  const headers = [entry, entry.RequestHeaders, entry.request_headers, entry.headers].find(
    (value) => value && typeof value === "object" && pick(value, SIGNATURE_AGENT_KEYS)
  );
  const raw = headers ? pick(headers, SIGNATURE_AGENT_KEYS) : "";
  return String(Array.isArray(raw) ? raw[0] : raw || "")
    .replace(/^"|"$/g, "")
    .trim()
    .slice(0, 200);
}

function signatureHost(value = "") {
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return String(value)
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .split("/")[0];
  }
}

function pick(object, keys) {
  for (const key of keys)
    if (object[key] !== undefined && object[key] !== null && object[key] !== "") return object[key];
  return undefined;
}

const W3C_DECODE = (value = "") => {
  const text = String(value);
  if (text === "-") return "";
  try {
    return decodeURIComponent(text.replace(/\+/g, " "));
  } catch {
    return text;
  }
};

export function w3cFields(line = "") {
  const match = String(line).match(/^#Fields:\s*(.+)$/i);
  return match ? match[1].trim().split(/\s+/) : null;
}

function parseW3cLine(text, fields) {
  const values = text.split(text.includes("\t") ? "\t" : " ");
  if (values.length < fields.length) return null;
  const field = (name) => {
    const index = fields.indexOf(name);
    return index === -1 ? "" : values[index];
  };
  const stem = field("cs-uri-stem");
  const query = field("cs-uri-query");
  const path = requestPath(stem ? `${stem}${query && query !== "-" ? `?${query}` : ""}` : "");
  const status = Number(field("sc-status"));
  if (!path || !(status >= 100 && status < 600)) return null;
  const date = field("date");
  const time = field("time");
  return {
    ip: field("c-ip"),
    time: date && time ? isoTime(`${date}T${time}Z`) : "",
    method: (field("cs-method") || "GET").toUpperCase(),
    path,
    status,
    userAgent: W3C_DECODE(W3C_DECODE(field("cs(User-Agent)"))),
    referer: W3C_DECODE(field("cs(Referer)"))
  };
}

export function parseLogLine(line = "", { fields = null } = {}) {
  const text = String(line).trim();
  if (!text || text.startsWith("#")) return null;
  if (fields?.length && !text.startsWith("{")) return parseW3cLine(text, fields);
  if (text.startsWith("{")) {
    let entry;
    try {
      entry = JSON.parse(text);
    } catch {
      return null;
    }
    if (!entry || typeof entry !== "object") return null;
    if (entry.proxy && typeof entry.proxy === "object") {
      const proxy = entry.proxy;
      entry = {
        ...entry,
        path: proxy.path,
        status: proxy.statusCode,
        user_agent: Array.isArray(proxy.userAgent) ? proxy.userAgent[0] : proxy.userAgent,
        referer: proxy.referer,
        client_ip: proxy.clientIp,
        method: proxy.method,
        timestamp: proxy.timestamp || entry.timestamp
      };
    }
    const path = requestPath(
      pick(entry, ["ClientRequestURI", "ClientRequestPath", "request_uri", "path", "uri", "url", "req_url"])
    );
    const status = Number(
      pick(entry, ["EdgeResponseStatus", "OriginResponseStatus", "status", "status_code", "resp_status"])
    );
    if (!path || !(status >= 100 && status < 600)) return null;
    return {
      ip: String(pick(entry, ["ClientIP", "remote_addr", "client_ip", "ip"]) || ""),
      time: isoTime(pick(entry, ["EdgeStartTimestamp", "timestamp", "time", "@timestamp"])),
      method: String(pick(entry, ["ClientRequestMethod", "method", "request_method"]) || "GET").toUpperCase(),
      path,
      status,
      userAgent: String(
        pick(entry, ["ClientRequestUserAgent", "user_agent", "http_user_agent", "userAgent", "request_user_agent"]) ||
          ""
      ),
      referer: String(pick(entry, ["ClientRequestReferer", "referer", "http_referer", "referrer"]) || ""),
      signatureAgent: signatureAgentOf(entry)
    };
  }
  const match = text.match(CLF);
  if (!match) return null;
  const path = requestPath(match[4]);
  if (!path) return null;
  return {
    ip: match[1],
    time: clfTime(match[2]),
    method: (match[3] || "GET").toUpperCase(),
    path,
    status: Number(match[5]),
    referer: (match[6] || "").replace(/\\(.)/g, "$1"),
    userAgent: (match[7] || "").replace(/\\(.)/g, "$1")
  };
}

function ipv4ToBigInt(ip) {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) return null;
    value = (value << 8n) | BigInt(Number(part));
  }
  return value;
}

function ipv6ToBigInt(ip) {
  let text = ip.toLowerCase();
  const v4 = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (v4) {
    const tail = ipv4ToBigInt(v4[1]);
    if (tail === null) return null;
    text = `${text.slice(0, -v4[1].length)}${(tail >> 16n).toString(16)}:${(tail & 0xffffn).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...new Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

export function parseIp(ip = "") {
  const text = String(ip)
    .trim()
    .replace(/^\[|\]$/g, "");
  if (text.includes(":")) {
    const value = ipv6ToBigInt(text);
    return value === null ? null : { version: 6, value };
  }
  const value = ipv4ToBigInt(text);
  return value === null ? null : { version: 4, value };
}

export function parseCidr(cidr = "") {
  const [address, bitsText] = String(cidr).trim().split("/");
  const ip = parseIp(address);
  if (!ip) return null;
  const width = ip.version === 4 ? 32 : 128;
  const bits = bitsText === undefined ? width : Number(bitsText);
  if (!Number.isInteger(bits) || bits < 0 || bits > width) return null;
  const shift = BigInt(width - bits);
  return { version: ip.version, network: (ip.value >> shift) << shift, shift };
}

export function ipInRanges(ip, ranges = []) {
  const parsed = parseIp(ip);
  if (!parsed) return false;
  return ranges.some(
    (range) =>
      range && range.version === parsed.version && (parsed.value >> range.shift) << range.shift === range.network
  );
}

export function rangesFromPublishedJson(json = {}) {
  const list = Array.isArray(json) ? json : Array.isArray(json?.prefixes) ? json.prefixes : [];
  return list
    .map((prefix) =>
      parseCidr(
        typeof prefix === "string"
          ? prefix
          : prefix?.ipv4Prefix || prefix?.ipv6Prefix || prefix?.ip_prefix || prefix?.cidr || prefix?.prefix || ""
      )
    )
    .filter(Boolean);
}

function auditedPaths(report = {}) {
  const origin = (() => {
    try {
      return new URL(report.url || report.origin).origin;
    } catch {
      return "";
    }
  })();
  return (report.pageSummaries || [])
    .filter((page) => page.indexable !== false && page.status >= 200 && page.status < 300)
    .map((page) => {
      try {
        const url = new URL(page.finalUrl || page.url);
        return url.origin === origin ? `${url.pathname}${url.search}` : "";
      } catch {
        return "";
      }
    })
    .filter(Boolean);
}

const PAGE_PATH = /^\/(?:[^?#.]*|[^?#]*\.(?:html?|php|aspx?|jsp))$/i;

function logOrphanPaths(report = {}, googlePaths = new Map()) {
  const summaries = report.pageSummaries || [];
  if (!summaries.length || report.summary?.crawlLimitHit !== false) return [];
  let origin = "";
  let scope = "/";
  try {
    const start = new URL(report.url || report.origin);
    origin = start.origin;
    scope = start.pathname.replace(/[^/]*$/, "") || "/";
  } catch {
    return [];
  }
  const known = new Set();
  const addKnown = (value) => {
    try {
      const url = new URL(value);
      if (url.origin === origin) known.add(url.pathname.replace(/\/+$/, "") || "/");
    } catch {
      return;
    }
  };
  for (const page of summaries) {
    addKnown(page.url);
    addKnown(page.finalUrl);
  }
  return [...googlePaths.entries()]
    .filter(([path, value]) => {
      if (value.status < 200 || value.status >= 300 || !PAGE_PATH.test(path) || !path.startsWith(scope)) return false;
      return !known.has(path.replace(/\/+$/, "") || "/");
    })
    .sort((a, b) => b[1].hits - a[1].hits || (a[0] < b[0] ? -1 : 1))
    .map(([path, value]) => ({ path, hits: value.hits, lastSeen: value.lastSeen }));
}

const topEntries = (map, limit = TOP_LIMIT) =>
  [...map.entries()].sort((a, b) => b[1].hits - a[1].hits || (a[0] < b[0] ? -1 : 1)).slice(0, limit);

export function analyzeLogs(text = "", { report = {}, ranges = {}, maxLines = MAX_LOG_LINES } = {}) {
  const lines = String(text).split(/\r?\n/);
  const bots = new Map();
  const googlePaths = new Map();
  const aiPaths = new Map();
  const signedAgents = new Map();
  const agentBrowsers = createAgentBrowserTally();
  const referrers = new Map();
  const aiReferrals = new Map();
  const site = registrableDomain(report.url || report.origin || "");
  let linesRead = 0;
  let linesParsed = 0;
  let truncated = false;
  let fields = null;
  const purposeHits = new Map();
  let from = "";
  let to = "";

  for (const line of lines) {
    if (!line.trim()) continue;
    if (linesRead >= maxLines) {
      truncated = true;
      break;
    }
    const declared = w3cFields(line);
    if (declared) {
      fields = declared;
      continue;
    }
    linesRead += 1;
    const entry = parseLogLine(line, { fields });
    if (!entry) continue;
    linesParsed += 1;
    if (entry.time) {
      if (!from || entry.time < from) from = entry.time;
      if (!to || entry.time > to) to = entry.time;
    }
    if (entry.signatureAgent) {
      const host = signatureHost(entry.signatureAgent);
      if (host) signedAgents.set(host, (signedAgents.get(host) || 0) + 1);
    }
    const crawler = classifyCrawler(entry.userAgent);
    if (!crawler && agentBrowsers.add(entry)) continue;
    if (!crawler) {
      countReferer(entry, site, referrers, aiReferrals);
      continue;
    }
    const published = crawler.ranges ? ranges[crawler.ranges] : null;
    const ipVerified = published?.length ? ipInRanges(entry.ip, published) : null;
    const verification = ipVerified
      ? "verified"
      : ipVerified === false && !entry.signatureAgent
        ? "spoofed"
        : "unchecked";
    if (!bots.has(crawler.name)) {
      bots.set(crawler.name, {
        name: crawler.name,
        hits: 0,
        verified: 0,
        spoofed: 0,
        unchecked: 0,
        statuses: { "1xx": 0, "2xx": 0, "3xx": 0, "4xx": 0, "5xx": 0 },
        paths: new Set(),
        answers: Boolean(crawler.answers),
        search: Boolean(crawler.search)
      });
    }
    const bot = bots.get(crawler.name);
    bot[verification] += 1;
    if (verification === "spoofed") continue;
    bot.hits += 1;
    bot.statuses[`${Math.floor(entry.status / 100)}xx`] += 1;
    bot.paths.add(entry.path);
    if (entry.status < 400) {
      const key = `${crawler.name}\n${entry.path}`;
      purposeHits.set(key, (purposeHits.get(key) || 0) + 1);
    }
    if (crawler.ai && entry.status < 400) {
      const page = aiPaths.get(entry.path) || { path: entry.path, hits: 0, bots: new Set() };
      page.hits += 1;
      page.bots.add(crawler.name);
      aiPaths.set(entry.path, page);
    }
    if (crawler.name === "Googlebot") {
      const current = googlePaths.get(entry.path) || { hits: 0, lastSeen: "", status: entry.status };
      current.hits += 1;
      if (entry.time && entry.time >= current.lastSeen) {
        current.lastSeen = entry.time;
        current.status = entry.status;
      }
      googlePaths.set(entry.path, current);
    }
  }

  const google = bots.get("Googlebot");
  const audited = auditedPaths(report);
  const notCrawled = audited.filter((path) => !googlePaths.has(path));
  const orphans = logOrphanPaths(report, googlePaths);
  const errorPaths = [...googlePaths.entries()].filter(([, value]) => value.status >= 400);
  const redirectPaths = [...googlePaths.entries()].filter(([, value]) => value.status >= 300 && value.status < 400);
  const paramHits = [...googlePaths.entries()]
    .filter(([path]) => path.includes("?"))
    .reduce((sum, [, value]) => sum + value.hits, 0);
  const nextParamHits = [...googlePaths.entries()]
    .filter(([path]) => /[?&](?:_rsc|dpl)=/.test(path))
    .reduce((sum, [, value]) => sum + value.hits, 0);
  const windowDays = from && to ? Math.max(1, Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS)) : 0;

  const summary = {
    linesRead,
    linesParsed,
    truncated,
    from,
    to,
    windowDays,
    googlebotHits: google?.hits || 0,
    googlebotUrls: googlePaths.size,
    spoofedGooglebotHits: google?.spoofed || 0,
    auditedPagesNotCrawled: notCrawled.length,
    auditedPages: audited.length,
    signedAgents: [...signedAgents.entries()]
      .map(([agent, hits]) => ({ agent, hits }))
      .sort((a, b) => b.hits - a.hits || (a.agent < b.agent ? -1 : 1))
      .slice(0, 20)
  };

  return {
    status: linesParsed ? "ready" : "empty",
    summary,
    bots: [...bots.values()]
      .map(({ paths, ...bot }) => ({ ...bot, uniqueUrls: paths.size }))
      .sort((a, b) => b.hits + b.spoofed - (a.hits + a.spoofed) || (a.name < b.name ? -1 : 1)),
    googlebot: {
      topUrls: topEntries(googlePaths).map(([path, value]) => ({ path, ...value })),
      errorUrls: errorPaths
        .sort((a, b) => b[1].hits - a[1].hits)
        .slice(0, TOP_LIMIT)
        .map(([path, value]) => ({ path, ...value })),
      notCrawled: notCrawled.slice(0, TOP_LIMIT),
      orphans: orphans.slice(0, TOP_LIMIT)
    },
    purposes: purposeFunnel(
      [...purposeHits.entries()].map(([key, hits]) => {
        const [crawler, path] = key.split("\n");
        return { crawler, path, hits };
      })
    ),
    agentBrowsers: agentBrowsers.rows(),
    findings: logFindings({
      google,
      errorPaths,
      redirectPaths,
      paramHits,
      nextParamHits,
      notCrawled,
      orphans,
      windowDays,
      bots,
      signedAgents,
      agentBrowsers: agentBrowsers.rows()
    }),
    links: {
      referrers: [...referrers.values()]
        .sort((a, b) => b.hits - a.hits || (a.domain < b.domain ? -1 : 1))
        .slice(0, 50)
        .map((row) => ({ domain: row.domain, hits: row.hits, topPath: row.topPath })),
      aiReferrals: [...aiReferrals.entries()]
        .map(([engine, visits]) => ({ engine, visits }))
        .sort((a, b) => b.visits - a.visits),
      aiPaths: [...aiPaths.values()]
        .sort((a, b) => b.hits - a.hits || (a.path < b.path ? -1 : 1))
        .slice(0, TOP_LIMIT)
        .map((row) => ({ path: row.path, hits: row.hits, bots: [...row.bots].sort() }))
    }
  };
}

function refererHost(value) {
  if (!value || value === "-") return "";
  try {
    return new URL(value).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function countReferer(entry, site, referrers, aiReferrals) {
  if (entry.status >= 400 || entry.method !== "GET") return;
  const host = refererHost(entry.referer);
  const domain = registrableDomain(host);
  if (!domain || domain === site) return;
  const engine = aiReferrerName(host);
  if (engine) {
    aiReferrals.set(engine, (aiReferrals.get(engine) || 0) + 1);
    return;
  }
  const row = referrers.get(domain) || { domain, hits: 0, topPath: entry.path };
  row.hits += 1;
  referrers.set(domain, row);
}

function list(items, limit = 5) {
  const shown = items.slice(0, limit).join(", ");
  return items.length > limit ? `${shown} and ${items.length - limit} more` : shown;
}

const share = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

function logFindings({
  google,
  errorPaths,
  redirectPaths,
  paramHits,
  nextParamHits,
  notCrawled,
  orphans = [],
  windowDays,
  bots,
  signedAgents = new Map(),
  agentBrowsers = []
}) {
  const findings = [];
  if (orphans.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Googlebot crawls pages your site doesn't link to",
      why: "Google still knows and visits these pages, usually from an old sitemap, a past menu or links on other sites, but none of the pages in your last full audit links to them. With no internal links they get no authority from the rest of the site and slowly lose rankings, or they are leftovers that should redirect.",
      evidence: `${orphans.length} page${orphans.length === 1 ? "" : "s"} Googlebot fetched with a 200 that no audited page links to: ${list(
        orphans
          .slice(0, 5)
          .map(
            (row) =>
              `${row.path} (${row.hits} hit${row.hits === 1 ? "" : "s"}${row.lastSeen ? `, last ${row.lastSeen.slice(0, 10)}` : ""})`
          )
      )}.`,
      fix: "Link to each page that still matters from two or three related pages. Redirect the ones that are out of date to their closest current page, or let them return 404 or 410.",
      acceptance: "None of the listed pages shows up here after the next audit and log upload.",
      source: "https://developers.google.com/search/docs/crawling-indexing/links-crawlable",
      confidence: "needs-review",
      effort: "30-90 min",
      workType: "content"
    });
  }
  if (agentBrowsers.length) {
    const blocked = agentBrowsers.reduce((sum, row) => sum + row.blocked, 0);
    const steps = agentBrowsers.reduce(
      (sum, row) => ({
        product: sum.product + row.steps.product,
        cart: sum.cart + row.steps.cart,
        checkout: sum.checkout + row.steps.checkout
      }),
      { product: 0, cart: 0, checkout: 0 }
    );
    findings.push({
      type: "issue",
      severity: blocked ? "warning" : "notice",
      title: blocked
        ? "Your site blocks AI shopping agents that browse like Chrome"
        : "AI shopping agents browse your site like Chrome",
      why: "Agents such as ChatGPT agent, Perplexity Comet and Claude for Chrome load pages in a real Chrome browser for a person who asked them to research or buy. They look like ordinary visitors in analytics, so they are only seen by their Web Bot Auth signature or their agent token. When a firewall, bot rule or CAPTCHA stops them, the purchase they were sent to make goes elsewhere.",
      evidence: `${list(agentBrowsers.map((row) => `${row.agent} (${row.hits})`))}: ${steps.product} product page, ${steps.cart} cart and ${steps.checkout} checkout request${steps.checkout === 1 ? "" : "s"}${blocked ? `; ${blocked} were refused with 401, 403 or 429` : ""}.`,
      fix: blocked
        ? "Allow signed agents (Web Bot Auth, for example Cloudflare's Signed Agents) through your bot rules and CAPTCHA on product, cart and checkout pages, and keep prices, stock and shipping in plain HTML and Product structured data."
        : "Keep product, cart and checkout pages working without CAPTCHAs for signed agents, and keep prices, stock and shipping in plain HTML and Product structured data so agents read them right.",
      source: "https://developers.cloudflare.com/bots/concepts/bot/signed-agents/",
      confidence: "verified",
      effort: "15-60 min",
      workType: "config"
    });
  }
  if (signedAgents.size) {
    const rows = [...signedAgents.entries()].sort((a, b) => b[1] - a[1]);
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Signed AI agents visit your site",
      why: "These requests carried a Signature-Agent header, the Web Bot Auth standard that lets a bot prove who it is with a signature instead of an IP list. Your CDN can check the signature against the agent's published keys, so you can let real agents in by name while fakes that only copy the user agent stay out. We only read the header here; we don't check the signature itself.",
      evidence: `${rows.reduce((sum, [, hits]) => sum + hits, 0)} signed request${rows.length === 1 && rows[0][1] === 1 ? "" : "s"} from ${list(rows.map(([agent, hits]) => `${agent} (${hits})`))}.`,
      fix: "If your firewall or CDN blocks bots, allow verified Web Bot Auth agents (Cloudflare's Verified Bots and Signed Agents do this) rather than allowing by user agent, which anyone can fake.",
      source: "https://developers.cloudflare.com/bots/reference/bot-verification/web-bot-auth/",
      confidence: "verified",
      effort: "5-15 min",
      workType: "config"
    });
  }
  const hits = google?.hits || 0;
  if (errorPaths.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Googlebot gets errors on URLs it crawls",
      why: "Every crawl spent on a broken URL is one not spent on a page you want found, and repeated server errors make Google slow down crawling the whole site.",
      evidence: `${errorPaths.length} URL${errorPaths.length === 1 ? "" : "s"} last answered Googlebot with an error: ${list(
        errorPaths.map(([path, value]) => `${path} (${value.status}, ${value.hits} hit${value.hits === 1 ? "" : "s"})`)
      )}.`,
      fix: "Fix pages that should work. For pages that are gone, return 404 or 410, or 301 them to the closest live page, and remove links to them.",
      acceptance: "A fresh log shows Googlebot getting 200 or a deliberate 404/410 on every URL it requests."
    });
  }
  const redirectHits = redirectPaths.reduce((sum, [, value]) => sum + value.hits, 0);
  if (hits >= 20 && share(redirectHits, hits) >= 10) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Googlebot spends crawls on redirects",
      why: "Redirects cost Google an extra request each time. Links, sitemaps and canonicals that point straight at the final URL save that crawl budget.",
      evidence: `${share(redirectHits, hits)}% of Googlebot requests (${redirectHits} of ${hits}) got a redirect, for example ${list(
        redirectPaths.map(([path]) => path),
        3
      )}.`,
      fix: "Update internal links, the sitemap and canonical tags to the final URLs.",
      acceptance: "Under 10% of Googlebot requests get a redirect in a fresh log."
    });
  }
  const nextShare = share(nextParamHits, hits);
  if (hits >= 20 && nextParamHits >= 10 && nextShare >= 5) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Googlebot spends crawls on Next.js _rsc and dpl variants",
      why: "Next.js adds ?_rsc= to React Server Component requests and ?dpl= to deployment-pinned assets. Googlebot follows them, and each variant costs a crawl that adds no page worth indexing.",
      evidence: `${nextShare}% of Googlebot requests (${nextParamHits} of ${hits}) were for ?_rsc= or ?dpl= URLs.`,
      fix: "Add Disallow: /*?_rsc= and Disallow: /*?dpl= to robots.txt (or the matching &-forms), and make sure canonical tags point at the clean URL.",
      acceptance: "Under 5% of Googlebot requests are for _rsc or dpl variants in a fresh log.",
      source: "https://github.com/vercel/next.js/discussions/61850"
    });
  }
  if (hits >= 20 && share(paramHits - nextParamHits, hits) >= 20) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Googlebot spends crawls on parameter URLs",
      why: "Filter, sort and tracking parameters create endless URL variations that use up crawl budget without adding pages worth indexing.",
      evidence: `${share(paramHits, hits)}% of Googlebot requests (${paramHits} of ${hits}) were for URLs with a query string.`,
      fix: "Stop linking to parameter variations, canonicalise them to the clean URL, and block pure tracking or sort parameters in robots.txt if they never change content.",
      acceptance: "Under 20% of Googlebot requests are for parameter URLs in a fresh log."
    });
  }
  if (notCrawled.length && hits) {
    findings.push({
      type: "issue",
      severity: windowDays >= 7 ? "warning" : "notice",
      title: "Googlebot did not crawl pages from your audit",
      why: "A page Google hasn't crawled recently can't be updated in search. Pages missed for a week or more usually lack internal links or a sitemap entry.",
      evidence: `In ${windowDays || "under 1"} day${windowDays === 1 ? "" : "s"} of logs, Googlebot never requested ${notCrawled.length} indexable page${
        notCrawled.length === 1 ? "" : "s"
      } the audit found: ${list(notCrawled)}.`,
      fix: "Link to these pages from pages Googlebot does crawl, list them in the sitemap, and request indexing in Search Console for the most important ones.",
      acceptance: "A fresh log over at least 7 days shows Googlebot requesting each of these pages."
    });
  }
  if (google?.spoofed) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Fake Googlebot traffic",
      why: "Scrapers pretend to be Googlebot to get past blocks. They don't help your rankings, and letting them through costs bandwidth.",
      evidence: `${google.spoofed} request${google.spoofed === 1 ? "" : "s"} claimed to be Googlebot from IP addresses outside Google's published Googlebot ranges. They are left out of every other number here.`,
      fix: "Have your firewall or CDN verify Googlebot by IP (Cloudflare's verified bots list does this) before trusting the user agent.",
      acceptance: "Requests with a Googlebot user agent come only from Google's published ranges."
    });
  }
  const answerBots = [...bots.values()].filter((bot) => bot.answers && bot.hits > 0);
  const answerErrors = answerBots.filter((bot) => bot.statuses["4xx"] + bot.statuses["5xx"] > bot.hits / 2);
  if (answerErrors.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "AI answer crawlers are being refused",
      why: "ChatGPT, Perplexity and Claude can only cite pages their crawlers can fetch. Most of their requests here failed, often because a firewall rule blocks them.",
      evidence: answerErrors
        .map(
          (bot) => `${bot.name}: ${bot.statuses["4xx"] + bot.statuses["5xx"]} of ${bot.hits} requests got 4xx or 5xx`
        )
        .join("; ")
        .concat("."),
      fix: "Allow these crawlers in your firewall or CDN bot settings. If you only want to block AI training, block GPTBot and ClaudeBot instead.",
      acceptance: "A fresh log shows answer crawlers getting 200 on your public pages."
    });
  }
  return findings;
}
