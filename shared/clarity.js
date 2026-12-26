import { aiEngineOf } from "./real-visitors.js";

export const CLARITY_API = "https://www.clarity.ms/export-data/api/v1/project-live-insights";
export const CLARITY_PROJECT_DAILY_LIMIT = 10;
export const CLARITY_OUR_DAILY_CALLS = 6;
export const CLARITY_PULLS = Object.freeze([Object.freeze(["URL"]), Object.freeze(["Channel", "Source"])]);
export const CLARITY_KEEP_DAYS = 400;
export const CLARITY_WINDOW_DAYS = 28;
export const CLARITY_MAX_WINDOW_DAYS = 90;
export const CLARITY_MIN_PAGE_SESSIONS = 20;
export const CLARITY_OTHER_AI = "Other AI";
const DAY_MS = 86_400_000;
const MAX_PATHS_PER_DAY = 500;

export const CLARITY_FRICTION = Object.freeze({
  rage: {
    metric: "rageclickcount",
    column: "rage_click_sessions",
    label: "Rage clicks",
    threshold: 0.03,
    fix: "Visitors click the same spot again and again. Check what they expect to happen there: a slow button, a link that looks broken, or text styled like a link."
  },
  dead: {
    metric: "deadclickcount",
    column: "dead_click_sessions",
    label: "Dead clicks",
    threshold: 0.1,
    fix: "Visitors click things that do nothing. Make the element a real link or button, or stop it looking clickable."
  },
  quickback: {
    metric: "quickbackclick",
    column: "quickback_sessions",
    label: "Quick backs",
    threshold: 0.1,
    fix: "Visitors open this page and go straight back. Check that the title and description match what the page delivers, and put the answer near the top."
  },
  scriptError: {
    metric: "scripterrorcount",
    column: "script_error_sessions",
    label: "Script errors",
    threshold: 0.05,
    fix: "JavaScript errors break this page for some visitors. Open the browser console on the page and fix the error before it hides content from people and crawlers."
  },
  errorClick: {
    metric: "errorclickcount",
    column: "error_click_sessions",
    label: "Error clicks",
    threshold: 0.05,
    fix: "Clicks here set off a JavaScript error. Find the handler on the clicked element and fix it."
  },
  excessiveScroll: {
    metric: "excessivescroll",
    column: "excessive_scroll_sessions",
    label: "Excessive scrolling",
    threshold: 0.15,
    fix: "Visitors scroll up and down hunting for something. Add clear headings, a short summary up top or jump links."
  }
});

/** @type {readonly [string, RegExp][]} */
const AI_NAMES = Object.freeze([
  ["ChatGPT", /chatgpt|openai/],
  ["Copilot", /copilot/],
  ["Perplexity", /perplexity/],
  ["Gemini", /gemini|bard/],
  ["Claude", /claude|anthropic/],
  ["DeepSeek", /deepseek/],
  ["Grok", /grok/],
  ["Meta AI", /meta ?ai/],
  ["Mistral", /mistral/],
  ["You.com", /you\.com/]
]);

/** @param {unknown} value */
const squash = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
/** @param {unknown} value */
const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
};
/** @param {unknown} value */
const clean = (value, max = 120) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
/** @param {number} ms */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** @param {unknown} value */
export function cleanClarityToken(value) {
  const token = String(value ?? "")
    .trim()
    .replace(/^bearer\s+/i, "");
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length < 40 || token.length > 4000)
    return { error: "Paste the API token from Clarity: Settings, Data Export, Generate new API token." };
  return { token };
}

/** @param {unknown} token */
export const clarityTokenHint = (token) => `…${String(token).slice(-4)}`;

/** @param {string} token
 * @param {readonly string[]} [dimensions]
 * @param {number} [numOfDays] */
export function clarityRequest(token, dimensions = [], numOfDays = 1) {
  const url = new URL(CLARITY_API);
  url.searchParams.set("numOfDays", String(Math.min(3, Math.max(1, Math.round(numOfDays) || 1))));
  dimensions.slice(0, 3).forEach((dimension, index) => url.searchParams.set(`dimension${index + 1}`, dimension));
  return {
    url: url.toString(),
    init: { method: "GET", headers: { authorization: `Bearer ${token}`, accept: "application/json" } }
  };
}

/** @param {number} status
 * @param {unknown} payload Clarity's error body */
export function clarityError(status, payload) {
  if (status === 401 || status === 403)
    return {
      error: "Clarity didn’t accept that token. Generate a new one in Clarity: Settings, Data Export.",
      auth: true
    };
  if (status === 429)
    return {
      error: `Clarity’s limit of ${CLARITY_PROJECT_DAILY_LIMIT} exports a day for this project is used up. We’ll try again tomorrow.`
    };
  const body = /** @type {{ message?: unknown, error?: unknown } | null | undefined} @description any JSON */ (payload);
  const message = clean(body?.message || body?.error || "", 160);
  return { error: message ? `Clarity: ${message}` : `Clarity answered ${status}. We’ll try again later.` };
}

