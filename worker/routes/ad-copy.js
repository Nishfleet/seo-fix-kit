import { reportWithAuditRow } from "../../shared/repair-action-rules.js";
import { AdCopyError, writeAdCopy } from "../lib/ad-copy.js";
import { AdsChangeError, applyAdsChanges, publishAdDraft } from "../lib/ads-changes.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { jsonNoStore } from "../lib/http.js";
import { ownerReportRow } from "../lib/report-data.js";
import { parseJson } from "../lib/text.js";
import { aiPausedResponse, isAiBudgetError } from "../lib/ai-spend-guard.js";

/** @param {Request} request
 * @param {Env} env */
export async function runReportAdCopy(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return jsonNoStore({ error: "Report not found." }, 404);
  const body = await request.json().catch(() => ({}));
  try {
    const result = await writeAdCopy(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: reportWithAuditRow(parsed, row, reportId),
      landingUrl: typeof body?.landingUrl === "string" ? body.landingUrl.slice(0, 2000) : "",
      keywords: Array.isArray(body?.keywords)
        ? body.keywords.filter((/** @type {unknown} */ item) => typeof item === "string").slice(0, 30)
        : []
    });
    return jsonNoStore({ ok: true, ...result });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AdCopyError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The ad writer didn't answer. Try again." }, 502);
  }
}

/** @param {Request} request
 * @param {Env} env */
export async function runReportAdsChanges(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return jsonNoStore({ error: "Report not found." }, 404);
  const body = await request.json().catch(() => ({}));
  const changeIds = Array.isArray(body?.changeIds)
    ? body.changeIds.filter((/** @type {unknown} */ item) => typeof item === "string")
    : [];
  if (body?.confirm !== true || !changeIds.length)
    return jsonNoStore({ error: "Pick the changes to apply and confirm them." }, 400);
  try {
    const result = await applyAdsChanges(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId,
      report: reportWithAuditRow(parsed, row, reportId),
      changeIds,
      platform: ["microsoft", "openai"].includes(body?.platform) ? body.platform : "google"
    });
    return jsonNoStore({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      {
        error: `The ad account didn't take the changes: ${String(/** @type {Error} */ (error)?.message || "error").slice(0, 200)}`
      },
      502
    );
  }
}

/** @param {Request} request
 * @param {Env} env */
export async function runReportAdDraft(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const reportId = decodeURIComponent(new URL(request.url).pathname.split("/")[3] || "");
  const row = await ownerReportRow(env, reportId, access);
  const parsed = row ? parseJson(row.report_json, null) : null;
  if (!parsed) return jsonNoStore({ error: "Report not found." }, 404);
  const body = await request.json().catch(() => ({}));
  if (body?.confirm !== true) return jsonNoStore({ error: "Confirm the ad before it is added." }, 400);
  const list = (/** @type {unknown} */ value) =>
    Array.isArray(value) ? value.filter((item) => typeof item === "string").slice(0, 15) : [];
  try {
    const result = await publishAdDraft(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId,
      report: reportWithAuditRow(parsed, row, reportId),
      platform: body?.platform === "microsoft" ? "microsoft" : "google",
      draft: {
        adGroupId: String(body?.adGroupId || ""),
        headlines: list(body?.headlines),
        descriptions: list(body?.descriptions).slice(0, 4),
        path1: String(body?.path1 || ""),
        path2: String(body?.path2 || ""),
        finalUrl: String(body?.finalUrl || "")
      }
    });
    return jsonNoStore({ ok: true, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      {
        error: `The ad account didn't take the ad: ${String(/** @type {Error} */ (error)?.message || "error").slice(0, 200)}`
      },
      502
    );
  }
}
