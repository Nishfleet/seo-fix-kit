import { comparableHost } from "../../../shared/fix-apply/ops.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../../lib/auth.js";
import { adapterFor, loadConnection } from "../../lib/fix-connections.js";
import { json, jsonNoStore, secureHeaders } from "../../lib/http.js";
import { ensureRepairQueueRows } from "../../lib/repair-agent-actions.js";
import { ownerReportRow } from "../../lib/report-data.js";
import { isSafeUuid, parseJson } from "../../lib/text.js";
import { reportFixesUnlocked } from "../fix-kit.js";

/** @typedef {import("../../lib/report-data.js").ReportAccess} ReportAccess */
/** @typedef {import("../../lib/report-data.js").ReportRow} ReportRow */
/** @typedef {import("../../../shared/fix-apply/site-tools.js").SiteReport & { pageSummaries?: unknown[] | null,
 *   findings?: { title?: string, linkSuggestions?: { source?: string, target?: string, anchor?: string }[] }[] }} FixReport
 * The stored audit report, as far as the CMS routes read it */
/** @typedef {NonNullable<Awaited<ReturnType<typeof loadConnection>>>} LoadedConnection */
/** @typedef {{ response: Response, access?: undefined } | { response?: undefined, access: ReportAccess }} FixSession */
/** @typedef {{ response: Response, access?: undefined, report?: undefined, row?: undefined, reportId?: undefined, siteHost?: undefined }} FixRefusal */
/** @typedef {{ response?: undefined, access: ReportAccess, report: FixReport, row: ReportRow, reportId: string, siteHost: string }} FixContext */

export const PROVIDER_LABELS = {
  wordpress: "WordPress",
  shopify: "Shopify",
  webflow: "Webflow",
  ghost: "Ghost",
  contentful: "Contentful",
  sanity: "Sanity",
  hubspot: "HubSpot",
  wix: "Wix",
  bigcommerce: "BigCommerce",
  magento: "Magento",
  strapi: "Strapi",
  storyblok: "Storyblok",
  duda: "Duda",
  payload: "Payload",
  datocms: "DatoCMS"
};

const LOCKED = {
  error: "Applying fixes in your CMS comes with the Fix Pack for this report.",
  code: "CMS_FIXES_LOCKED"
};

/** @param {Request} request */
export const appOrigin = (request) => new URL(request.url).origin;

export const STATE_COOKIE = "sfk_cms_connect";

/** @param {string} location */
export function redirectTo(location) {
  const headers = secureHeaders({
    location,
    "cache-control": "no-store",
    "set-cookie": `${STATE_COOKIE}=; Path=/api/fix-connections; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
  });
  headers.set("referrer-policy", "no-referrer");
  return new Response(null, { status: 302, headers });
}

/** @param {string} reportId @param {Record<string, string>} query */
export const reportPath = (reportId, query) =>
  `/beta/reports/${encodeURIComponent(reportId || "")}?${new URLSearchParams(query)}`;

/** @param {Request} request */
const viaApi = (request) => new URL(request.url).pathname.startsWith("/v1/");

/** @param {Request} request a CMS fix or redirect request
 * @param {Env} env worker env
 * @returns {Promise<FixSession>} the caller's access, or the 401 to send before
 *   anything in the body is read
 */
export async function cmsFixSession(request, env) {
  if (viaApi(request)) {
    const access = await apiAccessStatus(request, env);
    return access.ok ? { access } : { response: apiAccessResponse(access) };
  }
  const access = await betaAccessStatus(request, env);
  if (!access.ok) return { response: betaAccessResponse(access) };
  return { access };
}

/** @param {Env} env @param {ReportAccess} access @param {string} id @returns {Promise<string>} */
async function auditReportId(env, access, id) {
  if (!isSafeUuid(id)) return id;
  const job = await env.WAITLIST_DB.prepare(`SELECT report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  return /** @type {string | null | undefined} */ (job?.report_id) || id;
}

/** @param {Request} request @param {Env} env @param {string} auditOrReportId
 * @returns {Promise<FixRefusal | FixContext>} */
export async function reportContext(request, env, auditOrReportId) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base;
  const reportId = viaApi(request) ? await auditReportId(env, base.access, auditOrReportId) : auditOrReportId;
  const row = await ownerReportRow(env, reportId, base.access);
  const report = row ? parseJson(row.report_json, null) : null;
  if (!row || !report) return { response: json({ error: "Report not found." }, 404) };
  const siteHost = comparableHost(report.url || row.url || row.target_host || "");
  return { access: base.access, report, row, reportId, siteHost };
}

/** @param {Request} request @param {Env} env @param {string} auditOrReportId
 * @returns {Promise<FixRefusal | FixContext>} */
export async function unlockedReportContext(request, env, auditOrReportId) {
  const context = await reportContext(request, env, auditOrReportId);
  if (context.response) return context;
  if (!(await reportFixesUnlocked(env, context.access, context.reportId)))
    return { response: jsonNoStore(LOCKED, 402) };
  return context;
}

/** @param {Env} env @param {Pick<FixContext, "access" | "reportId" | "report">} context */
export const repairItems = async (env, context) =>
  ensureRepairQueueRows(env, context.access, context.reportId, context.report);

/** @param {Env} env
 * @param {Pick<FixContext, "access" | "siteHost">} context
 * @param {string} connectionId
 * @returns {Promise<{ response: Response, connection?: undefined, adapter?: undefined } |
 *   { response?: undefined, connection: LoadedConnection, adapter: import("../../../shared/fix-apply/types").FixAdapter }>} */
export async function connectionForReport(env, context, connectionId) {
  let connection;
  try {
    connection = await loadConnection(env, context.access.ownerEmail, connectionId);
  } catch (error) {
    return {
      response: jsonNoStore(
        { error: String(/** @type {Error | undefined} */ (error)?.message || error).slice(0, 300) },
        409
      )
    };
  }
  if (!connection) return { response: jsonNoStore({ error: "Connect your CMS first." }, 404) };
  if (connection.siteHost !== context.siteHost) {
    return {
      response: jsonNoStore(
        { error: `That connection is for ${connection.siteHost}, but this report is for ${context.siteHost}.` },
        409
      )
    };
  }
  const adapter = adapterFor(connection.provider, env);
  if (!adapter) return { response: jsonNoStore({ error: "Unknown CMS." }, 400) };
  return { connection, adapter };
}

/** @param {unknown} error */
export const cmsError = (error) =>
  jsonNoStore(
    {
      error: `Your CMS could not be reached: ${String(/** @type {Error | undefined} */ (error)?.message || error).slice(0, 300)}`
    },
    502
  );
