import { CRAWLER_ENGINES, crawlToVisit } from "../../shared/crawl-referral.js";

const DAY_MS = 86_400_000;
const ANSWER_WINDOW_DAYS = 28;
const ANSWER_LOOKBACK_DAYS = 90;
export const AI_TRAFFIC_ROWS = 5000;
export const AI_ANSWER_ENGINES = Object.freeze({ google: "Google AI Overviews", bing: "Copilot" });

/** @typedef {{ source: string, day: string, impressions: number | null, clicks: number | null, citations: number | null, estimated: number | null, hours: number | null }} AnswerRow A gsc_ai_history row */
/** @param {number} ms */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
/** @param {unknown} host */
const bare = (host) =>
  String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
/** @param {unknown[]} list */
const marks = (list) => list.map(() => "?").join(", ");
/** @param {unknown} value */
const int = (value) => Math.round(Number(value) || 0);

/** @param {Env} env
 * @param {string} owner
 * @param {string[]} hosts
 * @param {string} since */
export async function crawlToVisitFor(env, owner, hosts, since, now = Date.now()) {
  const [hits, visits] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT day, crawler, SUM(hits) AS hits FROM crawler_hits WHERE owner_email = ? AND target_host IN (${marks(hosts)})
        AND day >= ? GROUP BY day, crawler LIMIT 2000`
    )
      .bind(owner, ...hosts, since)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT day, engine, SUM(views) AS views FROM rum_ai_visits WHERE owner_email = ? AND target_host IN
        (${marks(hosts)}) AND day >= ? GROUP BY day, engine LIMIT 2000`
    )
      .bind(owner, ...hosts, since)
      .all()
      .catch(() => ({ results: [] }))
  ]);
  return crawlToVisit(
    /** @type {Array<{ day: string, crawler: string, hits: number }>} */ (hits.results || []),
    /** @type {Array<{ day: string, engine: string, views: number }>} */ (visits.results || []),
    { now }
  );
}

/** @param {{ aiReferrals?: { sessions?: number, keyEvents?: number, sources?: Array<{ source?: string, sessions?: number, keyEvents?: number }> }, range?: unknown } | null | undefined} search */
function referralView(search) {
  const ai = search?.aiReferrals;
  if (!ai || !(Number(ai.sessions) > 0)) return null;
  return {
    sessions: int(ai.sessions),
    keyEvents: int(ai.keyEvents),
    engines: (ai.sources || [])
      .filter((/** @type {{ sessions?: number }} */ row) => Number(row?.sessions) > 0)
      .map((/** @type {{ source?: string, sessions?: number, keyEvents?: number }} */ row) => ({
        engine: String(row.source),
        sessions: int(row.sessions),
        keyEvents: int(row.keyEvents)
      })),
    range: search?.range || null
  };
}

/** @param {Env} env
 * @param {string} owner
 * @param {string[]} hosts
 * @param {number} now */
async function answerTotals(env, owner, hosts, now) {
  const { results = [] } = /** @type {D1Result<AnswerRow>} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT source, day, impressions, clicks, citations, estimated, hours FROM gsc_ai_history WHERE owner_email = ? AND
      target_host IN (${marks(hosts)}) AND day >= ? ORDER BY day`
    )
      .bind(owner, ...hosts, isoDay(now - ANSWER_LOOKBACK_DAYS * DAY_MS))
      .all()
  );
  /** @type {Partial<Record<string, { from: string, to: string, impressions: number, clicks: number, citations: number, estimated?: boolean }>>} */
  const answers = {};
  for (const source of Object.keys(AI_ANSWER_ENGINES)) {
    /** @param {AnswerRow} row */
    const partDay = (row) => Number(row.estimated) === 1 && row.hours !== null && row.hours !== undefined;
    const own = results.filter((row) => row.source === source);
    const whole = own.filter((row) => !partDay(row));
    if (!whole.length) continue;
    const to = whole[whole.length - 1].day;
    const from = isoDay(Date.parse(`${to}T00:00:00Z`) - (ANSWER_WINDOW_DAYS - 1) * DAY_MS);
    const days = own.filter((row) => row.day >= from && row.day <= to);
    /** @param {"impressions" | "clicks" | "citations"} key */
    const sum = (key) => days.reduce((total, row) => total + int(row[key]), 0);
    const totals = {
      from: days[0].day,
      to,
      impressions: sum("impressions"),
      clicks: sum("clicks"),
      citations: sum("citations"),
      ...(days.some((row) => Number(row.estimated) === 1) ? { estimated: true } : {})
    };
    if (source === "google" ? totals.impressions : totals.citations) answers[source] = totals;
  }
  return Object.keys(answers).length ? answers : null;
}

/** @param {Env} env
 * @param {string} owner
 * @param {string} host
 * @param {object} [report] */
export async function aiTrafficForReport(env, owner, host, report = {}, now = Date.now()) {
  const name = bare(host);
  if (!env.WAITLIST_DB || !owner || !name) return null;
  try {
    const hosts = [name, `www.${name}`];
    const [crawls, answers] = await Promise.all([
      crawlToVisitFor(env, owner, hosts, isoDay(now - 31 * DAY_MS), now),
      answerTotals(env, owner, hosts, now)
    ]);
    const referrals = referralView(
      /** @type {Parameters<typeof referralView>[0]} */ (
        /** @type {{ searchPerformance?: unknown } | undefined} */ (report)?.searchPerformance
      )
    );
    const crawlers = crawls.engines.length
      ? {
          windowDays: crawls.windowDays,
          engines: crawls.engines.map(({ engine, crawls: total, visits, ratio }) => ({
            engine,
            crawls: total,
            visits,
            ratio
          }))
        }
      : null;
    return referrals || crawlers || answers ? { referrals, crawlers, answers } : null;
  } catch (error) {
    console.error("ai traffic report", error);
    return null;
  }
}

