import { clearConnectionBroken, markConnectionBroken } from "../lib/connection-alerts.js";
import { fixApplyHold } from "../../shared/fix-apply/controls.js";
import { loadFixApplyControls } from "../lib/fix-apply-controls.js";
import { clampPageLimit } from "../../shared/audit-engine.js";
import { applyFixes, previewFixes, rollbackFixes, signInRefused, verifyLive } from "../../shared/fix-apply/engine.js";
import { opsFromDrafts } from "../../shared/ai-page-fixes.js";
import {
  detectSitePlatform,
  robotsTxtNeedsReview,
  suggestedRobotsTxt,
  suggestedSiteOps
} from "../../shared/fix-apply/site-tools.js";
import { LINK_ISSUE_ID, opsFromLinkSuggestions } from "../../shared/fix-apply/content-links.js";
import { comparableHost, mergeOps, opsFromRepairItems, robotsContentSignal } from "../../shared/fix-apply/ops.js";
import {
  SHOPIFY_SCOPES,
  normalizeShopDomain,
  shopifyEmbedActivationUrl,
  shopifyOAuthHmacMessage,
  shopifyShopInfo
} from "../../shared/fix-apply/shopify.js";
import {
  WEBFLOW_HOSTS,
  WEBFLOW_SCOPES,
  webflowFieldNote,
  webflowHosts,
  webflowJson,
  webflowSiteHosts
} from "../../shared/fix-apply/webflow.js";
import {
  WORDPRESS_APP_ID,
  restRootFromLinkHeader,
  deleteWordPressAppPassword,
  replaceWordPressAppPassword,
  revokeWordPressAppPassword,
  wordpressCurrentUser,
  wordpressPasswordInUse,
  wordpressSiteInfo
} from "../../shared/fix-apply/wordpress.js";
import {
  WORDPRESS_PLUGIN_README,
  WORDPRESS_PLUGIN_SLUG,
  WORDPRESS_PLUGIN_VERSION,
  wordpressPluginZip,
  wordpressPluginZipSha256
} from "../../shared/fix-apply/wordpress-plugin.js";
import { rerunReportProvesIssue, repairProofIssueForAction } from "../../shared/repair-action-rules.js";
import { publicUrlStatus } from "../../shared/url-safety.js";
import { loadAiDrafts } from "../lib/ai-page-fixes.js";
import { templateOpsFor } from "../lib/meta-templates.js";
import { indexNowOps, indexNowStatus, pingIndexNow } from "../lib/index-now-sites.js";
import { apiAccessResponse, apiAccessStatus, betaAccessResponse, betaAccessStatus } from "../lib/auth.js";
import {
  adapterFor,
  customerSiteRequest,
  siteRedirectTarget,
  deleteConnectionRow,
  exchangeShopifyCode,
  listConnections,
  loadConnection,
  providerAvailability,
  webflowClient,
  saveConnection,
  shopifyTokenCredentials,
  touchConnection,
  vendorRequest
} from "../lib/fix-connections.js";
import { cookieValue, json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { ensureRepairQueueRows } from "../lib/repair-agent-actions.js";
import { ownerReportRow } from "../lib/report-data.js";
import { hmacSha256Base64, hmacSha256Hex, signState, timingSafeEqualText, verifyState } from "../lib/secret-box.js";
import { isSafeUuid, parseJson } from "../lib/text.js";
import { body, parseJsonBody, text, z } from "../lib/validation.js";
import { createAuditJob, enqueueAuditJob, activeAuditJobForTarget } from "./audits.js";
import {
  endShopifyPlansForShop,
  shopifyOneTimePurchaseUpdated,
  shopifySubscriptionUpdated
} from "./billing/shopify-charges.js";
import { reportFixesUnlocked } from "./fix-kit.js";
import { filterVisible } from "../lib/team-sites.js";
import { reportServedError } from "../../shared/served-error.js";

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

const OpSchema = z.object({
  pageUrl: z.string().max(2048),
  key: z.string().max(2100),
  value: z.string().max(20000).nullable(),
  issueIds: z.array(z.string().max(160)).max(50).optional()
});
const PreviewBody = body({ connectionId: text(64), ops: z.array(OpSchema).max(100).optional() });
const ApplyBody = body({
  connectionId: text(64),
  ops: z.array(OpSchema).min(1).max(100),
  expectedBefore: z
    .union([
      z.record(z.string(), z.string().max(20000).nullable()),
      z
        .array(
          z.object({
            pageUrl: z.string().max(2048),
            key: z.string().max(2100),
            before: z.string().max(20000).nullable()
          })
        )
        .max(100)
    ])
    .optional(),
  publish: z.boolean().optional(),
  publishAll: z.boolean().optional()
});
const StartBody = body({ reportId: text(120), siteUrl: text(500), shop: text(200), region: text(10) });

export const appOrigin = (request) => new URL(request.url).origin;

const STATE_COOKIE = "sfk_cms_connect";

export function redirectTo(location) {
  const headers = secureHeaders({
    location,
    "cache-control": "no-store",
    "set-cookie": `${STATE_COOKIE}=; Path=/api/fix-connections; Max-Age=0; HttpOnly; Secure; SameSite=Lax`
  });
  headers.set("referrer-policy", "no-referrer");
  return new Response(null, { status: 302, headers });
}

export async function connectStart(env, payload, authorizeUrl, extra = {}) {
  const nonce = crypto.randomUUID();
  const state = await signState(env, { ...payload, n: nonce });
  const response = jsonNoStore({ ok: true, authorizeUrl: authorizeUrl(state), ...extra });
  response.headers.append(
    "set-cookie",
    `${STATE_COOKIE}=${nonce}; Path=/api/fix-connections; Max-Age=900; HttpOnly; Secure; SameSite=Lax`
  );
  return response;
}

export const reportPath = (reportId, query) =>
  `/beta/reports/${encodeURIComponent(reportId || "")}?${new URLSearchParams(query)}`;

const viaApi = (request) => new URL(request.url).pathname.startsWith("/v1/");

/** @param {Request} request a CMS fix or redirect request
 * @param {object} env worker env
 * @returns {Promise<{ response?: Response, access?: object }>} the caller's access, or the 401 to send before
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

async function auditReportId(env, access, id) {
  if (!isSafeUuid(id)) return id;
  const job = await env.WAITLIST_DB.prepare(`SELECT report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`)
    .bind(id, access.ownerEmail)
    .first();
  return job?.report_id || id;
}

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

export async function unlockedReportContext(request, env, auditOrReportId) {
  const context = await reportContext(request, env, auditOrReportId);
  if (context.response) return context;
  if (!(await reportFixesUnlocked(env, context.access, context.reportId)))
    return { response: jsonNoStore(LOCKED, 402) };
  return context;
}

const repairItems = async (env, context) =>
  ensureRepairQueueRows(env, context.access, context.reportId, context.report);

export const candidateOps = async (env, context) =>
  opsFromDrafts(
    await loadAiDrafts(env, context.access.ownerEmail, context.reportId),
    mergeOps([
      ...opsFromRepairItems(await repairItems(env, context)),
      ...opsFromLinkSuggestions(context.report),
      ...(await robotsOps(context.report)),
      ...suggestedSiteOps(context.report),
      ...(await indexNowOps(env, context.report, context.siteHost)),
      ...(await templateOpsFor(env, context.access.ownerEmail, context.siteHost, context.report))
    ])
  );

export const SUGGESTED_CONTENT_SIGNAL = "search=yes, ai-input=yes, ai-train=no";

async function robotsOps(report) {
  try {
    const url = new URL("/robots.txt", report.origin || report.url || report.pages?.[0]?.url).href;
    const response = await customerSiteRequest(
      url,
      { headers: { accept: "text/plain", "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)" } },
      { followRedirects: true }
    );
    const body = response.ok ? (await response.text()).slice(0, 512_000) : "";
    const ops = [];
    const op = robotsTxtNeedsReview(report) ? suggestedRobotsTxt(report, { status: response.status, body }) : null;
    if (op) ops.push(op);
    if (response.status < 500 && !robotsContentSignal(body))
      ops.push({
        pageUrl: url,
        key: "contentSignal",
        value: SUGGESTED_CONTENT_SIGNAL,
        issueIds: ["suggest-content-signal"]
      });
    return ops;
  } catch {
    return [];
  }
}

export async function connectionForReport(env, context, connectionId) {
  let connection;
  try {
    connection = await loadConnection(env, context.access.ownerEmail, connectionId);
  } catch (error) {
    return { response: jsonNoStore({ error: String(error?.message || error).slice(0, 300) }, 409) };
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

function publicApplication(row = {}) {
  const changes = parseJson(row.changes_json, []);
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    published: Boolean(row.published),
    changes: changes.map((change) => ({
      pageUrl: change.pageUrl,
      key: change.key,
      before: change.before,
      after: change.after,
      requested: change.requested,
      issueIds: change.issueIds || [],
      field: webflowFieldNote(change.target, change.key),
      target: { label: change.target?.label || "", adminUrl: change.target?.adminUrl || "" }
    })),
    result: parseJson(row.result_json, null),
    verify: parseJson(row.verify_json, null),
    rerunJobId: row.rerun_job_id || "",
    error: row.error || "",
    createdAt: row.created_at,
    appliedAt: row.applied_at || "",
    rolledBackAt: row.rolled_back_at || "",
    verifiedAt: row.verified_at || ""
  };
}

const loadApplication = async (env, context, applicationId) =>
  env.WAITLIST_DB.prepare(`SELECT * FROM fix_applications WHERE id = ? AND report_id = ? AND owner_email = ? LIMIT 1`)
    .bind(String(applicationId || ""), context.reportId, context.access.ownerEmail)
    .first();

export async function setQueueStatus(env, context, issueIds, status) {
  const ids = [...new Set(issueIds.filter(Boolean))];
  if (!ids.length) return;
  await env.WAITLIST_DB.prepare(
    `UPDATE repair_queue_items SET status = ?, action_mode = 'cms_draft', updated_at = ?, updated_by_email = ? WHERE
      report_id = ? AND owner_email = ? AND issue_id IN (${ids.map(() => "?").join(", ")})`
  )
    .bind(
      status,
      new Date().toISOString(),
      context.access.ownerEmail,
      context.reportId,
      context.access.ownerEmail,
      ...ids
    )
    .run();
}

const cmsError = (error) =>
  jsonNoStore({ error: `Your CMS could not be reached: ${String(error?.message || error).slice(0, 300)}` }, 502);

export async function listFixConnections(request, env) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base.response;
  return jsonNoStore({
    ok: true,
    providers: providerAvailability(env),
    connections: filterVisible(base.access, await listConnections(env, base.access.ownerEmail), (row) => row.siteHost)
  });
}

const UNINSTALL_NOTES = {
  wordpress:
    "Deleting the SEO Fix Kit Connector plugin removes its saved check, the fields it kept itself and the app passwords it was given. Fields written into your SEO plugin stay unless you undo them here first.",
  shopify:
    "Uninstalling the Shopify app ends its billing and removes our access. Shopify keeps the titles and descriptions we wrote unless you undo them here first.",
  webflow: "Removing access in Webflow keeps the fields we wrote unless you undo them here first."
};

async function appliedForConnection(env, ownerEmail, connectionId) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_applications WHERE owner_email = ? AND connection_id = ? AND status IN ('applied', 'partially_applied', 'partially_rolled_back')
      ORDER BY created_at DESC LIMIT 200`
  )
    .bind(ownerEmail, connectionId)
    .all();
  return rows.results || [];
}

async function ownedConnection(request, env, params) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base;
  let connection;
  try {
    connection = await loadConnection(env, base.access.ownerEmail, params.id);
  } catch (error) {
    return { response: jsonNoStore({ error: String(error?.message || error).slice(0, 300) }, 409) };
  }
  if (!connection) return { response: jsonNoStore({ error: "Connection not found." }, 404) };
  return { access: base.access, connection };
}

export async function getUninstallCheck(request, env, params) {
  const owned = await ownedConnection(request, env, params);
  if (owned.response) return owned.response;
  const rows = await appliedForConnection(env, owned.access.ownerEmail, owned.connection.id);
  const changes = rows.flatMap((row) =>
    parseJson(row.changes_json, []).map((change) => ({
      pageUrl: change.pageUrl,
      key: change.key,
      before: change.before ?? "",
      after: change.after ?? "",
      appliedAt: row.applied_at
    }))
  );
  return jsonNoStore({
    ok: true,
    provider: owned.connection.provider,
    siteHost: owned.connection.siteHost,
    applications: rows.length,
    changes: changes.slice(0, 500),
    note: UNINSTALL_NOTES[owned.connection.provider] || ""
  });
}

export async function revertAllFixes(request, env, params) {
  const owned = await ownedConnection(request, env, params);
  if (owned.response) return owned.response;
  const adapter = adapterFor(owned.connection.provider, env);
  if (!adapter) return jsonNoStore({ error: "Unknown CMS." }, 400);
  const totals = { applications: 0, restored: 0, changedSince: 0, failed: 0, publishHeld: "" };
  for (const row of await appliedForConnection(env, owned.access.ownerEmail, owned.connection.id)) {
    let result;
    try {
      result = await rollbackFixes(adapter, owned.connection, parseJson(row.changes_json, []), {
        publish: Boolean(row.published)
      });
    } catch (error) {
      return jsonNoStore(
        { ...totals, error: `Your CMS could not be reached: ${String(error?.message || error).slice(0, 300)}` },
        502
      );
    }
    totals.applications += 1;
    totals.restored += result.restored.length + result.alreadyRestored.length;
    totals.changedSince += result.changedSince.length;
    totals.failed += result.failed.length;
    totals.publishHeld ||= result.publishHeld || "";
    await finishApplication(env, row.id, result.ok ? "rolled_back" : "partially_rolled_back", {
      error: result.error || result.failed[0]?.error || "",
      result: {
        restored: result.restored.length,
        changedSince: result.changedSince.length,
        failed: result.failed.length,
        ...(result.publishHeld && { publishHeld: result.publishHeld })
      },
      rolledBackAt: new Date().toISOString()
    });
    await setQueueStatus(
      env,
      { access: owned.access, reportId: row.report_id },
      [...result.restored, ...result.alreadyRestored].flatMap((change) => change.issueIds || []),
      "open"
    );
    if (result.rateLimited) return jsonNoStore({ ok: false, ...totals, rateLimited: true, error: result.error }, 429);
  }
  return jsonNoStore({ ok: totals.failed === 0, ...totals });
}

export async function deleteFixConnection(request, env, params) {
  const base = await cmsFixSession(request, env);
  if (base.response) return base.response;
  let connection;
  try {
    connection = await loadConnection(env, base.access.ownerEmail, params.id);
  } catch {
    connection = null;
  }
  const revoked = connection ? await revokeAccess(env, connection) : false;
  const deleted = await deleteConnectionRow(env, base.access.ownerEmail, params.id);
  if (!deleted) return jsonNoStore({ error: "Connection not found." }, 404);
  return jsonNoStore({ ok: true, revoked });
}

async function revokeAccess(env, connection) {
  try {
    if (connection.provider === "wordpress")
      return (await revokeWordPressAppPassword(customerSiteRequest, connection)) > 0;
    if (connection.provider === "shopify") {
      const response = await vendorRequest(`https://${connection.meta.shop}/admin/api_permissions/current.json`, {
        method: "DELETE",
        headers: { "x-shopify-access-token": connection.credentials.accessToken }
      });
      return response.ok;
    }
    if (connection.provider === "webflow") {
      const client = webflowClient(env, connection.meta?.region === "eu" ? "eu" : "us");
      if (!client) return false;
      const response = await vendorRequest(`${webflowHosts(connection).app}/oauth/revoke_authorization`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_id: client.id,
          client_secret: client.secret,
          access_token: connection.credentials.accessToken
        })
      });
      return response.ok;
    }
    if (connection.provider === "hubspot" && connection.credentials.refreshToken) {
      const response = await vendorRequest(
        `https://api.hubapi.com/oauth/v1/refresh-tokens/${encodeURIComponent(connection.credentials.refreshToken)}`,
        { method: "DELETE" }
      );
      return response.ok;
    }
  } catch (error) {
    console.error("CMS access revoke failed", {
      provider: connection.provider,
      error: error?.message || String(error)
    });
  }
  return false;
}

async function startContext(request, env, provider) {
  if (!providerAvailability(env)[provider]) {
    return {
      response: jsonNoStore({ error: `${PROVIDER_LABELS[provider]} connections are not switched on yet.` }, 503)
    };
  }
  const parsed = await parseJsonBody(request, StartBody);
  if (parsed.error) return { response: jsonNoStore(parsed.error, 400) };
  const context = await unlockedReportContext(request, env, parsed.data.reportId);
  if (context.response) return context;
  return { ...context, body: parsed.data };
}

export async function startWordPressConnection(request, env) {
  const context = await startContext(request, env, "wordpress");
  if (context.response) return context.response;
  const siteStatus = publicUrlStatus(context.body.siteUrl || context.report.url || "");
  if (!siteStatus.ok) return jsonNoStore({ error: "Enter your WordPress site address." }, 400);
  const siteUrl = new URL(siteStatus.url);
  if (siteUrl.protocol !== "https:") {
    return jsonNoStore({ error: "WordPress only allows app connections over https. Use your https address." }, 400);
  }
  if (comparableHost(siteUrl.href) !== context.siteHost) {
    return jsonNoStore(
      { error: `This report is for ${context.siteHost}. Connect the WordPress site at that address.` },
      400
    );
  }
  let restRoot;
  let info;
  try {
    const home = await customerSiteRequest(siteUrl.origin + "/", { method: "HEAD" }, { followRedirects: true });
    restRoot = restRootFromLinkHeader(home.headers.get("link") || "", siteUrl.origin);
    if (comparableHost(restRoot) !== context.siteHost || !restRoot.startsWith("https://")) {
      restRoot = new URL("/wp-json/", siteUrl.origin).href;
    }
    info = await wordpressSiteInfo((url, init) => customerSiteRequest(url, init, { followRedirects: true }), restRoot);
  } catch {
    return jsonNoStore(
      { error: "We could not find the WordPress REST API on this site. Is it a WordPress site with the REST API on?" },
      400
    );
  }
  if (!info.authorizeUrl || comparableHost(info.authorizeUrl) !== context.siteHost) {
    return jsonNoStore(
      {
        error:
          "Application Passwords are turned off on this WordPress site (often by a security plugin). Turn them on, then try again.",
        code: "WP_APP_PASSWORDS_OFF"
      },
      400
    );
  }
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "wordpress", r: context.reportId, h: context.siteHost, root: restRoot },
    (state) => {
      const callback = `${appOrigin(request)}/api/fix-connections/wordpress/callback?state=${encodeURIComponent(state)}`;
      const authorize = new URL(info.authorizeUrl);
      authorize.searchParams.set("app_name", "SEO Fix Kit");
      authorize.searchParams.set("app_id", WORDPRESS_APP_ID);
      authorize.searchParams.set("success_url", callback);
      authorize.searchParams.set("reject_url", `${callback}&rejected=1`);
      return authorize.href;
    },
    { pluginInstalled: info.pluginInstalled }
  );
}

export async function callbackState(request, env, provider) {
  const url = new URL(request.url);
  const state = await verifyState(env, url.searchParams.get("state") || "");
  if (!state || state.p !== provider)
    return { response: json({ error: "This connection link expired. Start again." }, 400) };
  if (!timingSafeEqualText(cookieValue(request, STATE_COOKIE), state.n || "")) {
    return { response: json({ error: "Finish connecting in the same browser you started in." }, 403) };
  }
  return { url, state };
}

export async function finishWordPressConnection(request, env) {
  const context = await callbackState(request, env, "wordpress");
  if (context.response) return context.response;
  const { url, state } = context;
  if (url.searchParams.get("rejected") || url.searchParams.get("success") === "false") {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress access was not approved." }));
  }
  const siteUrl = url.searchParams.get("site_url") || "";
  const userLogin = url.searchParams.get("user_login") || "";
  const appPassword = url.searchParams.get("password") || "";
  if (!userLogin || !appPassword || comparableHost(siteUrl) !== state.h) {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress did not send back a usable login." }));
  }
  const received = { id: "pending", meta: { restRoot: state.root }, credentials: { userLogin, appPassword } };
  let user;
  let info;
  try {
    user = await wordpressCurrentUser(customerSiteRequest, received);
    info = await wordpressSiteInfo(customerSiteRequest, state.root);
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "WordPress rejected the new app password." }));
  }
  const caps = user?.capabilities || {};
  if (!caps.edit_pages && !caps.edit_others_posts) {
    await discardWordPressPassword(received);
    return redirectTo(
      reportPath(state.r, {
        cms_error: "Connect a WordPress Editor or Administrator. That user cannot edit every page on the site."
      })
    );
  }
  let replaced = null;
  try {
    replaced = await replaceWordPressAppPassword(customerSiteRequest, received);
    await deleteWordPressAppPassword(
      customerSiteRequest,
      { ...received, credentials: replaced.credentials },
      replaced.previousUuid
    );
    await saveConnection(env, {
      ownerEmail: state.o,
      provider: "wordpress",
      siteHost: state.h,
      accountLabel: `${info.name || state.h} (${userLogin})`,
      meta: {
        restRoot: state.root,
        pluginInstalled: info.pluginInstalled,
        passwordReplacedAt: new Date().toISOString()
      },
      credentials: replaced.credentials
    });
  } catch {
    if (replaced)
      await deleteWordPressAppPassword(customerSiteRequest, received, replaced.credentials.uuid).catch(() => {});
    const left = !(await discardWordPressPassword(received));
    return redirectTo(
      reportPath(state.r, {
        cms_error: `WordPress would not let us set up the connection's own app password, so nothing was saved.${
          left
            ? " Remove the “SEO Fix Kit” app password under Users → Profile in WordPress, then connect again."
            : " Connect again, and if it fails twice, check that a security plugin is not blocking app passwords."
        }`
      })
    );
  }
  return redirectTo(reportPath(state.r, { cms: "wordpress" }));
}

/** @param {{ meta: { restRoot: string }, credentials: { userLogin: string, appPassword: string } }} connection */
async function discardWordPressPassword(connection) {
  try {
    await deleteWordPressAppPassword(
      customerSiteRequest,
      connection,
      await wordpressPasswordInUse(customerSiteRequest, connection)
    );
    return true;
  } catch {
    return false;
  }
}

export async function startShopifyConnection(request, env) {
  const context = await startContext(request, env, "shopify");
  if (context.response) return context.response;
  const shop = normalizeShopDomain(context.body.shop || "");
  if (!shop) return jsonNoStore({ error: "Enter your store's .myshopify.com address." }, 400);
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "shopify", r: context.reportId, h: context.siteHost, shop },
    (state) => {
      const authorize = new URL(`https://${shop}/admin/oauth/authorize`);
      authorize.searchParams.set("client_id", env.SHOPIFY_API_KEY);
      authorize.searchParams.set("scope", SHOPIFY_SCOPES.join(","));
      authorize.searchParams.set("redirect_uri", `${appOrigin(request)}/api/fix-connections/shopify/callback`);
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

export async function finishShopifyConnection(request, env) {
  const context = await callbackState(request, env, "shopify");
  if (context.response) return context.response;
  const { url, state } = context;
  const shop = normalizeShopDomain(url.searchParams.get("shop") || "");
  const expected = await hmacSha256Hex(env.SHOPIFY_API_SECRET, shopifyOAuthHmacMessage(url.search));
  if (!shop || shop !== state.shop || !timingSafeEqualText(expected, url.searchParams.get("hmac") || "")) {
    return json({ error: "Shopify's reply failed its signature check." }, 400);
  }
  let token;
  try {
    token = await exchangeShopifyCode(env, shop, url.searchParams.get("code") || "");
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "Shopify did not issue an access token." }));
  }
  const granted = String(token.scope || "").split(",");
  const missing = SHOPIFY_SCOPES.filter(
    (scope) => !granted.includes(scope) && !granted.includes(scope.replace("read_", "write_"))
  );
  const credentials = shopifyTokenCredentials(token);
  const connection = { meta: { shop }, credentials };
  let info;
  try {
    info = await shopifyShopInfo(vendorRequest, connection);
  } catch {
    return redirectTo(
      reportPath(state.r, { cms_error: "Shopify accepted the connection but the store could not be read." })
    );
  }
  if (comparableHost(info.primaryHost) !== state.h && comparableHost(shop) !== state.h) {
    return redirectTo(
      reportPath(state.r, {
        cms_error: `That store's domain is ${info.primaryHost}, but this report is for ${state.h}.`
      })
    );
  }
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "shopify",
    siteHost: state.h,
    accountLabel: info.name || shop,
    meta: { shop, missingScopes: missing },
    credentials
  });
  return redirectTo(reportPath(state.r, { cms: "shopify" }));
}

