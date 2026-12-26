import { fixKitFilename, fixKitManifest, fixKitZipFiles } from "../../shared/fix-kit-files.js";
import { zipFiles } from "../../shared/zip.js";
import { betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import { json, jsonNoStore } from "../lib/http.js";
import { offerEntitlementsForOwner } from "../lib/offers.js";
import { FIX_KIT_UNLOCKED_STATUSES, hasActiveReportGrant, hasPaidFixPackForReport } from "../lib/paid-features.js";
import { ownerReportRow } from "../lib/report-data.js";
import { hasFixFileSubscription } from "../../shared/offers.js";
import { parseJson } from "../lib/text.js";

export { FIX_KIT_UNLOCKED_STATUSES };

/** @returns {Promise<"" | "founder" | "fix_pack" | "grant" | "plan">} what unlocks this report's fixes, or ""
 * @param {Env} env
 * @param {object | undefined} access the caller's ReportAccess
 * @param {string} reportId */
export async function reportUnlockSource(env, access, reportId) {
  const who = /** @type {import("../lib/report-data.js").ReportAccess} */ (access);
  if (who.accessMode === "founder-override") return "founder";
  if (await hasPaidFixPackForReport(env, who.ownerEmail, reportId)) return "fix_pack";
  if (await hasActiveReportGrant(env, who.ownerEmail, reportId)) return "grant";
  return hasFixFileSubscription(await offerEntitlementsForOwner(env, who.ownerEmail)) ? "plan" : "";
}

/** @param {Env} env
 * @param {object | undefined} access the caller's ReportAccess
 * @param {string} reportId */
export async function reportFixesUnlocked(env, access, reportId) {
  return Boolean(await reportUnlockSource(env, access, reportId));
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function fixKitContext(request, env, params) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  const row = await ownerReportRow(env, params.id, access);
  const report = row ? parseJson(row.report_json, null) : null;
  if (!report) return { response: json({ error: "Report not found." }, 404) };
  const unlockedBy = await reportUnlockSource(env, access, params.id);
  return { access, report, unlocked: Boolean(unlockedBy), unlockedBy };
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function getFixKit(request, env, params) {
  const context = await fixKitContext(request, env, params);
  if (context.response) return context.response;
  return jsonNoStore({
    ok: true,
    unlocked: context.unlocked,
    unlockedBy: context.unlockedBy,
    manifest: fixKitManifest(context.report)
  });
}

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function downloadFixKit(request, env, params) {
  const context = await fixKitContext(request, env, params);
  if (context.response) return context.response;
  if (!context.unlocked) {
    return json({ error: "The fix files come with the Fix Pack for this report.", code: "FIX_KIT_LOCKED" }, 402);
  }
  const filename = fixKitFilename(context.report);
  return new Response(zipFiles(fixKitZipFiles(context.report)), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "private, no-store"
    }
  });
}
