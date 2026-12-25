import { csvCell, requestIpHash, sha256Hex } from "./security.js";
import { cleanText } from "./text.js";

/** @typedef {{ member?: { email?: string }, action?: string, changed?: number, mentioned?: string[], token?: { label?: string }, webhook?: { url?: string }, domain?: { domain?: string }, brief?: { keyword?: string, share?: { mode?: string } }, site?: { host?: string }, schedule?: { targetHost?: string }, host?: string, pullRequest?: { url?: string }, approved?: { count?: number }, dismissed?: number, tracker?: { provider?: string }, passkey?: { name?: string }, signedOut?: boolean, revoked?: number, appsDisconnected?: number, apiKeysRevoked?: number, cidrs?: string[], requirePasskey?: boolean }} AuditedResponse The fields audited routes' JSON responses carry that name what changed */
/** @typedef {[string, ((json: AuditedResponse | null) => unknown)?]} AuditedRoute The action a route records, and how to read its target from the response */
/** @typedef {{ id: unknown, at: unknown, actor: unknown, action: unknown, label: unknown, target: unknown, country: unknown }} WorkspaceEvent */

const AUDIT_KEEP_DAYS = 400;

const SUPPORT_ACTOR = "SEO Fix Kit support";

/** @type {Readonly<Record<string, string>>} */
const AUDIT_ACTIONS = Object.freeze({
  "team.member_added": "Teammate added",
  "team.member_removed": "Teammate removed",
  "team.invite_accepted": "Teammate joined",
  "team.invite_declined": "Teammate declined the invite",
  "api_key.created": "API key created",
  "api_key.revoked": "API key revoked",
  "webhook.added": "Webhook added",
  "webhook.removed": "Webhook removed",
  "branding.changed": "Report branding changed",
  "report_domain.added": "Report domain added",
  "report_domain.verified": "Report domain verified",
  "report_domain.removed": "Report domain removed",
  "report.shared": "Report shared",
  "report.share_revoked": "Report share link revoked",
  "site.added": "Site added",
  "site.verified": "Site verified",
  "monitoring.started": "Weekly check turned on",
  "monitoring.stopped": "Weekly check turned off",
  "google.connected": "Google connected",
  "google.disconnected": "Google disconnected",
  "google.property_linked": "Google property chosen for a site",
  "bing.connected": "Bing Webmaster Tools connected",
  "bing.disconnected": "Bing Webmaster Tools disconnected",
  "microsoft_ads.connected": "Microsoft Ads connected",
  "microsoft_ads.disconnected": "Microsoft Ads disconnected",
  "openai_ads.connected": "OpenAI Ads connected",
  "openai_ads.disconnected": "OpenAI Ads disconnected",
  "github.connected": "GitHub connected",
  "github.disconnected": "GitHub disconnected",
  "github.pr_opened": "GitHub fix pull request opened",
  "cms.connected": "Site CMS connected",
  "cms.disconnected": "Site CMS disconnected",
  "cms.fixes_applied": "Fixes applied to the site",
  "cms.fix_undone": "Fix undone",
  "cms.all_fixes_undone": "All fixes undone",
  "autopilot.fixes_approved": "Autopilot fixes approved",
  "autopilot.fixes_dismissed": "Autopilot fixes dismissed",
  "ai_fixes.reviewed": "AI-written fixes reviewed",
  "google_ads.changes_applied": "Google Ads changes applied",
  "google_ads.ad_published": "Google Ads draft published",
  "tracker.connected": "Issue tracker connected",
  "tracker.disconnected": "Issue tracker disconnected",
  "widget.created": "Audit widget turned on",
  "widget.removed": "Audit widget turned off",
  "billing.checkout_started": "Plan checkout started",
  "billing.portal_opened": "Billing portal opened",
  "email_preferences.changed": "Email settings changed",
  "account.data_exported": "Account data downloaded",
  "passkey.added": "Passkey added",
  "passkey.removed": "Passkey removed",
  "passkey.approved": "Teammate passkey approved",
  "passkey.blocked": "Teammate passkey blocked",
  "session.revoked": "Device signed out",
  "session.revoked_all": "Signed out everywhere",
  "session.access_password": "Signed in with the access password",
  "support.signed_in": "SEO Fix Kit support signed in",
  "email_change.requested": "Sign-in email change asked for",
  "email_change.cancelled": "Sign-in email change cancelled",
  "email_change.completed": "Sign-in email changed",
  "recovery_contact.invited": "Recovery contact invited",
  "recovery_contact.accepted": "Recovery contact accepted",
  "recovery_contact.removed": "Recovery contact removed",
  "recovery.requested": "Account recovery started",
  "recovery.cancelled": "Account recovery cancelled",
  "recovery.completed": "Account recovered",
  "issues.bulk_updated": "Problems updated in bulk",
  "comment.added": "Comment added",
  "comment.deleted": "Comment deleted",
  "brief.shared": "Content brief shared",
  "brief.share_revoked": "Content brief link turned off",
  "ip_allowlist.changed": "Allowed networks changed",
  "team_sign_in.changed": "Teammate sign-in rule changed"
});

