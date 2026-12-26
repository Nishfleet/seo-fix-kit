import { indexingCandidates } from "../../shared/vertical-rules.js";
import { previousCacheStates } from "../../shared/cache-scroll-rules.js";
import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { betaAccessResponse, betaAccessStatus } from "./auth.js";
import {
  accessTokenFor,
  googleConfigured,
  grantedScopes,
  loadGoogleConnection,
  publishUrlNotification
} from "./google.js";
import { json, jsonNoStore } from "./http.js";
import { hasAnyPaidPlan } from "./paid-features.js";
import { hydrateReportRow, latestSavedReportForDelta, ownerReportRow } from "./report-data.js";
import { runBounded } from "./bounded.js";
import { cleanText, parseJson, safeHostname } from "./text.js";

const PINGS_PER_REQUEST = 100;

/** @param {Env} env
 * @param {{ owner_email?: string, target_url?: string }} row */
export async function previousPagesForAudit(env, row) {
  const ownerEmail = String(row?.owner_email || "");
  const host = safeHostname(row?.target_url || "");
  if (!ownerEmail || !host) return { verticalPages: [], cacheStates: [] };
  const previous = await latestSavedReportForDelta(env, { ownerEmail }, host, new Date().toISOString());
  return { verticalPages: previousVerticalPages(previous), cacheStates: previousCacheStates(previous?.pages || []) };
}

/** @param {{ pages?: import("../../shared/audit/types").AuditPage[] } | null | undefined} previous */
function previousVerticalPages(previous) {
  return (previous?.pages || [])
    .filter(
      (/** @type {import("../../shared/audit/types").AuditPage} */ page) =>
        page?.verticalFacts?.fingerprint && page.verticalFacts.dateModified
    )
    .slice(0, 500)
    .map((/** @type {import("../../shared/audit/types").AuditPage} */ page) => ({
      url: page.finalUrl || page.url,
      dateModified: page.verticalFacts?.dateModified,
      fingerprint: page.verticalFacts?.fingerprint
    }));
}

const PRICE_HISTORY_REPORTS = 8;

/** @param {Env} env
 * @param {{ owner_email?: string, target_url?: string }} row */
export async function storePriceHistoryForAudit(env, row, now = Date.now()) {
  const ownerEmail = String(row?.owner_email || "");
  const host = safeHostname(row?.target_url || "");
  if (!ownerEmail || !host) return [];
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT report_json, created_at FROM audit_reports WHERE owner_email = ? AND target_host = ? AND created_at >= ?
      ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, host, new Date(now - 31 * 86_400_000).toISOString(), PRICE_HISTORY_REPORTS)
    .all();
  const history = [];
  for (const saved of rows.results || []) {
    const report = parseJson((await hydrateReportRow(env, { ...saved }))?.report_json, null);
    for (const page of report?.pages || []) {
      const product = page?.storeFacts?.products?.find(
        (/** @type {{ hasOffer?: boolean, price?: string | number }} */ item) => item?.hasOffer && item.price
      );
      const price = Number(String(product?.price || "").replace(/[^\d.]/g, ""));
      if (price > 0) history.push({ url: page.finalUrl || page.url, price, at: saved.created_at });
      if (history.length >= 5000) return history;
    }
  }
  return history;
}

/** @param {string} rawUrl */
function reportIdFromPath(rawUrl) {
  const match = new URL(rawUrl).pathname.match(/^\/api\/reports\/([^/]+)\/indexing-ping$/);
  return match ? decodeURIComponent(match[1]) : "";
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ now?: number }} [options] */
export async function pingIndexingApi(request, env, options = {}) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = reportIdFromPath(request.url);
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return json({ error: "Report not found." }, 404);
  if (!(await hasAnyPaidPlan(env, access.ownerEmail, access))) {
    return jsonNoStore({ error: "Google pings come with a paid plan." }, 402);
  }
  const report = reportWithAuditRow(parsed, row, reportId);
  const candidates = indexingCandidates(report.pages || [], options.now ?? Date.now()).slice(0, PINGS_PER_REQUEST);
  if (!candidates.length) return jsonNoStore({ error: "This report has no job or livestream pages to send." }, 422);
  if (!googleConfigured(env)) return jsonNoStore({ error: "Google isn't set up on this server yet." }, 503);
  const connection = await loadGoogleConnection(env, access.ownerEmail);
  if (!connection || connection.status !== "active" || !grantedScopes(connection.scopes).indexing) {
    return jsonNoStore({ ok: false, needsScope: true, error: "Allow SEO Fix Kit to notify Google first." }, 409);
  }
  let accessToken;
  try {
    accessToken = await accessTokenFor(env, connection);
  } catch (error) {
    return jsonNoStore(
      {
        ok: false,
        needsScope: true,
        error: cleanText(/** @type {Error} */ (error)?.message || "Reconnect Google.", 200)
      },
      409
    );
  }
  const results = await runBounded(candidates, 4, async (item) => {
    try {
      await publishUrlNotification(accessToken, item.url, "URL_UPDATED");
      return { url: item.url, ok: true };
    } catch (error) {
      return {
        url: item.url,
        ok: false,
        error: cleanText(/** @type {Error} */ (error)?.message || "Google refused the URL.", 200)
      };
    }
  });
  const failed = results.filter((item) => !item.ok);
  return jsonNoStore({
    ok: failed.length < results.length,
    sent: results.length - failed.length,
    failed: failed.length,
    errors: failed.slice(0, 5)
  });
}
