/** @description Paid ads through the API: the paid ads section of a report, ad copy, applying ads changes and publishing an ad draft. */
import { PAID_ADS_TITLES, paidAdsTeaser } from "../../../shared/paid-ads.js";
import { AdCopyError, writeAdCopy } from "../../lib/ad-copy.js";
import { AdsChangeError, applyAdsChanges, listAppliedChanges, publishAdDraft } from "../../lib/ads-changes.js";
import { apiAccessResponse, apiAccessStatus } from "../../lib/auth.js";
import { jsonNoStore } from "../../lib/http.js";
import { apiIssueResponse } from "../../lib/serializers.js";
import { body, parseJsonBody, z } from "../../lib/validation.js";
import { aiPausedResponse, isAiBudgetError } from "../../lib/ai-spend-guard.js";
import { apiAuditIdFromPath, resolveApiAuditReport, teaserLock } from "./common.js";

/** @typedef {import("../../lib/serializers.js").ReportFinding} ReportFinding */

const ApiAdCopyBody = body({
  landing_url: z.string().max(2000).nullish(),
  keywords: z.array(z.string().max(80)).max(30).optional()
});

const ApiAdsChangesBody = body({
  change_ids: z.array(z.string().max(200)).min(1).max(50),
  platform: z.enum(["google", "microsoft", "openai"]).optional(),
  confirm: z.literal(true)
});

const ApiAdDraftBody = body({
  ad_group_id: z.string().max(40),
  headlines: z.array(z.string().max(60)).min(3).max(15),
  descriptions: z.array(z.string().max(120)).min(2).max(4),
  path1: z.string().max(30).optional(),
  path2: z.string().max(30).optional(),
  final_url: z.string().max(2000).optional(),
  platform: z.enum(["google", "microsoft"]).optional(),
  confirm: z.literal(true)
});

/** @param {Request} request @param {Env} env */
export async function apiGetPaidAds(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/paid-ads");
  const resolved = await resolveApiAuditReport(env, access, id, { allowTeaser: true });
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  const paidAds = resolved.report.paidAds || null;
  if (!paidAds) {
    return jsonNoStore({
      ok: true,
      reportId: resolved.report.id,
      paidAds: null,
      note: "Run a new audit to get paid ads checks."
    });
  }
  if (resolved.locked)
    return jsonNoStore({
      ok: true,
      reportId: resolved.report.id,
      ...teaserLock(request),
      paidAds: paidAdsTeaser(paidAds)
    });
  const issues = (resolved.report.findings || [])
    .filter((/** @type {ReportFinding} */ finding) =>
      PAID_ADS_TITLES.includes(/** @type {string} a finding with no title matches none */ (finding.title))
    )
    .map((/** @type {ReportFinding} */ finding) => apiIssueResponse(finding));
  const applied =
    paidAds.account || paidAds.microsoftAccount || paidAds.openaiAccount
      ? await listAppliedChanges(env, access.ownerEmail, resolved.report.id)
      : [];
  return jsonNoStore({
    ok: true,
    auditId: resolved.job?.id || "",
    reportId: resolved.report.id,
    auditedAt: resolved.report.createdAt || "",
    paidAds,
    issues,
    appliedChanges: applied
  });
}

/** @param {Request} request @param {Env} env */
export async function apiWriteAdCopy(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdCopyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ad-copy");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await writeAdCopy(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      report: resolved.report,
      landingUrl: parsed.data.landing_url || "",
      keywords: parsed.data.keywords || []
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (isAiBudgetError(error)) return aiPausedResponse();
    if (error instanceof AdCopyError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore({ error: "The ad writer didn't answer. Try again." }, 502);
  }
}

/** @param {Request} request @param {Env} env */
export async function apiApplyAdsChanges(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdsChangesBody);
  if (parsed.error)
    return jsonNoStore(
      {
        ...parsed.error,
        hint: "Send change_ids from get_paid_ads_audit and confirm: true after the owner approves them."
      },
      400
    );
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ads-changes");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await applyAdsChanges(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId: resolved.report.id,
      report: resolved.report,
      changeIds: parsed.data.change_ids,
      platform: parsed.data.platform || "google"
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      {
        error: `Google Ads didn't take the changes: ${String(/** @type {Error | undefined} */ (error)?.message || "error").slice(0, 200)}`
      },
      502
    );
  }
}

/** @param {Request} request @param {Env} env */
export async function apiPublishAdDraft(request, env) {
  const access = await apiAccessStatus(request, env);
  if (!access.ok) return apiAccessResponse(access);
  const parsed = await parseJsonBody(request, ApiAdDraftBody);
  if (parsed.error)
    return jsonNoStore(
      {
        ...parsed.error,
        hint: "Send ad_group_id from paidAds.account.adGroups, the ad text and confirm: true after the owner approves it."
      },
      400
    );
  const id = apiAuditIdFromPath(request.url, "/v1/audits/", "/ad-drafts");
  const resolved = await resolveApiAuditReport(env, access, id);
  if (!resolved.ok)
    return jsonNoStore(
      { ...(resolved.lock ? teaserLock(request) : {}), error: resolved.error },
      resolved.status || 404
    );
  try {
    const result = await publishAdDraft(env, {
      ownerEmail: access.ownerEmail,
      accessMode: access.accessMode,
      reportId: resolved.report.id,
      report: resolved.report,
      platform: parsed.data.platform || "google",
      draft: {
        adGroupId: parsed.data.ad_group_id,
        headlines: parsed.data.headlines,
        descriptions: parsed.data.descriptions,
        path1: parsed.data.path1 || "",
        path2: parsed.data.path2 || "",
        finalUrl: parsed.data.final_url || ""
      }
    });
    return jsonNoStore({ ok: true, reportId: resolved.report.id, ...result });
  } catch (error) {
    if (error instanceof AdsChangeError) return jsonNoStore({ error: error.message, code: error.code }, error.status);
    return jsonNoStore(
      {
        error: `The ad account didn't take the ad: ${String(/** @type {Error | undefined} */ (error)?.message || "error").slice(0, 200)}`
      },
      502
    );
  }
}
