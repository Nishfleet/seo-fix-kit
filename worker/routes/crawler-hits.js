import { analyzeBingAiPerformance, MAX_BING_EXPORT_BYTES } from "../../shared/bing-ai-performance.js";
import { aiAccessPolicy } from "../../shared/ai-access-policy.js";
import { siteKey } from "../../shared/chart-notes.js";
import { saveAiSearchImport } from "./ai-search-performance.js";
import { crawlToVisit } from "../../shared/crawl-referral.js";
import { beaconSnippets, cleanBeaconHits, summarizeCrawlerHits } from "../../shared/crawler-beacon.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { randomToken, sha256Hex } from "../lib/security.js";
import { parseJson } from "../lib/text.js";

const MAX_BEACON_BYTES = 64_000;
export const CRAWLER_PATHS_PER_SITE_DAY = 2_000;
export const OTHER_PATH = "(other)";
const TOKEN_PREFIX = "sfk_beacon_";
const CITED_WINDOW_DAYS = 90;

const reportIdFrom = (request, suffix) => {
  const match = new URL(request.url).pathname.match(new RegExp(`^/api/reports/([^/]+)/${suffix}$`));
  return match ? decodeURIComponent(match[1]) : "";
};

async function ownedReport(request, env, suffix) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { error: betaAccessResponse(access) };
  const row = await ownerReportRow(env, reportIdFrom(request, suffix), access);
  if (!row?.target_host) return { error: json({ error: "Report not found." }, 404) };
  return { access, row, ownerEmail: row.owner_email || access.ownerEmail, host: row.target_host.toLowerCase() };
}

async function createCrawlerBeacon(request, env) {
  const owned = await ownedReport(request, env, "crawler-beacon");
  if (owned.error) return owned.error;
  const token = `${TOKEN_PREFIX}${randomToken()}`;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO crawler_beacons (owner_email, target_host, token_hash, created_at) VALUES (?, ?, ?, ?) ON
      CONFLICT(owner_email, target_host) DO UPDATE SET token_hash = excluded.token_hash, created_at =
      excluded.created_at`
  )
    .bind(owned.ownerEmail, owned.host, await sha256Hex(token), new Date().toISOString())
    .run();
  const ingestUrl = `${new URL(request.url).origin}/api/crawler-hits`;
  return jsonNoStore({ ok: true, token, ingestUrl, snippets: beaconSnippets({ ingestUrl, token }) });
}

async function getCrawlerHits(request, env) {
  const owned = await ownedReport(request, env, "crawler-hits");
  if (owned.error) return owned.error;
  return jsonNoStore(await crawlerHitsView(env, owned.ownerEmail, owned.host, parseJson(owned.row.report_json, {})));
}

export async function crawlerHitsView(env, ownerEmail, host, report = {}) {
  const beacon = await env.WAITLIST_DB.prepare(
    `SELECT created_at, last_seen_at FROM crawler_beacons WHERE owner_email = ? AND target_host = ? LIMIT 1`
  )
    .bind(ownerEmail, host)
    .first();
  if (!beacon) return { ok: true, connected: false };
  const since = new Date(Date.now() - 31 * 86_400_000).toISOString().slice(0, 10);
  const [rows, dailyHits, visits, citedUrls] = await Promise.all([
    env.WAITLIST_DB.prepare(
      `SELECT day, crawler, path, status, hits FROM crawler_hits WHERE owner_email = ? AND target_host = ? AND day >= ?
        ORDER BY hits DESC LIMIT 5000`
    )
      .bind(ownerEmail, host, since)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT day, crawler, SUM(hits) AS hits FROM crawler_hits WHERE owner_email = ? AND target_host = ? AND day >= ?
        GROUP BY day, crawler LIMIT 2000`
    )
      .bind(ownerEmail, host, since)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT day, engine, SUM(views) AS views FROM rum_ai_visits WHERE owner_email = ? AND target_host = ? AND day >= ?
        GROUP BY day, engine LIMIT 2000`
    )
      .bind(ownerEmail, host, since)
      .all()
      .catch(() => ({ results: [] })),
    citedSiteUrls(env, ownerEmail, host)
  ]);
  const summary = summarizeCrawlerHits(rows.results || [], { pages: report.pages || [], citedUrls });
  const value = crawlToVisit(dailyHits.results || [], visits.results || []);
  return {
    ok: true,
    connected: true,
    connectedAt: beacon.created_at,
    lastSeenAt: beacon.last_seen_at || "",
    summary: {
      ...summary,
      crawlToVisit: value,
      policy: aiAccessPolicy({
        crawlers: summary.crawlers,
        crawlToVisit: value,
        access: report.crawlerAccess,
        onCloudflare: onCloudflare(report)
      })
    }
  };
}

const onCloudflare = (report = {}) =>
  (report.pages || []).slice(0, 3).some((page) => {
    const headers = page.headers || page.static?.headers || {};
    return /cloudflare/i.test(String(headers.server || "")) || Boolean(headers["cf-ray"]);
  });

async function citedSiteUrls(env, ownerEmail, host) {
  const bare = host.replace(/^www\./, "");
  const site = await env.WAITLIST_DB.prepare(
    `SELECT id FROM ai_visibility_sites WHERE owner_email = ? AND target_host IN (?, ?) LIMIT 1`
  )
    .bind(ownerEmail, bare, `www.${bare}`)
    .first()
    .catch(() => null);
  if (!site) return null;
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT citations_json FROM ai_visibility_samples WHERE site_id = ? AND cited = 1 AND created_at >= ? LIMIT 5000`
  )
    .bind(site.id, new Date(Date.now() - CITED_WINDOW_DAYS * 86_400_000).toISOString())
    .all();
  const urls = [];
  for (const row of rows.results || []) {
    for (const citation of parseJson(row.citations_json, [])) {
      try {
        const hostname = new URL(citation.url).hostname.replace(/^www\./, "");
        if (hostname === bare || hostname.endsWith(`.${bare}`)) urls.push(citation.url);
      } catch {
        continue;
      }
    }
  }
  return urls;
}

