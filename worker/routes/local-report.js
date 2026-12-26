import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { hasAnyPaidPlan } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson, safeHostname } from "../lib/text.js";
import { resolveApiAuditReport, teaserLock } from "./developer-api.js";

/** @typedef {{ status?: string, checkedAt?: string, business?: unknown, size?: number, spacingKm?: number, keywords?: Array<{ keyword: string, summary: unknown, rivals?: unknown[], cells?: unknown[] }>, rivals?: unknown[], sameAddress?: unknown[] } | null} LocalGrid */

export const pathPart = (/** @type {Request} */ request, /** @type {number} */ index) =>
  decodeURIComponent(new URL(request.url).pathname.split("/")[index] || "");

const viaApi = (/** @type {Request} */ request) => new URL(request.url).pathname.startsWith("/v1/");

export async function ownedLocalReport(/** @type {Request} */ request, /** @type {Env} */ env) {
  const id = pathPart(request, 3);
  if (viaApi(request)) {
    const access = await apiAccessStatus(request, env);
    if (!access.ok) return { response: apiAccessResponse(access) };
    const resolved = await resolveApiAuditReport(env, access, id);
    if (!resolved.ok) {
      return {
        response: jsonNoStore({ ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error }, resolved.status)
      };
    }
    const report = resolved.report;
    return { access, ownerEmail: access.ownerEmail, report, host: safeHostname(report.url || "") };
  }
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, id, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!row || !parsed) return { response: jsonNoStore({ error: "Report not found." }, 404) };
  const report = reportWithAuditRow(parsed, row, id);
  return {
    access,
    ownerEmail: row.owner_email || access.ownerEmail,
    report,
    host: safeHostname(report.url || "")
  };
}

export async function paidLocalSite(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {string} */ lockedMessage
) {
  const loaded = await ownedLocalReport(request, env);
  if (loaded.response) return loaded;
  if (!(await hasAnyPaidPlan(env, loaded.ownerEmail, { accessMode: loaded.access.accessMode }))) {
    return { response: jsonNoStore({ error: lockedMessage, code: "PAID_FEATURE_LOCKED" }, 402) };
  }
  return { ...loaded, site: loaded.host.replace(/^www\./, "") };
}

const gridView = (/** @type {LocalGrid | undefined} */ grid) =>
  grid?.status === "ready"
    ? {
        checkedAt: grid.checkedAt || "",
        business: grid.business || null,
        size: grid.size || null,
        spacingKm: grid.spacingKm || null,
        keywords: (grid.keywords || []).map(
          (/** @type {NonNullable<NonNullable<LocalGrid>["keywords"]>[number]} */ row) => ({
            keyword: row.keyword,
            summary: row.summary,
            rivals: row.rivals || [],
            cells: row.cells || []
          })
        ),
        rivals: grid.rivals || [],
        sameAddress: grid.sameAddress || []
      }
    : null;

export async function getLocalGrid(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await paidLocalSite(request, env, "The local grid comes with a paid plan.");
  if (loaded.response) return loaded.response;
  const depth = loaded.report.localDepth || null;
  return jsonNoStore({
    ok: true,
    grid: gridView(loaded.report.localRankGrid),
    shareOfVoice: depth?.voice || null,
    compare: depth?.compare || null,
    reviewTrend: depth?.reviewTrend || null
  });
}

export async function getGbpPerformance(/** @type {Request} */ request, /** @type {Env} */ env) {
  const loaded = await paidLocalSite(request, env, "Business Profile performance comes with a paid plan.");
  if (loaded.response) return loaded.response;
  const performance = loaded.report.localDepth?.performance || null;
  return jsonNoStore({ ok: true, connected: Boolean(performance), performance });
}