export async function startWebflowConnection(request, env) {
  const context = await startContext(request, env, "webflow");
  if (context.response) return context.response;
  const region = context.body.region === "eu" ? "eu" : "us";
  const client = webflowClient(env, region);
  if (!client) {
    const which = region === "eu" ? "Webflow EU hosting" : "Webflow";
    return jsonNoStore({ error: `${which} connections are not switched on yet.` }, 503);
  }
  return connectStart(
    env,
    { o: context.access.ownerEmail, p: "webflow", r: context.reportId, h: context.siteHost, w: region },
    (state) => {
      const authorize = new URL(`${WEBFLOW_HOSTS[region].app}/oauth/authorize`);
      authorize.searchParams.set("client_id", client.id);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("scope", WEBFLOW_SCOPES.join(" "));
      authorize.searchParams.set("redirect_uri", `${appOrigin(request)}/api/fix-connections/webflow/callback`);
      authorize.searchParams.set("state", state);
      return authorize.href;
    }
  );
}

export async function finishWebflowConnection(request, env) {
  const context = await callbackState(request, env, "webflow");
  if (context.response) return context.response;
  const { url, state } = context;
  if (url.searchParams.get("error")) {
    return redirectTo(reportPath(state.r, { cms_error: "Webflow access was not approved." }));
  }
  const region = state.w === "eu" ? "eu" : "us";
  const client = webflowClient(env, region);
  if (!client) return redirectTo(reportPath(state.r, { cms_error: "Webflow connections are not switched on yet." }));
  let token;
  try {
    const response = await vendorRequest(`${WEBFLOW_HOSTS[region].api}/oauth/access_token`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        client_id: client.id,
        client_secret: client.secret,
        code: url.searchParams.get("code") || "",
        grant_type: "authorization_code",
        redirect_uri: `${appOrigin(request)}/api/fix-connections/webflow/callback`
      })
    });
    token = await response.json();
    if (!response.ok || !token?.access_token) throw new Error("no token");
  } catch {
    return redirectTo(reportPath(state.r, { cms_error: "Webflow did not issue an access token." }));
  }
  const connection = { meta: { region }, credentials: { accessToken: token.access_token } };
  let sites;
  try {
    sites = (await webflowJson(vendorRequest, connection, "GET", "/sites"))?.sites || [];
  } catch {
    return redirectTo(
      reportPath(state.r, { cms_error: "Webflow accepted the connection but its sites could not be read." })
    );
  }
  const site = sites.find((candidate) => webflowSiteHosts(candidate).includes(state.h));
  if (!site) {
    return redirectTo(
      reportPath(state.r, { cms_error: `None of the Webflow sites you approved is published at ${state.h}.` })
    );
  }
  await saveConnection(env, {
    ownerEmail: state.o,
    provider: "webflow",
    siteHost: state.h,
    accountLabel: site.displayName || site.shortName || state.h,
    meta: { siteId: site.id, shortName: site.shortName || "", ...(region === "eu" ? { region } : {}) },
    credentials: { accessToken: token.access_token }
  });
  return redirectTo(reportPath(state.r, { cms: "webflow" }));
}

