import { buildWhiteLabelReportHtml, defaultBranding } from "../../../shared/white-label-report.js";
import { betaAccessStatus } from "../../lib/auth.js";
import { secureHeaders } from "../../lib/http.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import { isSafeUuid, parseJson } from "../../lib/text.js";
import { reportClientLocale } from "../../lib/workspace-settings.js";
import { clientText } from "../../../shared/client-locale.js";
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { reportInsights } from "../../lib/agency-insights.js";
import { publishedClientSummary } from "../../lib/client-summary.js";
import { isRealView } from "../../lib/real-view.js";
import { reportBrandingForOwner, savedBrandingForOwner } from "../../lib/report-branding.js";
import { clientReportHostAccess } from "./domains.js";
import { localizedShare } from "./links.js";
import { activeReportShare, clientReportShareId } from "./common.js";
import {
  clientReportCookie,
  clientReportUnlocked,
  passwordFromRequest,
  clientReportUnlockQuotaStatus,
  upgradeLegacySharePassword,
  verifyReportSharePassword
} from "./passwords.js";

/** @typedef {import("./common.js").ShareRow} ShareRow */
/** @typedef {import("../../../shared/repair-types").ReportShare} ReportShare */
/** @typedef {import("../../../shared/repair-types").BrandingInput} BrandingInput */
/** @typedef {import("../../../shared/repair-types").StoredReport} StoredReport */

/** @param {{ agencyName?: string | null } | null | undefined} branding @param {string} language */
const senderName = (branding, language) => {
  const name = branding?.agencyName;
  return name && name !== defaultBranding().agencyName ? name : clientText(language, "theSender");
};

const shareMessage =
  /** @param {string} key */
  (key) =>
    /** @param {{ agencyName?: string | null } | null} [branding] @param {string} [language] */
    (branding, language = "en") =>
      clientText(language, key, { agency: senderName(branding, language) });

export const sharePaused = shareMessage("sharePaused");

export const linkGoneText = shareMessage("linkGone");

export const reportGoneText = shareMessage("reportGone");

/** @param {Request} request @param {Env} env @param {string} id @param {Awaited<ReturnType<typeof clientReportHostAccess>> | null} [domainCheck] @param {string} [error] */
async function linkGone(request, env, id, domainCheck = null, error = "") {
  const check = domainCheck || (await clientReportHostAccess(env, request, null));
  let owner = /** @type {string} */ (check.domain?.owner_email || "");
  let reportId = "";
  if (check.ok && isSafeUuid(id)) {
    /** @type {{ owner_email: string, report_id: string } | null} */
    const row = await env.WAITLIST_DB.prepare(
      `SELECT owner_email, report_id FROM report_share_links WHERE id = ? LIMIT 1`
    )
      .bind(id)
      .first();
    if (row?.owner_email && (!owner || owner === row.owner_email)) {
      owner = row.owner_email;
      reportId = row.report_id || "";
    }
  }
  const [branding, locale] = owner
    ? await Promise.all([savedBrandingForOwner(env, owner), reportClientLocale(env, owner, reportId)])
    : [defaultBranding(), null];
  const share = locale ? { id, locale } : { id };
  return clientReportLockedResponse(request, branding, share, 404, error || linkGoneText(branding, locale?.language));
}