/** @type {Map<string, AuditedRoute>} */
const AUDITED_ROUTES = new Map(
  Object.entries({
    "POST /api/team/members": ["team.member_added", (json) => json?.member?.email],
    "POST /api/reports/:id/bulk": [
      "issues.bulk_updated",
      (json) => (json?.action ? `${json.action}: ${json.changed} problem${json.changed === 1 ? "" : "s"}` : "")
    ],
    "POST /api/reports/:id/comments": [
      "comment.added",
      (json) => (json?.mentioned?.length ? `mentioned ${json.mentioned.join(", ")}` : "")
    ],
    "DELETE /api/reports/:id/comments/:commentId": ["comment.deleted"],
    "DELETE /api/team/members/:id": ["team.member_removed"],
    "POST /api/developer/tokens": ["api_key.created", (json) => json?.token?.label],
    "DELETE /api/developer/tokens/:id": ["api_key.revoked"],
    "POST /api/developer/webhooks": ["webhook.added", (json) => json?.webhook?.url && safeHost(json.webhook.url)],
    "DELETE /api/developer/webhooks/:id": ["webhook.removed"],
    "POST /api/branding": ["branding.changed"],
    "POST /api/report-domains": ["report_domain.added", (json) => json?.domain?.domain],
    "POST /api/report-domains/:id/verify": ["report_domain.verified"],
    "DELETE /api/report-domains/:id": ["report_domain.removed"],
    "POST /api/reports/:id/share": ["report.shared"],
    "DELETE /api/report-shares/:id": ["report.share_revoked"],
    "POST /api/reports/:id/content-briefs/:briefId/share": [
      "brief.shared",
      (json) =>
        json?.brief ? `“${json.brief.keyword}”, ${json.brief.share?.mode === "view" ? "view only" : "can edit"}` : ""
    ],
    "DELETE /api/reports/:id/content-briefs/:briefId/share": ["brief.share_revoked"],
    "POST /api/sites/claim": ["site.added", (json) => json?.site?.host],
    "POST /api/sites/verify": ["site.verified", (json) => json?.site?.host],
    "POST /api/audit/schedules": ["monitoring.started", (json) => json?.schedule?.targetHost],
    "DELETE /api/audit/schedules/:id": ["monitoring.stopped"],
    "DELETE /api/google": ["google.disconnected"],
    "PUT /api/google/sites": ["google.property_linked", (json) => json?.host],
    "PUT /api/bing-webmaster": ["bing.connected"],
    "DELETE /api/bing-webmaster": ["bing.disconnected"],
    "DELETE /api/microsoft-ads": ["microsoft_ads.disconnected"],
    "PUT /api/openai-ads": ["openai_ads.connected"],
    "DELETE /api/openai-ads": ["openai_ads.disconnected"],
    "DELETE /api/github": ["github.disconnected"],
    "POST /api/reports/:id/github-pr": ["github.pr_opened", (json) => json?.pullRequest?.url],
    "DELETE /api/fix-connections/:id": ["cms.disconnected"],
    "POST /api/fix-connections/:id/revert-all": ["cms.all_fixes_undone"],
    "POST /api/reports/:id/cms-fixes/apply": ["cms.fixes_applied"],
    "POST /api/reports/:id/autopilot/runs/:runId/approve": [
      "autopilot.fixes_approved",
      (json) => (json?.approved?.count ? `${json.approved.count} fix${json.approved.count === 1 ? "" : "es"}` : "")
    ],
    "POST /api/reports/:id/autopilot/runs/:runId/dismiss": [
      "autopilot.fixes_dismissed",
      (json) => (json?.dismissed ? `${json.dismissed} fix${json.dismissed === 1 ? "" : "es"}` : "")
    ],
    "POST /api/reports/:id/cms-fixes/:applicationId/rollback": ["cms.fix_undone"],
    "POST /api/reports/:id/ai-fixes/review": ["ai_fixes.reviewed"],
    "POST /api/reports/:id/ads-changes": ["google_ads.changes_applied"],
    "POST /api/reports/:id/ad-drafts": ["google_ads.ad_published"],
    "POST /api/trackers": ["tracker.connected", (json) => json?.tracker?.provider],
    "DELETE /api/trackers/:provider": ["tracker.disconnected"],
    "POST /api/widget": ["widget.created"],
    "DELETE /api/widget": ["widget.removed"],
    "POST /api/beta/monitoring-checkout": ["billing.checkout_started", () => "Pro"],
    "POST /api/beta/agency-checkout": ["billing.checkout_started", () => "Agency Workspace"],
    "POST /api/billing/portal": ["billing.portal_opened"],
    "POST /api/account/email-preferences": ["email_preferences.changed"],
    "GET /api/account/export": ["account.data_exported"],
    "POST /api/passkeys/register": ["passkey.added", (json) => json?.passkey?.name],
    "DELETE /api/passkeys/:id": ["passkey.removed"],
    "POST /api/account/sessions/revoke": ["session.revoked"],
    "POST /api/account/sessions/revoke-all": [
      "session.revoked_all",
      (json) =>
        json?.signedOut
          ? `${json.revoked} sessions, ${json.appsDisconnected || 0} connected apps, ${json.apiKeysRevoked || 0} API keys`
          : `${json?.revoked || 0} other sessions`
    ],
    "PUT /api/account/ip-allowlist": [
      "ip_allowlist.changed",
      (json) =>
        json?.cidrs?.length
          ? `${json.cidrs.length} allowed ${json.cidrs.length === 1 ? "range" : "ranges"}`
          : "Any network"
    ],
    "PUT /api/account/team-sign-in": [
      "team_sign_in.changed",
      (json) => (json?.requirePasskey ? "Passkey or single sign-on required" : "Any sign-in method")
    ]
  })
);

