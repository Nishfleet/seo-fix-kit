import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";
import { registrableDomain } from "../../shared/link-graph.js";
import {
  DAILY_DEPTH,
  QUEUED_PAGE_COST_USD,
  SEARCH_CONSOLE_CHECKS_PER_DAY,
  SEARCH_CONSOLE_MOVE
} from "../../shared/rank-plan.js";
import { ENGINE_LABELS, EXTRA_ENGINES, engineMarket, engineOfMarket, enginePages } from "../../shared/rank-engines.js";
import { PLACE_KIND, matchPlace, placeCodeOfMarket, placeLabel, placeMarket } from "../../shared/rank-places.js";
import { languageCode, positionOf } from "../../shared/rank-tracking.js";
import { hasRankMoves, rankDrops, rankMoves } from "../../shared/serp-insights.js";
import { devicePlan, mobileMarket } from "../../shared/rank-devices.js";
import { cleanText } from "../../shared/text.js";
import { runBounded } from "./bounded.js";
import { siteMarket } from "./site-market.js";
import { dataForSeoOn, rankDevicesFor, rankPlaceFor, rankPlanFor } from "./rank-settings.js";
import { searchConsoleKeywordMoves } from "./google.js";
import { alertRules, previousFor, readSerpSnapshots, recordSerpSnapshots } from "./serp-snapshots.js";
import { monthlyAllowance, paidPlanKey, recordSpend } from "./spend-budget.js";
import { deliverRankAlerts } from "./rank-alerts.js";
import { parseJson } from "./text.js";
import { safeFetch } from "../../shared/url-safety.js";
import { trustedAccessMode } from "./founder-access.js";

/** @typedef {(input: string, init?: RequestInit) => Promise<Response>} RankFetcher */
/** @typedef {{ take(cost: number, vendor?: string): Promise<boolean>, refund(cost: number, vendor?: string): void, calls: number, used: number }} RankAllowance The part of a spend-budget allowance rank checks use */
/** @typedef {{ code: number, name: string }} RankPlace */
/** @typedef {{ position: number, url: string, domain: string }} QueuedHit */
/** @typedef {{ keyword: string, checkedAt: string, position: number, url: string, organic: QueuedHit[], depth: number }} QueuedSnapshot */
/** @typedef {{ task_id: string, owner_email: string, site_domain: string, market: string, keyword: string, depth: number | null, kind: string, posted_at: string }} RankTaskRow */
/** @typedef {{ ownerEmail: string, domain: string, market: string, daily: boolean, snapshots: QueuedSnapshot[] }} CollectGroup */
/** @typedef {{ ownerEmail: string, domain: string, market: string, keywords: unknown[] | null | undefined, depth: number, kind: string, allowance: RankAllowance | null | undefined, device?: string, engine?: string, place?: RankPlace | null, mobileShare?: boolean }} QueueRequest */
/** @typedef {{ fetcher?: RankFetcher, now?: number }} RankRunOptions */

/** @typedef {Record<string, (typeof KEYWORD_MARKETS)["US"] | undefined>} MarketTable */
const MARKETS = /** @type {MarketTable} */ (KEYWORD_MARKETS);
const ENGINE_NAMES = /** @type {Record<string, string | undefined>} */ (ENGINE_LABELS);

const SERP_API = "https://api.dataforseo.com/v3/serp";
const DAILY_MOBILE_KIND = "daily-mobile";
/** @param {string} engine */
const apiFor = (engine) => `${SERP_API}/${EXTRA_ENGINES.includes(engine) ? engine : "google"}/organic`;
/** @param {string} engine @param {number} depth */
export const engineCost = (engine, depth) => Number((enginePages(engine, depth) * QUEUED_PAGE_COST_USD).toFixed(6));
const POST_BATCH = 100;
const COLLECT_LIMIT = 300;
const COLLECT_CONCURRENCY = 6;
const MIN_WAIT_MS = 60_000;
const GIVE_UP_MS = 26 * 3_600_000;
const REPEAT_MS = 20 * 3_600_000;
const DAILY_SITES_PER_RUN = 40;
const TIMEOUT_MS = 30_000;
const PENDING_CODES = new Set([40601, 40602]);

/** @param {Partial<Env> | null | undefined} env */
export const rankQueueOn = (env) => dataForSeoOn(env) && String(env?.RANK_QUEUE ?? "").trim() !== "false";

/** @param {number} now */
const day = (now) => new Date(now).toISOString().slice(0, 10);

