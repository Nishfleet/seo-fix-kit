import {
  bucketOf,
  cleanRumView,
  originMatches,
  RUM_KEY_PREFIX,
  RUM_MAX_BYTES,
  RUM_METRICS,
  RUM_SCRIPT,
  RUM_VIEWS_PER_DAY,
  RUM_WINDOW_DAYS,
  rumRating,
  rumSnippet,
  summarizeAiVisits,
  summarizeMissingPages,
  summarizeRum
} from "../../shared/real-visitors.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { clarityAiForSite } from "../lib/clarity.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { randomToken, sha256Hex } from "../lib/security.js";
import { parseJson } from "../lib/text.js";

/** @param {Request} request
 * @param {string} suffix */
const reportIdFrom = (request, suffix) => {
  const match = new URL(request.url).pathname.match(new RegExp(`^/api/reports/([^/]+)/${suffix}$`));
  return match ? decodeURIComponent(match[1]) : "";
};

/** @param {Request} request
 * @param {Env} env
 * @param {string} suffix */
async function ownedReport(request, env, suffix) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { error: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportIdFrom(request, suffix), access);
  if (!row?.target_host) return { error: json({ error: "Report not found." }, 404) };
  return { ownerEmail: row.owner_email || access.ownerEmail, host: row.target_host.toLowerCase() };
}

/** @param {Request} request
 * @param {Env} env */