/** @typedef {{ day: string, target_host: string, engine: string, crawls?: unknown, sessions?: unknown, impressions?: unknown, clicks?: unknown, citations?: unknown, estimated?: unknown }} TrafficDbRow */
/** @typedef {{ day: string, host: string, engine: string, sessions: number, crawls: number, ai_impressions: number, ai_clicks: number, ai_estimated: boolean, clarity_sessions: number }} AiTrafficRow */

/** @param {Env} env @param {string} owner @param {{ hosts?: string[], from?: string, to?: string, limit?: number, cleared?: boolean }} [options] */
export async function aiTrafficRows(
  env,
  owner,
  { hosts = [], from = "", to = "", limit = AI_TRAFFIC_ROWS, cleared = false } = {}
) {
  const where = `owner_email = ?${hosts.length ? ` AND target_host IN (${marks(hosts)})` : ""} AND day >= ? AND day <= ?`;
  /** @param {string} sql @returns {Promise<TrafficDbRow[]>} */
  const read = (sql) =>
    env.WAITLIST_DB.prepare(sql)
      .bind(owner, ...hosts, from || "0000", to || "9999", limit + 1)
      .all()
      .then((found) => /** @type {TrafficDbRow[]} */ (found.results || []));
  const sources = await Promise.all([
    read(
      `SELECT day, target_host, crawler AS engine, SUM(hits) AS crawls FROM crawler_hits WHERE ${where} GROUP BY day,
        target_host, crawler ORDER BY day LIMIT ?`
    ),
    read(
      `SELECT day, target_host, engine, SUM(views) AS sessions FROM rum_ai_visits WHERE ${where} GROUP BY day,
        target_host, engine ORDER BY day LIMIT ?`
    ),
    read(
      `SELECT day, target_host, source AS engine, impressions, clicks, citations, estimated FROM gsc_ai_history WHERE ${where}
        ORDER BY day LIMIT ?`
    ),
    cleared
      ? read(
          `SELECT day, target_host, source AS engine FROM gsc_ai_cleared c WHERE ${where} AND NOT EXISTS (SELECT 1 FROM
            gsc_ai_history h WHERE h.owner_email = c.owner_email AND h.target_host = c.target_host AND h.source =
            c.source AND h.day = c.day) ORDER BY day LIMIT ?`
        ).catch(() => /** @type {TrafficDbRow[]} */ ([]))
      : /** @type {TrafficDbRow[]} */ ([]),
    read(
      `SELECT day, target_host, engine, SUM(sessions) AS sessions FROM clarity_channels WHERE ${where} AND engine != ''
        GROUP BY day, target_host, engine ORDER BY day LIMIT ?`
    ).catch(() => /** @type {TrafficDbRow[]} */ ([]))
  ]);
  const cut = sources.filter((rows) => rows.length > limit).map((rows) => rows[limit - 1].day);
  const before = cut.length ? cut.sort()[0] : "";
  /** @type {Map<string, AiTrafficRow>} */
  const merged = new Map();
  /** @param {TrafficDbRow} row @param {string | undefined} engine @param {Record<string, unknown>} values */
  const add = (row, engine, values) => {
    if (!engine) return;
    const host = bare(row.target_host);
    const key = `${row.day}|${host}|${engine}`;
    const entry = merged.get(key) || {
      day: row.day,
      host,
      engine,
      sessions: 0,
      crawls: 0,
      ai_impressions: 0,
      ai_clicks: 0,
      ai_estimated: false,
      clarity_sessions: 0
    };
    for (const [name, value] of Object.entries(values))
      /** @type {Record<string, number>} */ (/** @type {unknown} */ (entry))[name] += int(value);
    merged.set(key, entry);
    return entry;
  };
  for (const row of sources[0])
    add(row, /** @type {Record<string, string | undefined>} */ (CRAWLER_ENGINES)[row.engine], { crawls: row.crawls });
  for (const row of sources[1]) add(row, row.engine, { sessions: row.sessions });
  for (const row of sources[2]) {
    const entry = add(row, /** @type {Record<string, string | undefined>} */ (AI_ANSWER_ENGINES)[row.engine], {
      ai_impressions: row.engine === "bing" ? row.citations : row.impressions,
      ai_clicks: row.clicks
    });
    if (entry && Number(row.estimated) === 1) entry.ai_estimated = true;
  }
  for (const row of sources[3])
    add(row, /** @type {Record<string, string | undefined>} */ (AI_ANSWER_ENGINES)[row.engine], {
      ai_impressions: 0,
      ai_clicks: 0
    });
  for (const row of sources[4]) add(row, row.engine, { clarity_sessions: row.sessions });
  const all = [...merged.values()].sort(
    (a, b) => a.day.localeCompare(b.day) || a.host.localeCompare(b.host) || a.engine.localeCompare(b.engine)
  );
  const whole = before ? all.filter((row) => row.day < before) : all;
  const rows = whole.length ? whole : all.filter((row) => row.day <= before);
  return { rows, truncated: Boolean(before) };
}