/** @param {unknown} value */
export function siteHost(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(String(value)) ? String(value) : `https://${value}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @typedef {Record<string, unknown>} ClarityEntry
 * @typedef {keyof typeof CLARITY_FRICTION} FrictionKind
 * @typedef {Record<FrictionKind, number> & { path: string, sessions: number, pageViews: number }} FrictionTotals
 * @typedef {FrictionTotals & { scrollWeight: number, scrollDepth: number, activeWeight: number,
 *   activeSeconds: number }} PageTally */

/** @param {ClarityEntry | null | undefined} entry
 * @param {string} name */
function dimensionOf(entry, name) {
  const wanted = squash(name);
  const key = Object.keys(entry || {}).find((candidate) => squash(candidate) === wanted);
  return key ? /** @type {ClarityEntry} @description it has this key */ (entry)[key] : undefined;
}

/** @param {unknown} payload */
function blocks(payload) {
  const wrapped = /** @type {{ metrics?: unknown } | null | undefined} @description any JSON */ (payload);
  const list = /** @type {({ metricName?: unknown, information?: unknown } | null)[]} @description checked below */ (
    Array.isArray(payload) ? payload : Array.isArray(wrapped?.metrics) ? wrapped.metrics : []
  );
  return list
    .filter((block) => block && typeof block === "object" && Array.isArray(block.information))
    .map((block) => {
      const found = /** @type {{ metricName?: unknown, information: ClarityEntry[] }} @description filtered above */ (
        block
      );
      return { metric: squash(found.metricName), rows: found.information };
    });
}

/** @param {unknown} value
 * @param {unknown} host */
export function pagePath(value, host) {
  try {
    const url = new URL(String(value));
    if (siteHost(url.hostname) !== siteHost(host)) return "";
    return (url.pathname.replace(/\/+$/, "") || "/").slice(0, 300);
  } catch {
    return "";
  }
}

/** @param {unknown} payload
 * @param {unknown} host */
export function parsePages(payload, host) {
  /** @type {Map<string, PageTally>} */
  const pages = new Map();
  let seen = 0;
  const pageFor = (/** @type {ClarityEntry} */ entry) => {
    const raw = dimensionOf(entry, "URL");
    if (raw === undefined) return null;
    seen += 1;
    const path = pagePath(raw, host);
    if (!path) return null;
    if (!pages.has(path)) {
      if (pages.size >= MAX_PATHS_PER_DAY) return null;
      pages.set(path, {
        path,
        sessions: 0,
        pageViews: 0,
        .../** @type {Record<FrictionKind, number>} @description one zero per kind */ (
          Object.fromEntries(Object.keys(CLARITY_FRICTION).map((key) => [key, 0]))
        ),
        scrollWeight: 0,
        scrollDepth: 0,
        activeWeight: 0,
        activeSeconds: 0
      });
    }
    return pages.get(path);
  };
  for (const block of blocks(payload)) {
    const friction = /** @type {FrictionKind | undefined} @description a key of the table */ (
      Object.entries(CLARITY_FRICTION).find(([, spec]) => spec.metric === block.metric)?.[0]
    );
    for (const entry of block.rows) {
      const page = pageFor(entry);
      if (!page) continue;
      if (block.metric === "traffic") {
        page.sessions += num(entry.totalSessionCount ?? entry.sessionsCount);
        page.pageViews += num(entry.pagesViews ?? entry.pageViews);
      } else if (friction) {
        const sessions = num(entry.sessionsCount);
        const share = Math.min(100, num(entry.sessionsWithMetricPercentage));
        page[friction] += Math.round((sessions * share) / 100);
      } else if (block.metric === "scrolldepth") {
        const weight = num(entry.sessionsCount) || 1;
        page.scrollDepth += num(entry.averageScrollDepth) * weight;
        page.scrollWeight += weight;
      } else if (block.metric === "engagementtime") {
        const weight = num(entry.sessionsCount) || 1;
        page.activeSeconds += num(entry.activeTime) * weight;
        page.activeWeight += weight;
      }
    }
  }
  const rows = [...pages.values()].map(({ scrollWeight, activeWeight, ...page }) => ({
    ...page,
    scrollDepth: scrollWeight ? Math.round((page.scrollDepth / scrollWeight) * 10) / 10 : null,
    activeSeconds: activeWeight ? Math.round((page.activeSeconds / activeWeight) * 10) / 10 : null
  }));
  return { rows, seen };
}

/** @param {unknown} channel
 * @param {unknown} source */
export function clarityAiEngine(channel, source) {
  const name = String(source ?? "").toLowerCase();
  const byHost = aiEngineOf(name.replace(/^https?:\/\//, "").split("/")[0], "");
  if (byHost) return byHost;
  const named = AI_NAMES.find(([, pattern]) => pattern.test(name));
  if (named) return named[0];
  return /^ai(platform|assistant|chat|search|referral|tools?)?s?$/.test(squash(channel)) ? CLARITY_OTHER_AI : "";
}

/** @param {unknown} payload */
export function parseChannels(payload) {
  /** @type {Map<string, { channel: string, source: string, engine: string, sessions: number }>} */
  const rows = new Map();
  for (const block of blocks(payload)) {
    if (block.metric !== "traffic") continue;
    for (const entry of block.rows) {
      const channel = clean(dimensionOf(entry, "Channel"), 60) || "Unknown";
      const source = clean(dimensionOf(entry, "Source"), 120) || "(none)";
      const key = `${channel}\u0000${source}`;
      const row = rows.get(key) || { channel, source, engine: clarityAiEngine(channel, source), sessions: 0 };
      row.sessions += num(entry.totalSessionCount ?? entry.sessionsCount);
      rows.set(key, row);
    }
  }
  return [...rows.values()].filter((row) => row.sessions > 0);
}

/** @param {number} now */
export const snapshotDay = (now) => isoDay(now - DAY_MS / 2);

/** @typedef {{ path: string, sessions?: unknown } & Partial<Record<FrictionKind, unknown>>} FrictionPage */

/** @param {FrictionPage[]} [pages]
 * @param {string} [host] */
export function frictionFindings(pages = [], host = "") {
  /** @type {{ weight: number, finding: { path: string, url: string, sessions: number, severity: string,
   *   problems: { kind: string, label: string, sessions: number, share: number }[], fix: string } }[]} */
  const findings = [];
  for (const page of pages) {
    const sessions = num(page.sessions);
    if (sessions < CLARITY_MIN_PAGE_SESSIONS) continue;
    const problems = Object.entries(CLARITY_FRICTION)
      .map(([kind, spec]) => {
        const affected = num(page[/** @type {FrictionKind} @description a key of the table */ (kind)]);
        const share = Math.min(1, affected / sessions);
        return { kind, label: spec.label, sessions: affected, share: Math.round(share * 1000) / 1000, spec };
      })
      .filter((problem) => problem.share >= problem.spec.threshold)
      .sort((a, b) => b.share / b.spec.threshold - a.share / a.spec.threshold);
    if (!problems.length) continue;
    const worst = problems[0].share / problems[0].spec.threshold;
    findings.push({
      weight: Math.round(problems.reduce((total, problem) => total + problem.sessions, 0)),
      finding: {
        path: page.path,
        url: host ? `https://${host}${page.path}` : page.path,
        sessions,
        severity: worst >= 2 ? "warning" : "notice",
        problems: problems.map(({ kind, label, sessions: affected, share }) => ({
          kind,
          label,
          sessions: affected,
          share
        })),
        fix: problems[0].spec.fix
      }
    });
  }
  return findings
    .sort((a, b) =>
      a.finding.severity === b.finding.severity ? b.weight - a.weight : a.finding.severity === "warning" ? -1 : 1
    )
    .map((entry) => entry.finding);
}