async function ingestCrawlerHits(request, env) {
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!token.startsWith(TOKEN_PREFIX)) return json({ error: "Send the beacon token as a Bearer token." }, 401);
  if (Number(request.headers.get("content-length") || 0) > MAX_BEACON_BYTES)
    return json({ error: "Send at most 100 hits per request." }, 413);
  const text = await request.text();
  if (text.length > MAX_BEACON_BYTES) return json({ error: "Send at most 100 hits per request." }, 413);
  const beacon = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, target_host FROM crawler_beacons WHERE token_hash = ? LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first();
  if (!beacon) return json({ error: "Unknown beacon token. Copy a fresh snippet from your report." }, 401);
  const rows = cleanBeaconHits(parseJson(text, {}));
  const now = new Date().toISOString();
  if (rows.length) {
    const today = now.slice(0, 10);
    const used = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM crawler_hits WHERE owner_email = ? AND target_host = ? AND day = ?`
    )
      .bind(beacon.owner_email, beacon.target_host, today)
      .first();
    const full = Number(used?.count || 0) >= CRAWLER_PATHS_PER_SITE_DAY;
    const owner = beacon.owner_email;
    const host = beacon.target_host;
    const upsert = (row, path) =>
      env.WAITLIST_DB.prepare(
        `INSERT INTO crawler_hits (owner_email, target_host, day, crawler, path, status, hits) VALUES (?, ?, ?, ?, ?,
          ?, 1) ON CONFLICT(owner_email, target_host, day, crawler, path, status) DO UPDATE SET hits = hits + 1`
      ).bind(owner, host, row.day, row.crawler, path, row.status);
    const statements = full
      ? rows.flatMap((row) => [
          env.WAITLIST_DB.prepare(
            `UPDATE crawler_hits SET hits = hits + 1 WHERE owner_email = ? AND target_host = ? AND day = ? AND crawler = ?
              AND path = ? AND status = ?`
          ).bind(owner, host, row.day, row.crawler, row.path, row.status),
          env.WAITLIST_DB.prepare(
            `INSERT INTO crawler_hits (owner_email, target_host, day, crawler, path, status, hits) SELECT ?, ?, ?, ?, ?, ?, 1
              WHERE changes() = 0 ON CONFLICT(owner_email, target_host, day, crawler, path, status) DO UPDATE SET hits = hits + 1`
          ).bind(owner, host, row.day, row.crawler, OTHER_PATH, row.status)
        ])
      : rows.map((row) => upsert(row, row.path));
    await env.WAITLIST_DB.batch(statements);
  }
  await env.WAITLIST_DB.prepare(`UPDATE crawler_beacons SET last_seen_at = ? WHERE token_hash = ?`)
    .bind(now, await sha256Hex(token))
    .run();
  return json({ ok: true, accepted: rows.length });
}

async function analyzeBingAiExport(request, env) {
  const owned = await ownedReport(request, env, "bing-ai-performance");
  if (owned.error) return owned.error;
  if (Number(request.headers.get("content-length") || 0) > MAX_BING_EXPORT_BYTES)
    return jsonNoStore({ error: "That export is over 5 MB. Export a shorter date range." }, 413);
  const text = await request.text();
  if (text.length > MAX_BING_EXPORT_BYTES)
    return jsonNoStore({ error: "That export is over 5 MB. Export a shorter date range." }, 413);
  const analysis = analyzeBingAiPerformance(text, { host: owned.host });
  if (analysis.status !== "ready")
    return jsonNoStore(
      {
        error:
          analysis.status === "unrecognized"
            ? "That file has no citations column. In Bing Webmaster Tools, open AI Performance and export the grounding queries, pages or Topics Portfolio as CSV."
            : "That export has no citations in it."
      },
      422
    );
  await saveAiSearchImport(env, owned.ownerEmail, siteKey(owned.host), "bing", analysis).catch(() => null);
  return jsonNoStore({ ok: true, analysis });
}

export { analyzeBingAiExport, createCrawlerBeacon, getCrawlerHits, ingestCrawlerHits };
