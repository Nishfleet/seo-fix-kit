import {
  analyzeLogs,
  CRAWLER_RANGE_SOURCES,
  MAX_LOG_BYTES,
  rangesFromPublishedJson
} from "../../shared/log-file-analysis.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { fetchPublicUrl } from "../../shared/url-safety.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { saveLogSignals } from "../lib/link-opportunities.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";

const RANGE_TIMEOUT_MS = 5000;

async function loadCrawlerRanges() {
  const entries = await Promise.all(
    Object.entries(CRAWLER_RANGE_SOURCES).map(async ([key, source]) => {
      const lists = await Promise.all(
        [source].flat().map(async (url) => {
          try {
            const { response } = await fetchPublicUrl(undefined, url, {
              signal: AbortSignal.timeout(RANGE_TIMEOUT_MS)
            });
            return response.ok ? rangesFromPublishedJson(await response.json()) : [];
          } catch {
            return [];
          }
        })
      );
      return [key, lists.flat()];
    })
  );
  return Object.fromEntries(entries);
}

/** @param {string} rawUrl */
function reportIdFromPath(rawUrl) {
  const match = new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/log-analysis$/);
  return match ? decodeURIComponent(match[1]) : "";
}

/** @param {Request} request
 * @param {Env} env */
async function analyzeReportLogs(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return json({ error: "Report not found." }, 404);

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_LOG_BYTES) {
    return jsonNoStore({ error: "That log is over 25 MB. Upload a shorter date range or a gzipped file." }, 413);
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_LOG_BYTES) {
    return jsonNoStore({ error: "That log is over 25 MB. Upload a shorter date range or a gzipped file." }, 413);
  }
  if (!text.trim()) return jsonNoStore({ error: "The log file is empty." }, 400);

  const report = reportWithAuditRow(parsed, row, reportId);
  const analysis = analyzeLogs(text, { report, ranges: await loadCrawlerRanges() });
  if (analysis.status !== "ready") {
    return jsonNoStore(
      {
        error:
          "No lines in that file looked like web server access logs. Upload an Apache or Nginx access log (combined format) or a Cloudflare JSON log."
      },
      422
    );
  }
  await saveLogSignals(env, row.owner_email || access.ownerEmail, registrableDomain(report.url || row.url), analysis);
  return jsonNoStore({ ok: true, reportId, analysis });
}

export { analyzeReportLogs };