/** @typedef {{ day?: string, path: string, sessions?: unknown, page_views?: unknown } & Record<string, unknown>} PageDay
 * @typedef {{ day?: string, engine?: string | null, sessions?: unknown }} ChannelDay */

/** @param {{ pages?: PageDay[], channels?: ChannelDay[], host?: string, windowDays?: number }} [input] */
export function summarizeClarity({ pages = [], channels = [], host = "", windowDays = CLARITY_WINDOW_DAYS } = {}) {
  const days = [...new Set([...pages, ...channels].map((row) => row.day).filter(Boolean))].sort();
  /** @type {Map<string, FrictionTotals>} */
  const totals = new Map();
  for (const row of pages) {
    const entry = totals.get(row.path) || {
      path: row.path,
      sessions: 0,
      pageViews: 0,
      .../** @type {Record<FrictionKind, number>} @description one zero per kind */ (
        Object.fromEntries(Object.keys(CLARITY_FRICTION).map((key) => [key, 0]))
      )
    };
    entry.sessions += num(row.sessions);
    entry.pageViews += num(row.page_views);
    for (const [kind, spec] of Object.entries(CLARITY_FRICTION))
      entry[/** @type {FrictionKind} @description a key of the table */ (kind)] += num(row[spec.column]);
    totals.set(row.path, entry);
  }
  const engines = new Map();
  /** @type {Map<string | undefined, number>} */
  const daily = new Map();
  let sessions = 0;
  let aiSessions = 0;
  for (const row of channels) {
    const value = num(row.sessions);
    sessions += value;
    if (!row.engine) continue;
    aiSessions += value;
    engines.set(row.engine, (engines.get(row.engine) || 0) + value);
    daily.set(row.day, (daily.get(row.day) || 0) + value);
  }
  return {
    windowDays,
    from: days[0] || null,
    to: days.at(-1) || null,
    daysImported: days.length,
    sessions,
    ai: {
      sessions: aiSessions,
      engines: [...engines]
        .map(([engine, value]) => ({ engine, sessions: value }))
        .sort((a, b) => b.sessions - a.sessions || a.engine.localeCompare(b.engine)),
      daily: [...daily]
        .map(([day, value]) => ({ day, sessions: value }))
        .sort((a, b) =>
          /** @type {string} @description imported rows carry a day */ (a.day).localeCompare(
            /** @type {string} @description imported rows carry a day */ (b.day)
          )
        )
    },
    problems: frictionFindings([...totals.values()], host).slice(0, 25)
  };
}