/** @param {string} url */
function safeHost(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/** @param {Request} request */
function requestCountry(request) {
  const country = String(request?.cf?.country || request?.headers?.get("cf-ipcountry") || "").toUpperCase();
  return /^[A-Z]{2}$/.test(country) && !["XX", "T1"].includes(country) ? country : "";
}

/** @param {Env} env @param {Request | null | undefined} request @param {{ ownerEmail: string, action: string, target?: string, actor?: string }} event */
async function recordWorkspaceEvent(env, request, { ownerEmail, action, target = "", actor = "" }) {
  if (!env?.WAITLIST_DB || !ownerEmail || !AUDIT_ACTIONS[action]) return;
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO workspace_audit_log (id, owner_email, actor, action, target, country, ip_hash, created_at) VALUES
        (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        crypto.randomUUID(),
        ownerEmail,
        cleanText(actor || ownerEmail, 254),
        action,
        cleanText(target, 300),
        request ? requestCountry(request) : "",
        request ? await requestIpHash(request) : "",
        new Date().toISOString()
      )
      .run();
  } catch (error) {
    console.error("Workspace audit write failed", /** @type {Error | undefined} */ (error)?.message);
  }
}

/** @param {Request} request */
function sessionToken(request) {
  const cookies = request.headers.get("cookie") || "";
  const match = cookies.match(/(?:^|;\s*)(?:__Host-sfk_session|sfk_beta_session)=([^;]+)/);
  return request.headers.get("x-beta-session") || (match ? decodeURIComponent(match[1]) : "");
}