export async function shopifyWebhook(request, env) {
  if (!env.SHOPIFY_API_SECRET) return json({ error: "Not configured." }, 503);
  const raw = await request.text();
  const expected = await hmacSha256Base64(env.SHOPIFY_API_SECRET, raw);
  if (!timingSafeEqualText(expected, request.headers.get("x-shopify-hmac-sha256") || "")) {
    return json({ error: "Bad signature." }, 401);
  }
  const topic = request.headers.get("x-shopify-topic") || "";
  const shop = normalizeShopDomain(request.headers.get("x-shopify-shop-domain") || "");
  if (shop && topic === "app_subscriptions/update") {
    await shopifySubscriptionUpdated(env, shop, parseJson(raw, {}));
  }
  if (shop && topic === "app_purchases_one_time/update") {
    await shopifyOneTimePurchaseUpdated(env, shop, parseJson(raw, {}));
  }
  if (shop && (topic === "app/uninstalled" || topic === "shop/redact")) {
    await endShopifyPlansForShop(env, shop);
    await env.WAITLIST_DB.prepare(
      `DELETE FROM fix_connections WHERE provider = 'shopify' AND json_extract(meta_json, '$.shop') = ?`
    )
      .bind(shop)
      .run();
  }
  return json({ ok: true });
}