/** @param {Env} env */
function authHeader(env) {
  return `Basic ${btoa(`${String(env.DATAFORSEO_LOGIN).trim()}:${String(env.DATAFORSEO_PASSWORD).trim()}`)}`;
}

/** @param {any} payload DataForSEO task_get JSON (vendor JSON) @param {number} [depth] @returns {QueuedHit[]} */
export function parseQueuedOrganic(payload, depth = 100) {
  const items = payload?.tasks?.[0]?.result?.[0]?.items;
  return (Array.isArray(items) ? items : [])
    .filter((/** @type {any} */ row) => row?.type === "organic")
    .map((/** @type {any} */ row, /** @type {number} */ index) => ({
      position: Number(row.rank_group) || index + 1,
      url: String(row.url || ""),
      domain: registrableDomain(row.url)
    }))
    .filter((/** @type {QueuedHit} */ row) => row.domain && row.position <= depth)
    .sort((/** @type {QueuedHit} */ a, /** @type {QueuedHit} */ b) => a.position - b.position);
}

/** @param {Env} env @param {string} ownerEmail @param {string} domain @param {string} kind @param {number} now */
async function recentlyQueued(env, ownerEmail, domain, kind, now) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT keyword FROM rank_tasks WHERE owner_email = ? AND site_domain = ? AND kind = ? AND posted_at >= ? LIMIT 5000`
  )
    .bind(ownerEmail, domain, kind, new Date(now - REPEAT_MS).toISOString())
    .all()
    .catch(() => ({ results: [] }));
  return new Set((rows.results || []).map((row) => String(row.keyword).toLowerCase()));
}

/** @param {Env} env @param {QueueRequest} request @param {RankRunOptions} [options] @returns {Promise<{ queued: number, budgetSpent?: boolean }>} */
export async function queueRankChecks(
  env,
  {
    ownerEmail,
    domain,
    market,
    keywords,
    depth,
    kind,
    allowance,
    device = "desktop",
    engine = "google",
    place = null,
    mobileShare = false
  },
  { fetcher = safeFetch, now = Date.now() } = {}
) {
  if (!rankQueueOn(env) || !env.WAITLIST_DB || !ownerEmail || !domain || !allowance) return { queued: 0 };
  const skip = await recentlyQueued(env, ownerEmail, domain, kind, now);
  /** @type {string[]} */
  const wanted = [];
  for (const keyword of keywords || []) {
    const clean = cleanText(keyword, 200);
    const key = clean.toLowerCase();
    if (!clean || skip.has(key)) continue;
    skip.add(key);
    wanted.push(clean);
  }
  const cost = engineCost(engine, depth);
  const google = !EXTRA_ENGINES.includes(engine);
  const near = google && place?.code ? Number(place.code) : 0;
  const storedMarket = near
    ? placeMarket(market, near)
    : google && mobileShare
      ? mobileMarket(market)
      : engineMarket(market, google ? "google" : engine);
  /** @type {string[]} */
  const affordable = [];
  let budgetSpent = false;
  for (const keyword of wanted) {
    if (!(await allowance.take(cost, "dataforseo"))) {
      budgetSpent = true;
      break;
    }
    affordable.push(keyword);
  }
  const location = near || MARKETS[market]?.googleGeo || 2840;
  const language = languageCode(MARKETS[market]?.language);
  const postedAt = new Date(now).toISOString();
  let queued = 0;
  for (let start = 0; start < affordable.length; start += POST_BATCH) {
    const batch = affordable.slice(start, start + POST_BATCH);
    const response = await fetcher(`${apiFor(engine)}/task_post`, {
      method: "POST",
      headers: { authorization: authHeader(env), "content-type": "application/json" },
      body: JSON.stringify(
        batch.map((keyword) => ({
          keyword,
          location_code: location,
          language_code: language,
          device: google && !near && device === "mobile" ? "mobile" : "desktop",
          ...(google && !near && device === "mobile" ? { os: "android" } : {}),
          depth,
          ...(google ? { resolve_poisoned_results: false } : {}),
          tag: kind
        }))
      ),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    }).catch(() => null);
    const payload = response?.ok ? await response.json().catch(() => null) : null;
    const tasks = Array.isArray(payload?.tasks) ? payload.tasks : [];
    /** @type {D1PreparedStatement[]} */
    const inserts = [];
    tasks.forEach((/** @type {any} */ task, /** @type {number} */ index) => {
      if (Number(task?.status_code) !== 20100 || !task.id || !batch[index]) return;
      inserts.push(
        env.WAITLIST_DB.prepare(
          `INSERT OR IGNORE INTO rank_tasks (task_id, owner_email, site_domain, market, keyword, depth, kind, posted_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(String(task.id), ownerEmail, domain, storedMarket, batch[index], depth, kind, postedAt)
      );
    });
    if (inserts.length) await env.WAITLIST_DB.batch(inserts);
    queued += inserts.length;
    for (let left = batch.length - inserts.length; left > 0; left -= 1) allowance.refund(cost, "dataforseo");
  }
  return { queued, budgetSpent };
}

