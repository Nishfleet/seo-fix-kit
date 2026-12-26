import { CRAWLERS, classifyCrawler, purposeFunnel } from "./log-file-analysis.js";

export const BEACON_MAX_HITS = 100;
export const BEACON_WINDOW_DAYS = 30;
const DAY_MS = 86_400_000;

const BOT_PATTERN =
  "GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-User|Claude-SearchBot|Google-Agent|Google-GeminiNotebook|Google-NotebookLM|MistralAI-User|meta-externalagent|meta-webindexer|meta-externalfetcher|PerplexityBot|Perplexity-User|Googlebot|bingbot|Applebot|Amzn-SearchBot|Amzn-User|Amazonbot|Bytespider|CCBot|DuckDuckBot|YandexBot|Baiduspider";

/** @typedef {{ day: string, crawler: string, hits?: number | string | null }} CrawlerDayRow */
/** @typedef {CrawlerDayRow & { path: string, status: number }} CrawlerHitRow */
/** @typedef {{ ua?: unknown, userAgent?: unknown, path?: unknown, status?: unknown, ts?: unknown }} BeaconHitInput */
/** @typedef {{ url?: string, finalUrl?: string, isHtml?: boolean }} CrawledPage */
/** @typedef {{ crawler: string, baseline: number, recent: number, lastDay: string }} SilentTotal */
/** @typedef {{ crawler: string, ai: boolean, answers: boolean, hits: number, paths: Set<string>, lastDay: string }} CrawlerTally */
/** @typedef {{ crawler: string, status: number, path: string, hits: number }} CrawlerErrorTally */
/** @typedef {{ path: string, hits: number, crawlers: Set<string>, answers: boolean }} ReadPageTally */

/** @param {{ hits?: unknown } | null} [body] the parsed beacon request body
 * @param {number} [now]
 * @returns {{ crawler: string, path: string, status: number, day: string }[]} */
