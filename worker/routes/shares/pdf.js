import { recordProductEvent } from "../../lib/product-events.js";
import { buildWhiteLabelReportHtml, whiteLabelReportFilename } from "../../../shared/white-label-report.js";
import { betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { json, jsonNoStore, secureHeaders } from "../../lib/http.js";
import { ownerReportRow, reportJsonForRow } from "../../lib/report-data.js";
import { checkQuotaSet, sha256Hex, requestNetworkHash } from "../../lib/security.js";
import { newReference } from "../../lib/error-pages.js";
import { logServerError } from "../../lib/server-errors.js";
import { cleanText, hourWindow, isSafeUuid, parseJson, safeHostname } from "../../lib/text.js";
import { reportClientLocale } from "../../lib/workspace-settings.js";
import { reportIdFromSuffixPath } from "../reports.js";
import { hasFullReportAccess } from "../../lib/plan-access.js";
import { reportInsights } from "../../lib/agency-insights.js";
import { publishedClientSummary } from "../../lib/client-summary.js";
import { reportBrandingForOwner, savedBrandingForOwner } from "../../lib/report-branding.js";
import {
  sharePaused,
  linkGoneText,
  reportGoneText,
  liveShareReportRow,
  clientReportLockedResponse
} from "./client-view.js";
import { clientReportHostAccess } from "./domains.js";
import { localizedShare } from "./links.js";
import { activeReportShare, clientReportShareId } from "./common.js";
import { clientReportUnlocked } from "./passwords.js";

const REPORT_PDF_RENDERS_PER_HOUR = 10;

/** @typedef {import("../../../shared/white-label-report.js").WhiteLabelReportInput} WhiteLabelReportInput */
/** @typedef {Required<Pick<WhiteLabelReportInput, "report" | "branding" | "share">>} PdfSubject */

/** @param {Request} request @param {Env} env */
export async function getPrivateReportPdf(request, env) {
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return betaAccessResponse(access);
  const url = new URL(request.url);
  const reportId = reportIdFromSuffixPath(url.pathname, "/client.pdf");
  const row = await ownerReportRow(env, reportId, access);
  if (!row) return json({ error: "Report not found." }, 404);
  const report = parseJson(row.report_json, {});
  const branding = await reportBrandingForOwner(env, access.ownerEmail);
  const share = {
    id: "",
    clientName: cleanText(url.searchParams.get("clientName") || safeHostname(report.url || row.url || ""), 120),
    locale: await reportClientLocale(env, access.ownerEmail, row.id || reportId)
  };
  await recordProductEvent(env, access.ownerEmail, "white_label_pdf");
  return renderWorkerWhiteLabelPdf(env, {
    report,
    branding,
    share,
    origin: url.origin,
    ...(await reportInsights(env, access.ownerEmail, report)),
    clientSummary: await publishedClientSummary(env, row.id || reportId, share.locale.language),
    includeDraftBriefs: true,
    cacheKey: `report-pdfs/owner/${row.id || reportId}.pdf`,
    missQuota: () => reportPdfRenderQuotaStatus(env, `owner:${access.ownerEmail}`)
  });
}

/** @param {Request} request @param {Env} env */
export async function getClientReportPdf(request, env) {
  const url = new URL(request.url);
  const id = clientReportShareId(url.pathname, ".pdf");
  if (!isSafeUuid(id)) return json({ error: linkGoneText() }, 404);
  const share = await activeReportShare(env, id);
  const domainCheck = await clientReportHostAccess(env, request, share);
  if (!domainCheck.ok) return json({ error: domainCheck.error }, 404);
  if (!share) return json({ error: linkGoneText() }, 404);
  const branding = await reportBrandingForOwner(env, share.owner_email);
  const shareView = await localizedShare(env, share);
  const reportRow = await liveShareReportRow(env, share);
  if (!reportRow) {
    return json({ error: reportGoneText(branding, shareView.locale.language) }, 404);
  }
  if (!(await hasFullReportAccess(env, { ownerEmail: share.owner_email }, share.report_id))) {
    return json(
      { error: sharePaused(await savedBrandingForOwner(env, share.owner_email), shareView.locale.language) },
      403
    );
  }
  if (share.password_hash && !(await clientReportUnlocked(request, env, share))) {
    return clientReportLockedResponse(request, branding, shareView, 401);
  }
  const report = parseJson(await reportJsonForRow(env, reportRow), {});
  await recordProductEvent(env, share.owner_email, "white_label_pdf");
  return renderWorkerWhiteLabelPdf(env, {
    report,
    branding,
    share: shareView,
    origin: url.origin,
    ...(await reportInsights(env, share.owner_email, report)),
    clientSummary: await publishedClientSummary(env, share.report_id, shareView.locale.language),
    cacheKey: `report-pdfs/shares/${share.id}.pdf`,
    missQuota: async () => reportPdfRenderQuotaStatus(env, `ip:${await requestNetworkHash(request, env)}`)
  });
}

const whiteLabelPdfVersionForHtml = async (/** @type {string} */ html) =>
  (await sha256Hex(`white-label-pdf:v1:${html}`)).slice(0, 32);

/** @param {WhiteLabelReportInput} args */
export const whiteLabelPdfCacheVersion = async (args) => whiteLabelPdfVersionForHtml(buildWhiteLabelReportHtml(args));

/** @param {BodyInit} body
 * @param {PdfSubject} subject */
function whiteLabelPdfResponse(body, { report, branding, share }) {
  const headers = secureHeaders();
  headers.set("cache-control", "no-store");
  headers.set("content-disposition", `attachment; filename="${whiteLabelReportFilename({ report, branding, share })}"`);
  headers.set("content-type", "application/pdf");
  headers.set("x-robots-tag", "noindex, nofollow");
  return new Response(body, { headers });
}

/** @param {Env} env
 * @param {WhiteLabelReportInput & PdfSubject & { origin: string, cacheKey?: string, missQuota?: (() => ReturnType<typeof checkQuotaSet>) | null }} input */
export async function renderWorkerWhiteLabelPdf(
  env,
  {
    report,
    branding,
    share,
    origin,
    includeDraftBriefs = false,
    cacheKey = "",
    missQuota = null,
    implementation = null,
    peerBenchmark = null,
    aiVisibility = null,
    aiTraffic = null,
    reviewThemes = null,
    clientSummary = null
  }
) {
  const args = {
    report,
    branding,
    share,
    origin,
    includeDraftBriefs,
    implementation,
    peerBenchmark,
    aiVisibility,
    aiTraffic,
    reviewThemes,
    clientSummary
  };
  const html = buildWhiteLabelReportHtml(args);
  const version = cacheKey ? await whiteLabelPdfVersionForHtml(html) : "";
  if (cacheKey && env.REPORTS) {
    const cached = await env.REPORTS.get(cacheKey).catch(() => null);
    if (cached && cached.customMetadata?.version === version) return whiteLabelPdfResponse(cached.body, args);
  }
  if (missQuota) {
    const quota = await missQuota();
    if (!quota.ok) return jsonNoStore({ error: quota.error, resetAt: quota.resetAt }, 429);
  }
  if (!env.BROWSER) {
    return jsonNoStore(
      { error: "PDF export is not set up on this server yet. Email support@seofixkit.com for a PDF copy." },
      503
    );
  }
  let browser = null;
  try {
    browser = await (await import("@cloudflare/puppeteer")).default.launch(env.BROWSER);
    const page = await browser.newPage();
    const untilIdle =
      /** @type {import("@cloudflare/puppeteer").SetContentWaitForOptions} @description the package's types leave
       * networkidle0 out of setContent, though its runtime accepts it */ (
        /** @type {unknown} */ ({ waitUntil: "networkidle0" })
      );
    await page.setContent(html, untilIdle);
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: "24px", right: "24px", bottom: "28px", left: "24px" }
    });
    if (cacheKey && env.REPORTS) {
      await env.REPORTS.put(cacheKey, pdf, {
        httpMetadata: { contentType: "application/pdf" },
        customMetadata: { version }
      }).catch(() => {});
    }
    return whiteLabelPdfResponse(pdf, args);
  } catch (error) {
    const reference = newReference();
    await logServerError(env, `white-label-pdf (ref ${reference})`, error);
    return jsonNoStore(
      {
        error: `The PDF could not be made right now. Try again in a minute. If it keeps happening, quote reference ${reference}.`,
        reference
      },
      500
    );
  } finally {
    await browser?.close?.().catch(() => {});
  }
}

/** @param {Env} env
 * @param {string} bucketKey */
async function reportPdfRenderQuotaStatus(env, bucketKey) {
  const hour = hourWindow(new Date());
  return checkQuotaSet(env, [
    {
      bucket: `report-pdf:${bucketKey}:${hour.key}`,
      limit: REPORT_PDF_RENDERS_PER_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many PDF downloads right now. Try again in an hour."
    }
  ]);
}