/** @param {Env} env @param {RankTaskRow} row @param {RankFetcher} fetcher @param {number} now @returns {Promise<{ status: string, snapshot?: QueuedSnapshot }>} */
async function collectOne(env, row, fetcher, now) {
  const response = await fetcher(
    `${apiFor(engineOfMarket(row.market))}/task_get/advanced/${encodeURIComponent(row.task_id)}`,
    {
      headers: { authorization: authHeader(env) },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    }
  ).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  const code = Number(payload?.tasks?.[0]?.status_code);
  if (code === 20000) {
    const organic = parseQueuedOrganic(payload, Number(row.depth) || 100);
    const own = positionOf(organic, row.site_domain);
    return {
      status: "done",
      snapshot: {
        keyword: row.keyword,
        checkedAt: new Date(now).toISOString(),
        position: own.position,
        url: own.url,
        organic,
        depth: Number(row.depth) || 100
      }
    };
  }
  const old = now - Date.parse(row.posted_at) > GIVE_UP_MS;
  if (!payload || PENDING_CODES.has(code)) return { status: old ? "failed" : "posted" };
  return { status: "failed" };
}

/** @param {Env} env @param {CollectGroup} group @param {QueuedSnapshot[]} fresh @param {number} now */
async function alertDailyDrops(env, group, fresh, now) {
  try {
    const [history, rules] = await Promise.all([
      readSerpSnapshots(env, group.ownerEmail, group.domain, { days: 90, now, market: group.market }),
      alertRules(env, group.ownerEmail, group.domain)
    ]);
    const seen = new Set(fresh.map((row) => `${row.keyword}\n${row.checkedAt}`));
    const older = history.filter((row) => !seen.has(`${row.keyword}\n${row.checkedAt}`));
    const previous = previousFor(older, fresh);
    const drops = rankDrops(previous, fresh, rules.dropBy);
    const moves = rankMoves(previous, fresh, rules);
    if (!drops.length && !hasRankMoves(moves)) return;
    const near = placeCodeOfMarket(group.market);
    const place = near ? await rankPlaceFor(env, group.ownerEmail, group.domain) : null;
    const mobile = String(group.market).endsWith(mobileMarket(""));
    const google = engineOfMarket(group.market) === "google" && !near;
    const device =
      mobile || (google && (await rankDevicesFor(env, group.ownerEmail, group.domain)) === "mobile")
        ? "mobile"
        : "desktop";
    const engineLabel = ENGINE_NAMES[engineOfMarket(group.market)];
    const label = place?.code === near ? placeLabel(place.name) : mobile ? `${engineLabel} (mobile)` : engineLabel;
    await deliverRankAlerts(env, group.ownerEmail, {
      drops,
      moves,
      threshold: rules.dropBy,
      email: {
        site: group.domain,
        engine: label,
        reportUrl: `${env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"}/beta`
      },
      payload: {
        url: `https://${group.domain}/`,
        site: group.domain,
        source: "daily",
        engine: engineOfMarket(group.market),
        device,
        ...(place?.code === near ? { place: place.name } : {})
      }
    });
  } catch (error) {
    console.error("Daily rank drops could not be checked", error);
  }
}

/** @param {Env} env @param {string} market @param {unknown} query @param {{ fetcher?: RankFetcher }} [options]
 * @returns {Promise<{ place: { code: number, name: string } | null, suggestions: unknown[], unavailable?: boolean }>} */
export async function findPlace(env, market, query, { fetcher = safeFetch } = {}) {
  if (!dataForSeoOn(env) || !MARKETS[market]) return { place: null, suggestions: [], unavailable: true };
  const response = await fetcher(`${SERP_API}/google/locations/${market.toLowerCase()}`, {
    headers: { authorization: authHeader(env) },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  }).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  const rows = payload?.tasks?.[0]?.result;
  if (!Array.isArray(rows)) return { place: null, suggestions: [], unavailable: true };
  return matchPlace(rows, query);
}

