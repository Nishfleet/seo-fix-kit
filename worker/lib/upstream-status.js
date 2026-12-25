import { cleanText } from "../../shared/text.js";
import { safeFetch } from "../../shared/url-safety.js";

export const UPSTREAMS = Object.freeze([
  { key: "cloudflare", name: "Cloudflare", affects: "the whole site", base: "https://www.cloudflarestatus.com" },
  { key: "dodo", name: "Dodo Payments", affects: "checkout and billing", rss: "https://status.dodopayments.com/rss" },
  { key: "openai", name: "OpenAI", affects: "ChatGPT answers in AI visibility", base: "https://status.openai.com" },
  {
    key: "anthropic",
    name: "Anthropic",
    affects: "Claude answers, translations and ad copy",
    base: "https://status.claude.com"
  },
  { key: "github", name: "GitHub", affects: "fix pull requests", base: "https://www.githubstatus.com" },
  {
    key: "google",
    name: "Google Cloud",
    affects: "Google sign-in for Search Console and Analytics, Gemini answers",
    feed: "https://status.cloud.google.com/incidents.json"
  }
]);

const POLL_MS = 14 * 60_000;
const TIMEOUT_MS = 10_000;
const INDICATORS = ["none", "minor", "major", "critical", "maintenance", "unknown"];
const GOOGLE_PRODUCTS = /gemini|vertex ai|identity|oauth|google cloud console|generative/i;
/** @type {Record<string, string>} */
const GOOGLE_SEVERITY = { high: "major", medium: "minor", low: "minor" };

/** @param {unknown} name @param {unknown} impact @param {unknown} url */
function incident(name, impact, url) {
  return {
    name: cleanText(name, 160),
    impact: cleanText(impact, 20),
    url: /^https:\/\//.test(String(url || "")) ? cleanText(url, 300) : ""
  };
}

/** @param {any} status @param {any} unresolved */
export function parseStatuspage(status, unresolved) {
  const indicator = INDICATORS.includes(status?.status?.indicator) ? status.status.indicator : "unknown";
  const incidents = (Array.isArray(unresolved?.incidents) ? unresolved.incidents : [])
    .slice(0, 3)
    .map((/** @type {any} */ item) => incident(item?.name, item?.impact, item?.shortlink));
  return { indicator, description: cleanText(status?.status?.description || "", 160), incidents };
}

const RSS_ACTIVE_MS = 3 * 60 * 60_000;
/** @type {Record<string, string>} */
const RSS_ENTITIES = { amp: "&", lt: "<", gt: ">" };

/** @param {string} item @param {string} tag @returns {string} */
function rssField(item, tag) {
  const match = item.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`));
  return (match?.[1] || "")
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/&(amp|lt|gt);/g, (_, /** @type {string} */ name) => RSS_ENTITIES[name])
    .trim();
}

/** @param {unknown} xml @param {number} [now] */
export function parseRssIncidents(xml, now = Date.now()) {
  if (!/<rss[\s>]/.test(String(xml || ""))) {
    return { indicator: "unknown", description: "Status feed was unreadable.", incidents: [] };
  }
  const recent = (String(xml).match(/<item>[\s\S]*?<\/item>/g) || [])
    .map((item) => ({
      title: rssField(item, "title"),
      link: rssField(item, "link"),
      at: Date.parse(rssField(item, "pubDate"))
    }))
    .filter((item) => /^incident:/i.test(item.title) && Number.isFinite(item.at) && now - item.at <= RSS_ACTIVE_MS);
  if (!recent.length)
    return { indicator: "none", description: "No incident posted in the last 3 hours", incidents: [] };
  return {
    indicator: "minor",
    description: `${recent.length} incident${recent.length === 1 ? "" : "s"} posted in the last 3 hours`,
    incidents: recent.slice(0, 3).map((item) => incident(item.title.replace(/^incident:\s*/i, ""), "minor", item.link))
  };
}

/** @param {unknown} list */
export function parseGoogleIncidents(list) {
  if (!Array.isArray(list)) return { indicator: "unknown", description: "Status feed was unreadable.", incidents: [] };
  const active = list.filter(
    (/** @type {any} */ item) =>
      item &&
      !item.end &&
      (item.affected_products || []).some((/** @type {any} */ product) =>
        GOOGLE_PRODUCTS.test(String(product?.title || ""))
      )
  );
  if (!active.length) return { indicator: "none", description: "All Systems Operational", incidents: [] };
  /** @param {string} value */
  const rank = (value) => INDICATORS.indexOf(GOOGLE_SEVERITY[value] || "minor");
  const worst = active.reduce((top, item) => (rank(item.severity) > rank(top.severity) ? item : top), active[0]);
  return {
    indicator: GOOGLE_SEVERITY[worst.severity] || "minor",
    description: `${active.length} active incident${active.length === 1 ? "" : "s"}`,
    incidents: active
      .slice(0, 3)
      .map((item) =>
        incident(
          item.external_desc,
          GOOGLE_SEVERITY[item.severity] || "minor",
          item.uri ? `https://status.cloud.google.com/${String(item.uri).replace(/^\/+/, "")}` : ""
        )
      )
  };
}

/** @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher @param {string} url @param {string} [read]
 * @returns {Promise<any>}
 */