async function createRumKey(request, env) {
  const owned = await ownedReport(request, env, "rum-key");
  if (owned.error) return owned.error;
  const key = `${RUM_KEY_PREFIX}${randomToken()}`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO rum_keys (owner_email, target_host, token_hash, created_at) VALUES (?, ?, ?, ?) ON
      CONFLICT(owner_email, target_host) DO UPDATE SET token_hash = excluded.token_hash, created_at =
      excluded.created_at`
  )
    .bind(owned.ownerEmail, owned.host, await sha256Hex(key), new Date().toISOString())
    .run();
  const scriptUrl = `${new URL(request.url).origin}/rum.js`;
  return jsonNoStore({ ok: true, key, snippet: rumSnippet({ scriptUrl, key }) });
}

/** @param {Request} request
 * @param {Env} env */
async function getRealVisitors(request, env) {
  const owned = await ownedReport(request, env, "real-visitors");
  if (owned.error) return owned.error;
  const db = env.WAITLIST_DB;
  const keyRow = await db
    .prepare(`SELECT created_at FROM rum_keys WHERE owner_email = ? AND target_host = ? LIMIT 1`)
    .bind(owned.ownerEmail, owned.host)
    .first();
  const since = new Date(Date.now() - (RUM_WINDOW_DAYS + 1) * 86_400_000).toISOString().slice(0, 10);
  const clarityAi = await clarityAiForSite(env, owned.ownerEmail, owned.host, since);
  if (!keyRow) return jsonNoStore({ ok: true, connected: false, clarityAi });
  const [buckets, pages, aiVisits, missing] = await Promise.all([
    db
      .prepare(
        `SELECT day, device, metric, bucket, views FROM rum_buckets WHERE owner_email = ? AND target_host = ? AND day >=
          ? LIMIT 40000`
      )
      .bind(owned.ownerEmail, owned.host, since)
      .all(),
    db
      .prepare(
        `SELECT path, device, SUM(views) AS views, SUM(lcp_poor) AS lcp_poor, SUM(inp_poor) AS inp_poor, SUM(cls_poor)
          AS cls_poor, MAX(lcp_element) AS lcp_element FROM rum_pages WHERE owner_email = ? AND target_host = ? AND day
          >= ? GROUP BY path, device ORDER BY SUM(lcp_poor) + SUM(inp_poor) + SUM(cls_poor) DESC LIMIT 100`
      )
      .bind(owned.ownerEmail, owned.host, since)
      .all(),
    db
      .prepare(
        `SELECT engine, path, SUM(views) AS views FROM rum_ai_visits WHERE owner_email = ? AND target_host = ? AND day >= ?
          GROUP BY engine, path ORDER BY SUM(views) DESC LIMIT 500`
      )
      .bind(owned.ownerEmail, owned.host, since)
      .all(),
    db
      .prepare(
        `SELECT path, source, SUM(views) AS views FROM rum_missing WHERE owner_email = ? AND target_host = ? AND day >= ?
          GROUP BY path, source ORDER BY SUM(views) DESC LIMIT 500`
      )
      .bind(owned.ownerEmail, owned.host, since)
      .all()
  ]);
  return jsonNoStore({
    ok: true,
    connected: true,
    connectedAt: keyRow.created_at,
    summary: summarizeRum(
      /** @type {Parameters<typeof summarizeRum>[0]} the columns selected above */ ({
        buckets: buckets.results || [],
        pages: pages.results || []
      })
    ),
    aiVisits: summarizeAiVisits(/** @type {Parameters<typeof summarizeAiVisits>[0]} */ (aiVisits.results || [])),
    missingPages: summarizeMissingPages(
      /** @type {Parameters<typeof summarizeMissingPages>[0]} */ (missing.results || [])
    ),
    clarityAi
  });
}

const RUM_OTHER_PATH = "(other)";
const RUM_FULL_DAYS = new Map();
/** @param {string} key */
const rumFullUrl = (key) => `https://rum-cap.seofixkit.internal/${key}`;

/** @param {string} key */
function rememberRumDayFull(key) {
  if (RUM_FULL_DAYS.size >= 5000) RUM_FULL_DAYS.clear();
  RUM_FULL_DAYS.set(key, true);
}

/** @param {string} key */
async function rumDayIsFull(key) {
  if (RUM_FULL_DAYS.has(key)) return true;
  const hit = await /** @type {{ caches?: { default?: Cache } }} */ (
    /** @type {unknown} */ (globalThis)
  ).caches?.default
    ?.match(rumFullUrl(key))
    .catch(() => null);
  if (!hit) return false;
  rememberRumDayFull(key);
  return true;
}

/** @param {string} key */
async function markRumDayFull(key) {
  rememberRumDayFull(key);
  await /** @type {{ caches?: { default?: Cache } }} */ (/** @type {unknown} */ (globalThis)).caches?.default
    ?.put(rumFullUrl(key), new Response("1", { headers: { "cache-control": "max-age=86400" } }))
    .catch(() => {});
}

const accepted = () =>
  new Response(null, {
    status: 204,
    headers: secureHeaders({ "access-control-allow-origin": "*", "cache-control": "no-store" })
  });

const RUM_IP_LIMIT_PER_MINUTE = 60;
const rumIpCounts = new Map();

/** @param {Request} request */
function rumIpAllowed(request, nowMs = Date.now()) {
  const minute = Math.floor(nowMs / 60_000);
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const key = `${minute}:${ip}`;
  if (rumIpCounts.size > 5000) rumIpCounts.clear();
  const count = (rumIpCounts.get(key) || 0) + 1;
  rumIpCounts.set(key, count);
  return count <= RUM_IP_LIMIT_PER_MINUTE;
}

/** @param {Request} request
 * @param {Env} env */
async function ingestRealVisitor(request, env) {
  if (!rumIpAllowed(request)) return accepted();
  if (Number(request.headers.get("content-length") || 0) > RUM_MAX_BYTES) return accepted();
  const text = await request.text();
  if (text.length > RUM_MAX_BYTES) return accepted();
  const view = cleanRumView(parseJson(text, null));
  if (!view) return accepted();
  const db = env.WAITLIST_DB;
  const tokenHash = await sha256Hex(view.key);
  const day = new Date().toISOString().slice(0, 10);
  const capKey = `${tokenHash}:${day}`;
  if (await rumDayIsFull(capKey)) return accepted();
  const site = await db
    .prepare(`SELECT owner_email, target_host FROM rum_keys WHERE token_hash = ? LIMIT 1`)
    .bind(tokenHash)
    .first();
  if (!site || !originMatches(request.headers.get("origin"), site.target_host)) return accepted();
  const owner = site.owner_email;
  const host = site.target_host;
  const counted = await db
    .prepare(
      `INSERT INTO rum_days (owner_email, target_host, day, views) VALUES (?, ?, ?, 1) ON CONFLICT(owner_email,
        target_host, day) DO UPDATE SET views = views + 1 RETURNING views`
    )
    .bind(owner, host, day)
    .first();
  const views = Number(counted?.views || 0);
  if (views > RUM_VIEWS_PER_DAY * 10) {
    await markRumDayFull(capKey);
    return accepted();
  }
  const path = views > RUM_VIEWS_PER_DAY ? RUM_OTHER_PATH : view.path;
  const aiVisit = view.aiEngine
    ? db
        .prepare(
          `INSERT INTO rum_ai_visits (owner_email, target_host, day, path, engine, views) VALUES (?, ?, ?, ?, ?, 1) ON
            CONFLICT(owner_email, target_host, day, path, engine) DO UPDATE SET views = views + 1`
        )
        .bind(owner, host, day, path, view.aiEngine)
    : null;
  const missingVisit = view.missing
    ? db
        .prepare(
          `INSERT INTO rum_missing (owner_email, target_host, day, path, source, views) VALUES (?, ?, ?, ?, ?, 1) ON
            CONFLICT(owner_email, target_host, day, path, source) DO UPDATE SET views = views + 1`
        )
        .bind(owner, host, day, path, view.missing)
    : null;
  if (views > RUM_VIEWS_PER_DAY) {
    const extra = /** @type {D1PreparedStatement[]} nulls filtered out */ ([aiVisit, missingVisit].filter(Boolean));
    if (extra.length) await db.batch(extra);
    return accepted();
  }
  /** @param {string} metric */
  const poor = (metric) => (rumRating(metric, view.metrics[metric]) === "poor" ? 1 : 0);
  const statements = Object.entries(view.metrics)
    .filter(([metric]) => RUM_METRICS[/** @type {keyof typeof RUM_METRICS} */ (metric)])
    .map(([metric, value]) =>
      db
        .prepare(
          `INSERT INTO rum_buckets (owner_email, target_host, day, device, metric, bucket, views) VALUES (?, ?, ?, ?, ?,
            ?, 1) ON CONFLICT(owner_email, target_host, day, device, metric, bucket) DO UPDATE SET views = views + 1`
        )
        .bind(owner, host, day, view.device, metric, bucketOf(metric, value))
    );
  const element = poor("lcp") ? view.element : "";
  statements.push(
    db
      .prepare(
        `INSERT INTO rum_pages (owner_email, target_host, day, path, device, views, lcp_poor, inp_poor, cls_poor,
          lcp_element) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?) ON CONFLICT(owner_email, target_host, day, path, device) DO
          UPDATE SET views = views + 1, lcp_poor = lcp_poor + excluded.lcp_poor, inp_poor = inp_poor + excluded.inp_poor,
          cls_poor = cls_poor + excluded.cls_poor, lcp_element = CASE WHEN excluded.lcp_element = '' THEN lcp_element
          ELSE excluded.lcp_element END`
      )
      .bind(owner, host, day, view.path, view.device, poor("lcp"), poor("inp"), poor("cls"), element)
  );
  if (aiVisit) statements.push(aiVisit);
  if (missingVisit) statements.push(missingVisit);
  await db.batch(statements);
  return accepted();
}

const rumScript = () =>
  new Response(RUM_SCRIPT, {
    headers: secureHeaders({
      "content-type": "text/javascript; charset=utf-8",
      "cache-control": "public, max-age=86400",
      "access-control-allow-origin": "*"
    })
  });

const rumPreflight = () =>
  new Response(null, {
    status: 204,
    headers: secureHeaders({
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "86400"
    })
  });

export { createRumKey, getRealVisitors, ingestRealVisitor, rumPreflight, rumScript };