export async function wordPressPluginUpdateInfo() {
  return new Response(
    JSON.stringify({
      slug: WORDPRESS_PLUGIN_SLUG,
      version: WORDPRESS_PLUGIN_VERSION,
      package: `https://seofixkit.com/downloads/${WORDPRESS_PLUGIN_SLUG}.zip`,
      sha256: await wordpressPluginZipSha256(),
      tested: WORDPRESS_PLUGIN_README.match(/^Tested up to: (.+)$/m)?.[1] || "",
      requires_php: "7.4"
    }),
    {
      headers: secureHeaders({
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=3600"
      })
    }
  );
}

export function downloadWordPressPlugin() {
  const folder = WORDPRESS_PLUGIN_SLUG;
  const archive = wordpressPluginZip();
  return new Response(archive, {
    headers: secureHeaders({
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="${folder}.zip"`,
      "cache-control": "public, max-age=3600"
    })
  });
}

export async function getCmsFixes(request, env, params) {
  const context = await reportContext(request, env, params.id);
  if (context.response) return context.response;
  const unlocked = await reportFixesUnlocked(env, context.access, context.reportId);
  const connections = (await listConnections(env, context.access.ownerEmail)).filter(
    (connection) => connection.siteHost === context.siteHost
  );
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM fix_applications WHERE report_id = ? AND owner_email = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(context.reportId, context.access.ownerEmail)
    .all();
  const applications = [];
  for (const row of rows.results) applications.push(await withRerun(env, context, publicApplication(row)));
  const candidates = unlocked ? await candidateOps(env, context) : [];
  const origin = context.report.origin || context.report.url;
  const indexNow = unlocked && origin ? await indexNowStatus(env, origin, context.siteHost) : null;
  return jsonNoStore({
    ok: true,
    unlocked,
    siteHost: context.siteHost,
    platform: detectSitePlatform(context.report),
    providers: providerAvailability(env),
    connections,
    candidateCount: candidates.length,
    candidates,
    indexNow: indexNow ? { state: indexNow.state, live: indexNow.live } : null,
    applications
  });
}

async function withRerun(env, context, application) {
  if (!application.rerunJobId) return application;
  const job = await env.WAITLIST_DB.prepare(
    `SELECT status, report_id FROM audit_jobs WHERE id = ? AND owner_email = ? LIMIT 1`
  )
    .bind(application.rerunJobId, context.access.ownerEmail)
    .first();
  if (!job) return application;
  const rerun = { status: job.status, reportId: job.report_id || "", issues: [] };
  if (job.status === "completed" && job.report_id) {
    const row = await ownerReportRow(env, job.report_id, context.access);
    const rerunReport = row ? parseJson(row.report_json, null) : null;
    const served = reportServedError(rerunReport);
    if (served) rerun.servedError = { title: served.title, nextStep: served.nextStep };
    else if (rerunReport) {
      const issueIds = [...new Set(application.changes.flatMap((change) => change.issueIds))].filter(
        (issueId) =>
          !issueId.startsWith("ai-") &&
          !issueId.startsWith("suggest-") &&
          !issueId.startsWith("template-") &&
          issueId !== LINK_ISSUE_ID
      );
      rerun.issues = issueIds.map((issueId) => {
        const issue = repairProofIssueForAction(context.report, { issue_id: issueId });
        return { issueId, title: issue.title || issueId, fixed: rerunReportProvesIssue(rerunReport, issue, "fixed") };
      });
    }
  }
  return { ...application, rerun };
}

export async function previewCmsFixes(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, PreviewBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const resolved = await connectionForReport(env, context, parsed.data.connectionId);
  if (resolved.response) return resolved.response;
  const ops = parsed.data.ops || (await candidateOps(env, context));
  let preview;
  try {
    preview = await previewFixes(resolved.adapter, resolved.connection, ops);
  } catch (error) {
    return cmsError(error);
  }
  if (preview.rateLimited)
    return jsonNoStore({ error: preview.error, code: preview.code, rateLimited: true }, preview.status);
  await refreshWordPressMeta(env, resolved.connection, preview);
  return jsonNoStore({
    ok: true,
    provider: resolved.connection.provider,
    rows: preview.rows.map((row) => ({
      ...row,
      field: webflowFieldNote(row.target, row.key),
      target: { label: row.target.label, adminUrl: row.target.adminUrl }
    })),
    unsupported: preview.unsupported,
    embedActivationUrl:
      resolved.connection.provider === "shopify" && env.SHOPIFY_API_KEY
        ? shopifyEmbedActivationUrl(resolved.connection.meta.shop, env.SHOPIFY_API_KEY)
        : ""
  });
}

async function refreshWordPressMeta(env, connection, preview) {
  if (connection.provider !== "wordpress") return;
  const target = preview.rows.find((row) => row.target?.seoPlugin !== undefined)?.target;
  const seoPlugin = target?.seoPlugin ?? "";
  const pluginVersion = target ? String(target.connectorVersion || "") : connection.meta.pluginVersion;
  const pluginInstalled =
    preview.rows.length > 0 || !preview.unsupported.some((item) => /Connector plugin/.test(item.reason));
  if (
    pluginInstalled !== connection.meta.pluginInstalled ||
    seoPlugin !== (connection.meta.seoPlugin ?? "") ||
    pluginVersion !== connection.meta.pluginVersion
  ) {
    await touchConnection(env, connection.id, { ...connection.meta, pluginInstalled, seoPlugin, pluginVersion });
  }
}

export async function applyCmsFixes(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const parsed = await parseJsonBody(request, ApplyBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const resolved = await connectionForReport(env, context, parsed.data.connectionId);
  if (resolved.response) return resolved.response;
  const { connection, adapter } = resolved;
  let applied;
  try {
    applied = await recordedApply(env, {
      ownerEmail: context.access.ownerEmail,
      reportId: context.reportId,
      connection,
      adapter,
      ops: parsed.data.ops,
      expectedBefore: parsed.data.expectedBefore,
      publish: Boolean(parsed.data.publish),
      publishAll: Boolean(parsed.data.publishAll)
    });
  } catch (error) {
    return cmsError(error);
  }
  const { result, applicationId } = applied;
  if (!result.ok) {
    return jsonNoStore(
      {
        error: result.error,
        code: result.code,
        ...(result.publishHeld && { publishHeld: true }),
        ...(result.heldKinds && { heldKinds: result.heldKinds }),
        conflicts: result.conflicts,
        unsupported: result.unsupported,
        ...(result.unknownKeys ? { unknownKeys: result.unknownKeys } : {}),
        rolledBack: result.rolledBack,
        ...(result.rateLimited && { rateLimited: true }),
        ...(result.restoreErrors?.length && { restoreErrors: result.restoreErrors }),
        ...(result.changes && !result.rolledBack && applicationId && { applicationId })
      },
      result.status || 400
    );
  }
  if (result.noop) return jsonNoStore({ ok: true, noop: true, message: "Every field already has that value." });
  const row = await loadApplication(env, context, applicationId);
  return jsonNoStore({ ok: true, application: publicApplication(row) }, 201);
}

export async function recordedApply(
  env,
  { ownerEmail, reportId, connection, adapter, ops, expectedBefore, publish = false, publishAll = false }
) {
  const hold = fixApplyHold((await loadFixApplyControls(env)).controls, {
    provider: connection.provider,
    label: adapter.label,
    siteHost: connection.siteHost,
    keys: ops.map((/** @type {{ key: string }} */ op) => op.key)
  });
  if (hold) {
    /** @type {import("../../shared/fix-apply/types").ApplyResult} */
    const held = { ok: false, ...hold };
    return { result: held, applicationId: null };
  }
  const applicationId = crypto.randomUUID();
  const now = new Date().toISOString();
  let snapshotSaved = false;
  let result;
  try {
    result = await applyFixes(adapter, connection, ops, {
      expectedBefore,
      publish,
      publishAll,
      saveSnapshot: async (changes) => {
        await env.WAITLIST_DB.prepare(
          `INSERT INTO fix_applications (id, owner_email, report_id, connection_id, provider, site_host, status,
            changes_json, published, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'applying', ?, ?, ?, ?)`
        )
          .bind(
            applicationId,
            ownerEmail,
            reportId,
            connection.id,
            connection.provider,
            connection.siteHost,
            JSON.stringify(changes),
            publish ? 1 : 0,
            now,
            now
          )
          .run();
        snapshotSaved = true;
      }
    });
  } catch (error) {
    if (snapshotSaved)
      await finishApplication(env, applicationId, "partially_applied", { error: String(error?.message || error) });
    if (signInRefused(error)) await cmsSignInBroken(env, ownerEmail, connection, adapter);
    throw error;
  }
  await touchConnection(env, connection.id);
  if (result.signInRefused) await cmsSignInBroken(env, ownerEmail, connection, adapter);
  else if (result.ok) await clearConnectionBroken(env, ownerEmail, "cms", connection.id);
  if (!result.ok) {
    if (snapshotSaved) {
      await finishApplication(env, applicationId, result.rolledBack ? "rolled_back" : "partially_applied", {
        error: result.error,
        result: { restoreErrors: result.restoreErrors || [] },
        changes: result.changes || null
      });
    }
    return { result, applicationId };
  }
  if (result.noop) return { result, applicationId };
  const applied =
    /** @type {NonNullable<typeof result.changes>} @description an applied batch that changed something always lists its changes */ (
      result.changes
    );
  const pageUrls = applied.map((change) => change.pageUrl);
  const indexNow = pageUrls.length
    ? await pingIndexNow(env, { origin: new URL(pageUrls[0]).origin, siteHost: connection.siteHost, urls: pageUrls })
    : null;
  await finishApplication(env, applicationId, "applied", {
    result: { afterApply: result.afterApply, indexNow },
    appliedAt: now,
    changes: result.changes
  });
  await setQueueStatus(
    env,
    { access: { ownerEmail }, reportId },
    applied.flatMap((change) => change.issueIds),
    "applied"
  );
  return { result, applicationId };
}

function cmsSignInBroken(env, ownerEmail, connection, adapter) {
  const name = adapter?.label || connection.provider;
  return markConnectionBroken(env, ownerEmail, "cms", connection.id, {
    label: `${name} · ${connection.siteHost}`,
    site: connection.siteHost,
    reason: `${name} refused our saved sign-in. Reconnect it to keep applying fixes.`
  });
}

/** @param {Env} env
 * @param {string} id
 * @param {string} status
 * @param {{ error?: string, result?: object | null, appliedAt?: string | null, rolledBackAt?: string | null, changes?: object[] | null }} [options] */
export async function finishApplication(
  env,
  id,
  status,
  { error = "", result = null, appliedAt = null, rolledBackAt = null, changes = null } = {}
) {
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET status = ?, error = ?, result_json = COALESCE(?, result_json), applied_at =
      COALESCE(?, applied_at), rolled_back_at = COALESCE(?, rolled_back_at), changes_json = COALESCE(?, changes_json),
      updated_at = ? WHERE id = ?`
  )
    .bind(
      status,
      error || null,
      result ? JSON.stringify(result) : null,
      appliedAt,
      rolledBackAt,
      changes ? JSON.stringify(changes) : null,
      new Date().toISOString(),
      id
    )
    .run();
}

export async function rollbackCmsFix(request, env, params) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const row = await loadApplication(env, context, params.applicationId);
  if (!row) return jsonNoStore({ error: "Change not found." }, 404);
  if (row.status === "rolled_back") return jsonNoStore({ ok: true, application: publicApplication(row) });
  const resolved = await connectionForReport(env, context, row.connection_id);
  if (resolved.response) return resolved.response;
  let result;
  try {
    result = await rollbackFixes(resolved.adapter, resolved.connection, parseJson(row.changes_json, []), {
      publish: Boolean(row.published)
    });
  } catch (error) {
    return cmsError(error);
  }
  const status = result.ok ? "rolled_back" : "partially_rolled_back";
  await finishApplication(env, row.id, status, {
    error: result.rateLimited
      ? result.error
      : result.changedSince.length
        ? `${result.changedSince.length} field(s) were edited in your CMS after we applied them, so we left those as they are.`
        : result.failed[0]?.error || "",
    result: {
      restored: result.restored.length,
      alreadyRestored: result.alreadyRestored.length,
      changedSince: result.changedSince.map(({ pageUrl, key, current }) => ({ pageUrl, key, current })),
      failed: result.failed.map(({ pageUrl, key, error }) => ({ pageUrl, key, error })),
      ...(result.publishHeld && { publishHeld: result.publishHeld })
    },
    rolledBackAt: new Date().toISOString()
  });
  const restoredIssues = [...result.restored, ...result.alreadyRestored].flatMap((change) => change.issueIds || []);
  await setQueueStatus(env, context, restoredIssues, "open");
  return jsonNoStore({
    ok: result.ok,
    ...(result.rateLimited && { rateLimited: true, error: result.error }),
    ...(result.publishHeld && { publishHeld: result.publishHeld }),
    application: publicApplication(await loadApplication(env, context, row.id))
  });
}

export async function fetchLiveHtml(pageUrl) {
  const url = new URL(pageUrl);
  url.searchParams.set("sfk_verify", String(Date.now()));
  const response = await customerSiteRequest(
    url.href,
    {
      headers: {
        accept: "text/html",
        "cache-control": "no-cache",
        "user-agent": "SEOFixKitVerifier/1.0 (+https://seofixkit.com/bot)"
      }
    },
    { followRedirects: true }
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.text()).slice(0, 2_000_000);
}

export async function verifyCmsFix(request, env, params, ctx) {
  const context = await unlockedReportContext(request, env, params.id);
  if (context.response) return context.response;
  const row = await loadApplication(env, context, params.applicationId);
  if (!row) return jsonNoStore({ error: "Change not found." }, 404);
  if (row.status !== "applied") return jsonNoStore({ error: "Only applied changes can be verified." }, 409);
  const changes = parseJson(row.changes_json, []);
  const verify = await verifyLive(fetchLiveHtml, changes, { redirectTarget: siteRedirectTarget });
  let rerunJobId = row.rerun_job_id || "";
  if (!rerunJobId) {
    const targetUrl = context.report.url || context.row.url;
    const maxPages = clampPageLimit((context.report.pageSummaries || []).length || 10);
    const job =
      (await activeAuditJobForTarget(env, context.access, targetUrl, [], [], {}, [], 0, maxPages)) ||
      (await createAuditJob(env, context.access, targetUrl, maxPages));
    if (job.status === "queued" && !job.started_at) await enqueueAuditJob(env, ctx, job.id, appOrigin(request));
    rerunJobId = job.id;
  }
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET verify_json = ?, verified_at = ?, rerun_job_id = ?, updated_at = ? WHERE id = ?`
  )
    .bind(JSON.stringify({ ...verify, checkedAt: now }), now, rerunJobId, now, row.id)
    .run();
  const application = await withRerun(env, context, publicApplication(await loadApplication(env, context, row.id)));
  return jsonNoStore({ ok: true, application });
}

const APPLYING_STALE_MINUTES = 15;
const INTERRUPTED_APPLY_MESSAGE =
  "This change was interrupted before it finished, so some edits may already be live in your CMS. Roll it back to restore the previous values, then apply it again.";

export async function sweepInterruptedFixApplications(env, { now = Date.now() } = {}) {
  const at = new Date(now).toISOString();
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE fix_applications SET status = 'partially_applied', error = ?, updated_at = ?
      WHERE rowid IN (SELECT rowid FROM fix_applications WHERE status = 'applying' AND updated_at < ? LIMIT 200)`
  )
    .bind(INTERRUPTED_APPLY_MESSAGE, at, new Date(now - APPLYING_STALE_MINUTES * 60_000).toISOString())
    .run();
  return Number(result?.meta?.changes || 0);
}