/** @param {Env} env @param {RankRunOptions} [options] */
export async function collectRankTasks(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!rankQueueOn(env) || !env.WAITLIST_DB) return { collected: 0 };
  const rows = /** @type {RankTaskRow[]} */ (
    (
      await env.WAITLIST_DB.prepare(
        `SELECT task_id, owner_email, site_domain, market, keyword, depth, kind, posted_at FROM rank_tasks
          WHERE status = 'posted' AND posted_at <= ? ORDER BY posted_at LIMIT ${COLLECT_LIMIT}`
      )
        .bind(new Date(now - MIN_WAIT_MS).toISOString())
        .all()
    ).results || []
  );
  if (!rows.length) return { collected: 0 };
  const outcomes = await runBounded(rows, COLLECT_CONCURRENCY, (row) =>
    collectOne(env, row, fetcher, now).catch(
      () => /** @type {{ status: string, snapshot?: undefined }} */ ({ status: "posted" })
    )
  );
  /** @type {Map<string, CollectGroup>} */
  const groups = new Map();
  /** @type {D1PreparedStatement[]} */
  const updates = [];
  rows.forEach((row, index) => {
    const outcome = outcomes[index];
    if (outcome.status === "posted") return;
    updates.push(
      env.WAITLIST_DB.prepare(`UPDATE rank_tasks SET status = ?, done_at = ? WHERE task_id = ?`).bind(
        outcome.status,
        new Date(now).toISOString(),
        row.task_id
      )
    );
    if (!outcome.snapshot) return;
    const key = `${row.owner_email}\n${row.site_domain}\n${row.market}`;
    const group = groups.get(key) || {
      ownerEmail: row.owner_email,
      domain: row.site_domain,
      market: row.market,
      daily: false,
      snapshots: []
    };
    group.daily ||=
      row.kind === "daily" ||
      row.kind === DAILY_MOBILE_KIND ||
      row.kind === "search-console" ||
      EXTRA_ENGINES.includes(row.kind) ||
      row.kind === PLACE_KIND;
    group.snapshots.push(outcome.snapshot);
    groups.set(key, group);
  });
  for (const group of groups.values()) {
    await recordSerpSnapshots(env, group.ownerEmail, group.domain, group.market, group.snapshots);
    if (group.daily) await alertDailyDrops(env, group, group.snapshots, now);
  }
  if (updates.length) await env.WAITLIST_DB.batch(updates);
  return { collected: updates.length };
}

/** @param {Env} env @param {RankRunOptions} [options] */
export async function queueDailyRankChecks(env, { fetcher = safeFetch, now = Date.now() } = {}) {
  if (!rankQueueOn(env) || !env.WAITLIST_DB) return { sites: 0 };
  const today = day(now);
  const sites =
    /** @type {{ owner_email: string, site_domain: string, market: string | null, access_mode: string | null, keywords_json: string | null }[]} */ (
      (
        await env.WAITLIST_DB.prepare(
          `SELECT owner_email, site_domain, market, access_mode, keywords_json FROM rank_daily_sites
          WHERE enabled = 1 AND (last_queued_day IS NULL OR last_queued_day < ?) LIMIT ${DAILY_SITES_PER_RUN}`
        )
          .bind(today)
          .all()
      ).results || []
    );
  let queued = 0;
  for (const site of sites) {
    const claimed = await env.WAITLIST_DB.prepare(
      `UPDATE rank_daily_sites SET last_queued_day = ? WHERE owner_email = ? AND site_domain = ? AND
        (last_queued_day IS NULL OR last_queued_day < ?)`
    )
      .bind(today, site.owner_email, site.site_domain, today)
      .run();
    if (Number(claimed?.meta?.changes || 0) !== 1) continue;
    const stored = String(site.access_mode || "");
    const plan = await paidPlanKey(env, site.owner_email, await trustedAccessMode(env, site.owner_email, stored));
    const limit = (await rankPlanFor(env, site.owner_email, plan, now)).daily;
    if (!limit) continue;
    const allowance = await monthlyAllowance(env, site.owner_email, plan, now);
    const all = /** @type {unknown[]} */ (parseJson(site.keywords_json, []));
    const devices = devicePlan(await rankDevicesFor(env, site.owner_email, site.site_domain), limit);
    const device = devices.primary;
    const market = await siteMarket(env, site.owner_email, site.site_domain);
    if (market !== site.market) await saveDailyMarket(env, site.owner_email, site.site_domain, market);
    const base = { ownerEmail: site.owner_email, domain: site.site_domain, market, allowance, device };
    const result = await queueRankChecks(
      env,
      { ...base, keywords: all.slice(0, devices.keywords), depth: DAILY_DEPTH, kind: "daily" },
      { fetcher, now }
    );
    queued += result.queued;
    if (devices.mobile && !result.budgetSpent) {
      const mobile = await queueRankChecks(
        env,
        {
          ...base,
          device: "mobile",
          mobileShare: true,
          keywords: all.slice(0, devices.mobile),
          depth: DAILY_DEPTH,
          kind: DAILY_MOBILE_KIND
        },
        { fetcher, now }
      );
      queued += mobile.queued;
    }
    const rest = all.slice(devices.keywords);
    const moved =
      rest.length && !result.budgetSpent
        ? await searchConsoleKeywordMoves(env, site.owner_email, site.site_domain, rest, {
            threshold: SEARCH_CONSOLE_MOVE,
            now
          }).catch(() => [])
        : [];
    if (moved.length) {
      const extra = await queueRankChecks(
        env,
        {
          ...base,
          keywords: moved.slice(0, SEARCH_CONSOLE_CHECKS_PER_DAY).map((row) => row.keyword),
          depth: DAILY_DEPTH,
          kind: "search-console"
        },
        { fetcher, now }
      );
      queued += extra.queued;
    }
    await recordSpend(env, site.owner_email, "dataforseo-rank-queue", allowance, now);
  }
  return { sites: sites.length, queued };
}