export function cleanBeaconHits(body = {}, now = Date.now()) {
  const hits = Array.isArray(body?.hits) ? body.hits.slice(0, BEACON_MAX_HITS) : [];
  const rows = [];
  for (const item of hits) {
    /** @type {BeaconHitInput | null} */
    const hit = item && typeof item === "object" ? item : null;
    const crawler = classifyCrawler(String(hit?.ua || hit?.userAgent || "").slice(0, 500));
    if (!crawler) continue;
    let path = String(hit?.path || "/").slice(0, 300);
    if (!path.startsWith("/")) {
      try {
        path = new URL(path).pathname;
      } catch {
        continue;
      }
    }
    path = path.split(/[?#]/)[0] || "/";
    const status = Number(hit?.status);
    const time = Date.parse(String(hit?.ts || "")) || now;
    const day = new Date(Math.abs(time - now) > 2 * DAY_MS ? now : time).toISOString().slice(0, 10);
    rows.push({
      crawler: crawler.name,
      path,
      status: Number.isInteger(status) && status >= 100 && status < 600 ? status : 0,
      day
    });
  }
  return rows;
}

export const SILENT_BASELINE_DAYS = 7;
export const SILENT_QUIET_DAYS = 2;
export const SILENT_MIN_HITS = 14;
const WATCHED = new Set(CRAWLERS.filter((crawler) => crawler.search || crawler.answers).map((crawler) => crawler.name));

/** @param {number} now @param {number} back */
const dayOf = (now, back) => new Date(now - back * DAY_MS).toISOString().slice(0, 10);

/** @param {CrawlerDayRow[]} [rows] @param {{ now?: number }} [options] */
export function silentCrawlers(rows = [], { now = Date.now() } = {}) {
  const quietFrom = dayOf(now, SILENT_QUIET_DAYS - 1);
  const baselineFrom = dayOf(now, SILENT_QUIET_DAYS + SILENT_BASELINE_DAYS - 1);
  /** @type {Map<string, SilentTotal>} */
  const totals = new Map();
  let recentAny = 0;
  for (const row of rows) {
    const hits = Number(row.hits) || 0;
    if (!hits || row.day < baselineFrom) continue;
    if (row.day >= quietFrom) recentAny += hits;
    if (!WATCHED.has(row.crawler)) continue;
    const entry = totals.get(row.crawler) || { crawler: row.crawler, baseline: 0, recent: 0, lastDay: "" };
    if (row.day >= quietFrom) entry.recent += hits;
    else entry.baseline += hits;
    if (row.day > entry.lastDay) entry.lastDay = row.day;
    totals.set(row.crawler, entry);
  }
  return [...totals.values()]
    .filter((entry) => entry.baseline >= SILENT_MIN_HITS && entry.recent === 0)
    .map((entry) => ({
      crawler: entry.crawler,
      dailyBefore: Math.round(entry.baseline / SILENT_BASELINE_DAYS),
      lastDay: entry.lastDay,
      beaconStillSending: recentAny > 0
    }))
    .sort((a, b) => b.dailyBefore - a.dailyBefore || a.crawler.localeCompare(b.crawler));
}

const AI = new Set(CRAWLERS.filter((crawler) => crawler.ai).map((crawler) => crawler.name));
const ANSWERS = new Set(CRAWLERS.filter((crawler) => crawler.answers).map((crawler) => crawler.name));

/** @param {CrawlerHitRow[]} [rows]
 * @param {{ pages?: CrawledPage[], now?: number, citedUrls?: string[] | null }} [options] */
export function summarizeCrawlerHits(rows = [], { pages = [], now = Date.now(), citedUrls = null } = {}) {
  const since = new Date(now - BEACON_WINDOW_DAYS * DAY_MS).toISOString().slice(0, 10);
  const recent = rows.filter((row) => row.day >= since);
  /** @type {Map<string, CrawlerTally>} */
  const byCrawler = new Map();
  /** @type {Map<string, { day: string, ai: number, search: number }>} */
  const byDay = new Map();
  /** @type {Map<string, number>} */
  const aiPaths = new Map();
  /** @type {Map<string, CrawlerErrorTally>} */
  const errors = new Map();
  for (const row of recent) {
    const hits = Number(row.hits) || 0;
    const entry = byCrawler.get(row.crawler) || {
      crawler: row.crawler,
      ai: AI.has(row.crawler),
      answers: ANSWERS.has(row.crawler),
      hits: 0,
      paths: new Set(),
      lastDay: ""
    };
    entry.hits += hits;
    entry.paths.add(row.path);
    if (row.day > entry.lastDay) entry.lastDay = row.day;
    byCrawler.set(row.crawler, entry);
    const day = byDay.get(row.day) || { day: row.day, ai: 0, search: 0 };
    day[AI.has(row.crawler) ? "ai" : "search"] += hits;
    byDay.set(row.day, day);
    if (AI.has(row.crawler)) aiPaths.set(row.path, (aiPaths.get(row.path) || 0) + hits);
    if (row.status >= 400) {
      const key = `${row.crawler} ${row.status} ${row.path}`;
      const error = errors.get(key) || { crawler: row.crawler, status: row.status, path: row.path, hits: 0 };
      error.hits += hits;
      errors.set(key, error);
    }
  }
  const crawlers = [...byCrawler.values()]
    .map(({ paths, ...entry }) => ({ ...entry, pages: paths.size }))
    .sort((a, b) => Number(b.ai) - Number(a.ai) || b.hits - a.hits);
  /** @param {string | undefined} url */
  const pathOf = (url) => {
    try {
      return new URL(String(url)).pathname || "/";
    } catch {
      return "";
    }
  };
  const crawledPaths = [
    ...new Set(pages.filter((page) => page.isHtml !== false).map((page) => pathOf(page.finalUrl || page.url)))
  ];
  const neverByAi = crawledPaths.filter((path) => path && !aiPaths.has(path) && !aiPaths.has(path.replace(/\/$/, "")));
  return {
    status: recent.length ? "ready" : "waiting",
    windowDays: BEACON_WINDOW_DAYS,
    totals: {
      ai: crawlers.filter((entry) => entry.ai).reduce((sum, entry) => sum + entry.hits, 0),
      search: crawlers.filter((entry) => !entry.ai).reduce((sum, entry) => sum + entry.hits, 0)
    },
    crawlers,
    daily: [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day)),
    topAiPages: [...aiPaths.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([path, hits]) => ({ path, hits })),
    aiErrors: [...errors.values()]
      .filter((error) => AI.has(error.crawler))
      .sort((a, b) => b.hits - a.hits)
      .slice(0, 15),
    purposes: purposeFunnel(
      recent.filter((row) => !(row.status >= 400)),
      15
    ),
    silent: silentCrawlers(rows, { now }),
    neverCrawledByAi: neverByAi.slice(0, 20),
    neverCrawledByAiCount: neverByAi.length,
    crawledNeverCited: crawledNeverCited(recent, citedUrls)
  };
}

/** @param {{ ingestUrl: string, token: string }} beacon */
export function beaconSnippets({ ingestUrl, token }) {
  const constants = `const INGEST = ${JSON.stringify(ingestUrl)};\nconst TOKEN = ${JSON.stringify(token)};\nconst BOTS = /${BOT_PATTERN}/i;`;
  /** @param {string} statusExpr */
  const send = (statusExpr) =>
    `fetch(INGEST, {\n      method: "POST",\n      headers: { authorization: \`Bearer \${TOKEN}\`, "content-type": "application/json" },\n      body: JSON.stringify({ hits: [{ ua, path: url.pathname, status: ${statusExpr} }] })\n    }).catch(() => {})`;
  return {
    cloudflare: `// Cloudflare Worker: add a route for your site (example.com/*), then deploy.\n${constants}\n\nexport default {\n  async fetch(request, env, ctx) {\n    const response = await fetch(request);\n    const ua = request.headers.get("user-agent") || "";\n    if (BOTS.test(ua)) {\n      const url = new URL(request.url);\n      ctx.waitUntil(\n        ${send("response.status")}\n      );\n    }\n    return response;\n  }\n};\n`,
    nextjs: `// Next.js on Vercel: save as middleware.js (or middleware.ts) in the project root.\nimport { NextResponse } from "next/server";\n${constants}\n\nexport function middleware(request, event) {\n  const ua = request.headers.get("user-agent") || "";\n  if (BOTS.test(ua)) {\n    const url = request.nextUrl;\n    event.waitUntil(\n      ${send("0")}\n    );\n  }\n  return NextResponse.next();\n}\n`,
    netlify: `// Netlify: save as netlify/edge-functions/ai-crawlers.js\n${constants}\n\nexport default async (request, context) => {\n  const response = await context.next();\n  const ua = request.headers.get("user-agent") || "";\n  if (BOTS.test(ua)) {\n    const url = new URL(request.url);\n    context.waitUntil(\n      ${send("response.status")}\n    );\n  }\n  return response;\n};\n\nexport const config = { path: "/*" };\n`,
    wordpress: `<?php\n// WordPress: paste into a code snippets plugin, or your theme's functions.php.\nadd_action('shutdown', function () {\n  $ua = $_SERVER['HTTP_USER_AGENT'] ?? '';\n  if (!preg_match('/${BOT_PATTERN}/i', $ua)) return;\n  wp_remote_post(${JSON.stringify(ingestUrl)}, [\n    'blocking' => false,\n    'timeout' => 1,\n    'headers' => ['Authorization' => 'Bearer ' . ${JSON.stringify(token)}, 'Content-Type' => 'application/json'],\n    'body' => wp_json_encode(['hits' => [[\n      'ua' => $ua,\n      'path' => parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH),\n      'status' => http_response_code(),\n    ]]]),\n  ]);\n});\n`
  };
}

/** @param {string} path */
const trimPath = (path) => (path.length > 1 ? path.replace(/\/+$/, "") : path);

/** @param {CrawlerHitRow[]} [rows] @param {string[] | null} [citedUrls] @param {number} [limit] */
export function crawledNeverCited(rows = [], citedUrls = null, limit = 20) {
  if (!Array.isArray(citedUrls)) return null;
  /** @type {Map<string, number>} */
  const cited = new Map();
  for (const url of citedUrls) {
    let path;
    try {
      path = trimPath(new URL(url).pathname || "/");
    } catch {
      continue;
    }
    cited.set(path, (cited.get(path) || 0) + 1);
  }
  /** @type {Map<string, ReadPageTally>} */
  const read = new Map();
  for (const row of rows) {
    if (!AI.has(row.crawler) || Number(row.status) >= 400) continue;
    const path = trimPath(String(row.path || "/"));
    const entry = read.get(path) || { path, hits: 0, crawlers: new Set(), answers: false };
    entry.hits += Number(row.hits) || 0;
    entry.crawlers.add(row.crawler);
    entry.answers ||= ANSWERS.has(row.crawler);
    read.set(path, entry);
  }
  const never = [...read.values()]
    .filter((entry) => !cited.has(entry.path))
    .sort((a, b) => Number(b.answers) - Number(a.answers) || b.hits - a.hits)
    .map(({ crawlers, ...entry }) => ({ ...entry, crawlers: [...crawlers].sort() }));
  return {
    readPages: read.size,
    citedPages: [...read.keys()].filter((path) => cited.has(path)).length,
    count: never.length,
    pages: never.slice(0, limit)
  };
}