/** @param {Env} env @param {Request} request */
async function sessionOwner(env, request) {
  const token = sessionToken(request);
  if (!token) return { owner: "", actor: "" };
  const row = await env.WAITLIST_DB.prepare(
    `SELECT s.owner_email, s.access_mode, m.owner_email AS workspace FROM beta_sessions s LEFT JOIN team_members m ON m.owner_email =
      s.workspace_owner AND m.member_email = s.owner_email AND m.status = 'active' AND (m.revoked_at IS NULL OR
      m.revoked_at = '') WHERE s.token_hash = ? LIMIT 1`
  )
    .bind(await sha256Hex(token))
    .first();
  const actor = row?.access_mode === "support" ? SUPPORT_ACTOR : String(row?.owner_email || "");
  return { owner: String(row?.workspace || row?.owner_email || ""), actor };
}

/** @param {Env} env @param {Request} request @param {string} routeKey @param {Record<string, string | undefined>} params @param {Response | null | undefined} response */
async function auditRouteResponse(env, request, routeKey, params, response) {
  const entry = AUDITED_ROUTES.get(routeKey);
  if (!entry || !response || response.status >= 400) return;
  const { owner: ownerEmail, actor } = await sessionOwner(env, request);
  if (!ownerEmail) return;
  const [action, pick] = entry;
  let picked = "";
  if (pick && (response.headers.get("content-type") || "").includes("application/json")) {
    const body = await response
      .clone()
      .json()
      .catch(() => null);
    picked = String(pick(body) || "");
  } else if (pick) {
    picked = String(pick(null) || "");
  }
  const target = picked || params.id || params.provider || params.applicationId || "";
  await recordWorkspaceEvent(env, request, { ownerEmail, action, target, actor });
}

/** @param {Env} env @param {string} ownerEmail @param {{ limit?: number, before?: string }} [options] @returns {Promise<WorkspaceEvent[]>} */
async function listWorkspaceEvents(env, ownerEmail, { limit = 100, before = "" } = {}) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT id, actor, action, target, country, created_at FROM workspace_audit_log WHERE owner_email = ? AND
      created_at < ? ORDER BY created_at DESC LIMIT ?`
  )
    .bind(ownerEmail, before || "9999", Math.min(Math.max(Number(limit) || 100, 1), 5000))
    .all();
  return rows.results.map((row) => ({
    id: row.id,
    at: row.created_at,
    actor: row.actor,
    action: row.action,
    label: AUDIT_ACTIONS[String(row.action)] || row.action,
    target: row.target,
    country: row.country
  }));
}

/** @param {WorkspaceEvent[]} events */
function workspaceEventsCsv(events) {
  /** @type {unknown[][]} */
  const rows = [["Time (UTC)", "Who", "What", "Action code", "Item", "Country"]];
  for (const event of events)
    rows.push([event.at, event.actor, event.label, event.action, event.target, event.country]);
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

export {
  AUDIT_ACTIONS,
  AUDIT_KEEP_DAYS,
  AUDITED_ROUTES,
  auditRouteResponse,
  listWorkspaceEvents,
  recordWorkspaceEvent,
  workspaceEventsCsv
};