async function getFeed(fetcher, url, read = "json") {
  const response = await fetcher(url, {
    headers: {
      accept: read === "json" ? "application/json" : "application/rss+xml",
      "user-agent": "SEOFixKit-StatusWatch/1.0"
    },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return read === "json" ? response.json() : response.text();
}

/** @param {{ feed?: string, rss?: string, base?: string }} upstream
 * @param {(input: string, init?: RequestInit) => Promise<Response>} fetcher
 * @param {number} now
 */
async function readFeed(upstream, fetcher, now) {
  if (upstream.feed) return parseGoogleIncidents(await getFeed(fetcher, upstream.feed));
  if (upstream.rss) return parseRssIncidents(await getFeed(fetcher, upstream.rss, "text"), now);
  const status = await getFeed(fetcher, `${upstream.base}/api/v2/status.json`);
  const unresolved =
    status?.status?.indicator && status.status.indicator !== "none"
      ? await getFeed(fetcher, `${upstream.base}/api/v2/incidents/unresolved.json`).catch(() =>
          getFeed(fetcher, `${upstream.base}/api/v2/summary.json`).catch(() => null)
        )
      : null;
  return parseStatuspage(status, unresolved);
}

/** @param {Env | null | undefined} env
 * @param {{ fetcher?: (input: string, init?: RequestInit) => Promise<Response>, now?: number }} [options]
 * @returns {Promise<Array<{ provider: string, indicator: string }>>}
 */
export async function pollUpstreamStatus(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!env?.WAITLIST_DB) return [];
  const iso = new Date(now).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT provider, indicator, checked_at FROM upstream_status`
  ).all();
  const previous = new Map(
    /** @type {Array<{ provider: string, indicator: string, checked_at: string | null }>} */ (results).map((row) => [
      row.provider,
      row
    ])
  );
  const due = UPSTREAMS.filter((upstream) => {
    const checked = Date.parse(previous.get(upstream.key)?.checked_at || "");
    return !Number.isFinite(checked) || now - checked >= POLL_MS;
  });
  const states = await Promise.all(
    due.map(async (upstream) => {
      try {
        return { upstream, ...(await readFeed(upstream, fetcher, now)) };
      } catch (error) {
        return {
          upstream,
          indicator: "unknown",
          description: cleanText(
            `Status feed did not answer: ${/** @type {{ message?: string } | null | undefined} */ (error)?.message || "error"}`,
            160
          ),
          incidents: []
        };
      }
    })
  );
  if (!states.length) return [];
  await env.WAITLIST_DB.batch(
    states.map((state) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO upstream_status (provider, indicator, description, incidents_json, checked_at, changed_at)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (provider) DO UPDATE SET indicator = excluded.indicator,
          description = excluded.description, incidents_json = excluded.incidents_json, checked_at = excluded.checked_at,
          changed_at = CASE WHEN upstream_status.indicator = excluded.indicator THEN upstream_status.changed_at
          ELSE excluded.changed_at END`
      ).bind(state.upstream.key, state.indicator, state.description, JSON.stringify(state.incidents), iso, iso)
    )
  );
  return states.map(({ upstream, indicator }) => ({ provider: upstream.key, indicator }));
}

/** @param {string | null | undefined} text @returns {any[]} */
function parseIncidents(text) {
  try {
    const list = JSON.parse(text || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** @typedef {{ key: string, name: string, affects: string, indicator: string, description: string, incidents: any[], checkedAt: string, since: string }} UpstreamRow */

/** @param {Env} env @returns {Promise<UpstreamRow[]>} */
export async function readUpstreamStatus(env) {
  try {
    const { results = [] } = await env.WAITLIST_DB.prepare(
      `SELECT provider, indicator, description, incidents_json, checked_at, changed_at FROM upstream_status`
    ).all();
    const rows = new Map(
      /** @type {Array<{ provider: string, indicator: string, description: string, incidents_json: string | null, checked_at: string, changed_at: string }>} */ (
        results
      ).map((row) => [row.provider, row])
    );
    return UPSTREAMS.filter((upstream) => rows.has(upstream.key)).map((upstream) => {
      const row = /** @type {NonNullable<ReturnType<typeof rows.get>>} */ (rows.get(upstream.key));
      const incidents = parseIncidents(row.incidents_json);
      return {
        key: upstream.key,
        name: upstream.name,
        affects: upstream.affects,
        indicator: row.indicator,
        description: row.description,
        incidents,
        checkedAt: row.checked_at,
        since: row.changed_at
      };
    });
  } catch {
    return [];
  }
}

/** @param {UpstreamRow[]} [rows] @returns {UpstreamRow[]} */
export const upstreamTrouble = (rows = []) => rows.filter((row) => !["none", "unknown"].includes(row.indicator));

/** @param {UpstreamRow[]} [rows] @returns {string[]} */
export function upstreamDigestLines(rows = []) {
  return rows
    .filter((row) => row.indicator !== "none")
    .map((row) =>
      row.indicator === "unknown"
        ? `${row.name}: status feed unreadable (${row.description}).`
        : `${row.name} (${row.affects}): ${row.description || row.indicator}${
            row.incidents[0]?.name ? `, ${row.incidents[0].name}` : ""
          }, since ${String(row.since).slice(0, 16).replace("T", " ")} UTC.`
    );
}