/** @param {Partial<Env>} env @param {string} ownerEmail @param {string} domain @returns {Promise<{ enabled: boolean, keywords: unknown[], lastQueuedDay: string | null }>} */
export async function dailyRankSettings(env, ownerEmail, domain) {
  const row = await env.WAITLIST_DB?.prepare(
    `SELECT enabled, keywords_json, last_queued_day FROM rank_daily_sites WHERE owner_email = ? AND site_domain = ?`
  )
    .bind(ownerEmail, domain)
    .first()
    .catch(() => null);
  return {
    enabled: Boolean(row?.enabled),
    keywords: parseJson(row?.keywords_json, []),
    lastQueuedDay: /** @type {string | null} */ (row?.last_queued_day || null)
  };
}

/** @param {Env} env @param {{ ownerEmail: string, accessMode?: string, domain: string, market: string, enabled: unknown, keywords?: unknown[] | null }} settings @param {number} [now] */
export async function saveDailyRankSettings(
  env,
  { ownerEmail, accessMode, domain, market, enabled, keywords },
  now = Date.now()
) {
  if (!enabled) {
    await env.WAITLIST_DB.prepare(
      `UPDATE rank_daily_sites SET enabled = 0, updated_at = ? WHERE owner_email = ? AND site_domain = ?`
    )
      .bind(new Date(now).toISOString(), ownerEmail, domain)
      .run();
    return;
  }
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rank_daily_sites (owner_email, site_domain, market, access_mode, keywords_json, enabled, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (owner_email, site_domain) DO UPDATE SET market = excluded.market,
        access_mode = excluded.access_mode, keywords_json = excluded.keywords_json, enabled = excluded.enabled,
        updated_at = excluded.updated_at`
  )
    .bind(
      ownerEmail,
      domain,
      market,
      accessMode === "founder-override" ? accessMode : "",
      JSON.stringify((keywords || []).slice(0, 500)),
      1,
      new Date(now).toISOString()
    )
    .run();
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @param {string} market */
export async function saveDailyMarket(env, ownerEmail, domain, market) {
  if (!env?.WAITLIST_DB || !market) return;
  await env.WAITLIST_DB.prepare(`UPDATE rank_daily_sites SET market = ? WHERE owner_email = ? AND site_domain = ?`)
    .bind(market, ownerEmail, domain)
    .run()
    .catch(() => null);
}

/** @param {Partial<Env> | null | undefined} env @param {string} ownerEmail @param {string} domain @param {string[] | null | undefined} keywords @param {string | null | undefined} market */
export async function refreshDailyKeywords(env, ownerEmail, domain, keywords, market) {
  if (!env?.WAITLIST_DB || !keywords?.length) return;
  await env.WAITLIST_DB.prepare(
    `UPDATE rank_daily_sites SET keywords_json = ?, market = COALESCE(?, market) WHERE owner_email = ? AND site_domain = ? AND enabled = 1`
  )
    .bind(JSON.stringify(keywords.slice(0, 500)), market || null, ownerEmail, domain)
    .run()
    .catch(() => null);
}