/** @param {Env} env @param {ShareRow} share */
export async function liveShareReportRow(env, share) {
  const row = await env.WAITLIST_DB.prepare(
    `SELECT report_json, expires_at FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(share.report_id, share.owner_email)
    .first();
  return !row?.report_json || (row.expires_at && row.expires_at <= new Date().toISOString()) ? null : row;
}

/** @description The agency (or a teammate in its workspace) checking its own client link is not the client opening it. */
async function ownerViewing(/** @type {Request} */ request, /** @type {Env} */ env, /** @type {string} */ ownerEmail) {
  const viewer = await betaAccessStatus(request, env).catch(() => null);
  return Boolean(viewer?.ok && viewer.ownerEmail === ownerEmail);
}

/** @param {Request} request @param {Env} env */
export async function getClientReport(request, env) {
  const url = new URL(request.url);
  const id = clientReportShareId(url.pathname);
  if (!isSafeUuid(id)) return linkGone(request, env, id);

  const share = await activeReportShare(env, id);
  const domainCheck = await clientReportHostAccess(env, request, share);
  if (!domainCheck.ok) return linkGone(request, env, id, domainCheck, domainCheck.error);
  if (!share) return linkGone(request, env, id, domainCheck);
  const branding = await reportBrandingForOwner(env, share.owner_email);
  const shareView = await localizedShare(env, share);
  const reportRow = await liveShareReportRow(env, share);
  if (!reportRow) {
    return clientReportLockedResponse(
      request,
      branding,
      shareView,
      404,
      reportGoneText(branding, shareView.locale.language)
    );
  }
  if (!(await hasFullReportAccess(env, { ownerEmail: share.owner_email }, share.report_id))) {
    const saved = await savedBrandingForOwner(env, share.owner_email);
    return clientReportLockedResponse(request, saved, shareView, 403, sharePaused(saved, shareView.locale.language));
  }
  const report = parseJson(await reportJsonForRow(env, reportRow), {});

  if (share.password_hash && !(await clientReportUnlocked(request, env, share))) {
    return clientReportLockedResponse(request, branding, shareView, 401);
  }

  if (isRealView(request) && !(await ownerViewing(request, env, share.owner_email))) {
    await env.WAITLIST_DB.prepare(
      `UPDATE report_share_links SET last_viewed_at = ?, updated_at = updated_at WHERE id = ?`
    )
      .bind(new Date().toISOString(), share.id)
      .run();
  }

  const clientSummary = await publishedClientSummary(env, share.report_id, shareView.locale.language);
  return new Response(
    buildWhiteLabelReportHtml({
      report,
      branding,
      share: shareView,
      origin: url.origin,
      clientSummary,
      ...(await reportInsights(env, share.owner_email, report))
    }),
    {
      headers: secureHeaders({
        "cache-control": "no-store",
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex, nofollow"
      })
    }
  );
}

/** @param {Request} request @param {Env} env */
export async function unlockClientReport(request, env) {
  const url = new URL(request.url);
  const id = clientReportShareId(url.pathname, "/unlock");
  if (!isSafeUuid(id)) return linkGone(request, env, id);
  const share = await activeReportShare(env, id);
  const domainCheck = await clientReportHostAccess(env, request, share);
  if (!domainCheck.ok) return linkGone(request, env, id, domainCheck, domainCheck.error);
  if (!share) return linkGone(request, env, id, domainCheck);
  const branding = await reportBrandingForOwner(env, share.owner_email);
  const shareView = await localizedShare(env, share);
  const parsed = await passwordFromRequest(request);
  if (parsed.error) return clientReportLockedResponse(request, branding, shareView, 400, parsed.error.error);
  const { password } = parsed.data;
  const unlocked = async (unlockedShare = share) =>
    new Response("", {
      status: 303,
      headers: secureHeaders({
        "cache-control": "no-store",
        location: `/r/${encodeURIComponent(share.id)}`,
        "set-cookie": await clientReportCookie(request, env, unlockedShare)
      })
    });
  if (!share.password_hash || (await clientReportUnlocked(request, env, share))) return unlocked();
  const quota = await clientReportUnlockQuotaStatus(request, env, share);
  if (!quota.ok) return clientReportLockedResponse(request, branding, shareView, 429, quota.error);
  if (await verifyReportSharePassword(password, share.password_hash)) {
    await quota.release();
    return unlocked(await upgradeLegacySharePassword(env, share, password));
  }
  const reportRow = await env.WAITLIST_DB.prepare(
    `SELECT report_json FROM audit_reports WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(share.report_id, share.owner_email)
    .first();
  const report = parseJson(reportRow ? await reportJsonForRow(env, reportRow) : "", {});
  return clientReportLockedResponse(
    request,
    branding,
    shareView,
    401,
    clientText(shareView.locale.language, "passwordMismatch"),
    report
  );
}

/** @param {Request} request @param {BrandingInput} branding @param {ReportShare} share @param {number} [status] @param {string} [error] @param {StoredReport} [report] */
export function clientReportLockedResponse(request, branding, share, status = 401, error = "", report = {}) {
  const url = new URL(request.url);
  const gone = status === 403 || status === 404;
  return new Response(
    buildWhiteLabelReportHtml({ report, branding, share, origin: url.origin, locked: true, gone, error }),
    {
      status,
      headers: secureHeaders({
        "cache-control": "no-store",
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex, nofollow"
      })
    }
  );
}
