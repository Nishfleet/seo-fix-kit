import { siteMarket } from "../lib/site-market.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { RANK_IMPORT_MAX_BYTES, parseRankHistoryCsv } from "../../shared/rank-import.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { addKeywordTags } from "../lib/serp-snapshots.js";
import { parseJson } from "../lib/text.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./developer-api.js";

const BATCH = 400;
const INSERT = `INSERT OR IGNORE INTO serp_snapshots (owner_email, site_domain, keyword, market, checked_at, position, url,
  results_json, source) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', 'imported')`;

/** @typedef {{ url?: string, rankTracking?: { market?: string } | null } | null | undefined} ImportReport */
/** @typedef {Extract<ReturnType<typeof parseRankHistoryCsv>, { format: string }>} ParsedImport */

/** @param {string} rawUrl */
const reportIdFromPath = (rawUrl) =>
  decodeURIComponent(new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\//)?.[1] || "");

/** @param {Env} env @param {string} ownerEmail @param {ImportReport} report @param {unknown} csv @param {{ now?: number }} [options] */
export async function importRankHistory(env, ownerEmail, report, csv, { now = Date.now() } = {}) {
  const domain = registrableDomain(report?.url || "");
  if (!domain || !ownerEmail) return { status: 404, error: "Report not found." };
  const text = String(csv || "");
  if (!text.trim()) return { status: 400, error: "Send the CSV export as csv." };
  if (text.length > RANK_IMPORT_MAX_BYTES) return { status: 413, error: "That file is over 8 MB. Split it by date." };
  const parsed =
    /** @type {{ ok: false, error: string } | (ParsedImport & { ok: true })} ok is true exactly when the rows are there */ (
      parseRankHistoryCsv(text, { now })
    );
  if (!parsed.ok) return { status: 422, error: parsed.error };
  const market =
    report?.rankTracking?.market ||
    (await siteMarket(env, ownerEmail, new URL(/** @type {string} the domain came from it */ (report?.url)).hostname));
  let saved = 0;
  for (let start = 0; start < parsed.rows.length; start += BATCH) {
    const results = await env.WAITLIST_DB.batch(
      parsed.rows
        .slice(start, start + BATCH)
        .map((row) =>
          env.WAITLIST_DB.prepare(INSERT).bind(
            ownerEmail,
            domain,
            row.keyword,
            market,
            `${row.date}T12:00:00.000Z`,
            row.position,
            row.url
          )
        )
    );
    saved += results.reduce((sum, result) => sum + (Number(result?.meta?.changes) || 0), 0);
  }
  const tagged = parsed.tags.length ? await addKeywordTags(env, ownerEmail, domain, parsed.tags) : 0;
  return {
    import: {
      site: domain,
      market,
      format: parsed.format,
      keywords: parsed.keywords,
      rows: parsed.rows.length,
      saved,
      alreadyThere: parsed.rows.length - saved,
      skipped: parsed.skipped,
      tagged,
      from: parsed.from,
      to: parsed.to
    }
  };
}

/** @param {Request} request @param {Env} env @param {string} ownerEmail @param {ImportReport} report */
async function respond(request, env, ownerEmail, report) {
  const input = /** @type {{ csv?: unknown } | null} */ (await request.json().catch(() => null));
  const done = await importRankHistory(env, ownerEmail, report, input?.csv);
  if (done.error) return jsonNoStore({ error: done.error }, done.status);
  return jsonNoStore({ ok: true, import: done.import });
}

/** @param {Request} request @param {Env} env */
export async function postReportRankImport(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);
  return respond(request, env, row.owner_email || access.ownerEmail, reportWithAuditRow(parsed, row, reportId));
}

/** @param {Request} request @param {Env} env */
export async function apiRankImport(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/rank-history");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status);
  return respond(request, env, access.ownerEmail, resolved.report);
}
