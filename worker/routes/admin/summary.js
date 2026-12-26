import { agencyFunnel } from "../../lib/agency-funnel.js";
import { accountHealth, salesBySource } from "../../lib/attribution.js";
import { dodoCheckoutConfigStatus } from "../../../shared/dodo.js";
import { isEmailConfigured } from "../../../shared/fulfillment.js";
import { jsonNoStore } from "../../lib/http.js";
import { csvCell } from "../../lib/security.js";
import { isoDaysFromNow, parseJson } from "../../lib/text.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../../lib/auth.js";
import { countRows } from "../../lib/db.js";
import { summarizeAccessEvents } from "../../lib/access-events.js";
import { hydrateReportRow } from "../../lib/report-data.js";
import { repairProposalSummaryForFixRequest } from "../../lib/repair-proposal-summary.js";
import { scheduledJobsSummary } from "../../lib/reliability.js";
import { summarizeIssuePatterns } from "../reports.js";
import { FIX_PACK_OFFER } from "../billing/catalog.js";
import { dodoConfigMissing } from "../billing/dodo-client.js";
import { fixRequestAdminResponse, groupNotificationsByFixRequest, groupEventsByFixRequest } from "./fix-requests.js";
import { buildOpsSnapshot } from "./ops-digest.js";
import { alertDeliveryStatus } from "./ops-alerts.js";

/** @typedef {import("../billing/catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {{ fix_request_id?: string, event: string | null, recipient_type: string, recipient_email: string | null, status: string, provider: string | null, provider_message_id: string | null, error: string | null, created_at: string }} NotificationRow */
/** @typedef {{ fix_request_id?: string, event: string, actor_type: string | null, actor_email: string | null, from_status: string | null, to_status: string | null, reason: string | null, created_at: string }} FixEventRow */

const FUNNEL_MAX_DAYS = 90;

const FUNNEL_DEFAULT_DAYS = 7;

/** @param {string | null} raw
 * @returns {number | null}
 */
function funnelWindowDays(raw) {
  if (raw == null || raw.trim() === "") return FUNNEL_DEFAULT_DAYS;
  if (!/^\d+$/.test(raw.trim())) return null;
  const days = Number(raw.trim());
  return days >= 1 && days <= FUNNEL_MAX_DAYS ? days : null;
}

/** @param {Request} request @param {Env} env */
export async function exportLeadsCsv(request, env) {
  const admin = await adminAccessStatus(request, env, "export-leads");
  if (!admin.ok) {
    return new Response(admin.error || "Unauthorized", {
      status: admin.status || 401,
      headers: { "cache-control": "no-store", "www-authenticate": "Bearer" }
    });
  }
  await logAdminAction(request, env, "export-leads", true, admin.actorEmail);

  const { results } = await env.WAITLIST_DB.prepare(
    `SELECT email, source, utm_source, utm_medium, utm_campaign, utm_term, utm_content, landing_path, referrer,
      country, created_at, updated_at FROM waitlist_leads ORDER BY created_at DESC LIMIT 10000`
  ).all();

  const columns = [
    "email",
    "source",
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "landing_path",
    "referrer",
    "country",
    "created_at",
    "updated_at"
  ];
  const rows = [columns.join(",")];

  for (const lead of results) {
    rows.push(columns.map((column) => csvCell(lead[column])).join(","));
  }

  return new Response(`${rows.join("\n")}\n`, {
    headers: {
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="seofixkit-waitlist-${new Date().toISOString().slice(0, 10)}.csv"`,
      "content-type": "text/csv; charset=utf-8"
    }
  });
}

/** @param {Request} request @param {Env} env */
export async function getAdminSummary(request, env) {
  const admin = await adminAccessStatus(request, env, "view-summary");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-summary", true, admin.actorEmail);

  const includeTest = new URL(request.url).searchParams.get("includeTest") === "1";
  const fixWhere = includeTest ? "" : "is_test = 0";
  const today = new Date().toISOString().slice(0, 10);
  const soon = isoDaysFromNow(7);
  const [
    waitlist,
    invites,
    sessions,
    audits,
    auditsToday,
    expiring,
    fixRequests,
    recentAudits,
    issuePatterns,
    recentInvites,
    fixStatusCounts,
    fixQueue,
    notificationRows,
    eventRows,
    opsHealth,
    alertDelivery,
    scheduledJobs
  ] = await Promise.all([
    countRows(env, "waitlist_leads"),
    countRows(env, "beta_invites"),
    countRows(env, "beta_sessions", "revoked_at IS NULL AND expires_at > ?", [new Date().toISOString()]),
    countRows(env, "audit_reports"),
    countRows(env, "audit_reports", "created_at >= ?", [`${today}T00:00:00.000Z`]),
    countRows(env, "audit_reports", "expires_at IS NOT NULL AND expires_at <= ?", [soon]),
    countRows(env, "fix_requests", fixWhere),
    env.WAITLIST_DB.prepare(
      `SELECT id, url, target_host, owner_email, score, summary_json, created_at, expires_at FROM audit_reports ORDER
        BY created_at DESC LIMIT 20`
    ).all(),
    env.WAITLIST_DB.prepare(`SELECT report_json FROM audit_reports ORDER BY created_at DESC LIMIT 25`).all(),
    env.WAITLIST_DB.prepare(
      `SELECT id, owner_email, label, status, max_uses, used_count, expires_at, created_at FROM beta_invites ORDER BY
        created_at DESC LIMIT 20`
    ).all(),
    env.WAITLIST_DB.prepare(
      `SELECT status, COUNT(*) AS count FROM fix_requests ${fixWhere ? `WHERE ${fixWhere}` : ""} GROUP BY status`
    ).all(),
    env.WAITLIST_DB.prepare(
      `SELECT * FROM fix_requests ${fixWhere ? `WHERE ${fixWhere}` : ""} ORDER BY CASE status WHEN 'paid' THEN 0 WHEN
        'in_progress' THEN 1 WHEN 'checkout_created' THEN 2 WHEN 'delivered' THEN 3 ELSE 4 END, updated_at DESC LIMIT
        50`
    ).all(),
    env.WAITLIST_DB.prepare(
      `SELECT fix_request_id, event, recipient_type, recipient_email, status, provider, provider_message_id, error,
        created_at FROM fix_request_notifications ORDER BY created_at DESC LIMIT 100`
    ).all(),
    env.WAITLIST_DB.prepare(
      `SELECT fix_request_id, event, actor_type, actor_email, from_status, to_status, reason, created_at FROM
        fix_request_events ORDER BY created_at DESC LIMIT 200`
    ).all(),
    buildOpsSnapshot(env, { includeTest }),
    alertDeliveryStatus(env),
    scheduledJobsSummary(env)
  ]);
  const notificationsByFixRequest = groupNotificationsByFixRequest(
    /** @type {NotificationRow[]} */ (notificationRows.results)
  );
  const eventsByFixRequest = groupEventsByFixRequest(/** @type {FixEventRow[]} */ (eventRows.results));
  const fixQueueRows = /** @type {FixRequestRecord[]} SELECT * FROM fix_requests */ (fixQueue.results);
  const proposalSummaries = new Map(
    await Promise.all(
      fixQueueRows.map(
        async (row) =>
          /** @type {const} */ ([row.id, await repairProposalSummaryForFixRequest(env, row.id, row.owner_email)])
      )
    )
  );
  const dodoConfig = dodoCheckoutConfigStatus(env);

  return jsonNoStore({
    ok: true,
    admin: { actorEmail: admin.actorEmail, verifiedBy: admin.verifiedBy || "" },
    metrics: {
      waitlist,
      invites,
      activeSessions: sessions,
      audits,
      auditsToday,
      reportsExpiringSoon: expiring,
      fixRequests,
      fixRequestStatuses: Object.fromEntries(
        fixStatusCounts.results.map((row) => [row.status || "unknown", row.count || 0])
      ),
      emailNotificationsConfigured: isEmailConfigured(env)
    },
    opsHealth,
    alertDelivery,
    scheduledJobs,
    paymentHealth: {
      dodo: {
        checkoutReady: dodoConfig.checkoutReady,
        environment: dodoConfig.environment || "",
        missing: dodoConfigMissing(dodoConfig)
      }
    },
    includeTest,
    offer: {
      ...FIX_PACK_OFFER,
      pricing: {
        source: "dodo",
        status: dodoConfig.checkoutReady ? "available_at_checkout" : "unavailable",
        environment: dodoConfig.environment || "",
        missing: dodoConfigMissing(dodoConfig)
      }
    },
    recentAudits: recentAudits.results.map((row) => {
      const summary = parseJson(row.summary_json, {});
      return {
        id: row.id,
        url: row.url,
        targetHost: row.target_host,
        ownerEmail: row.owner_email,
        score: row.score,
        pagesScanned: summary.pagesScanned || 0,
        totalFindings: summary.totalFindings || 0,
        guardedFalsePositives: summary.guardedFalsePositives || 0,
        reportPath: `/beta/reports/${row.id}`,
        createdAt: row.created_at,
        expiresAt: row.expires_at
      };
    }),
    issuePatterns: summarizeIssuePatterns(
      await Promise.all(issuePatterns.results.map((row) => hydrateReportRow(env, row)))
    ),
    invites: recentInvites.results.map((invite) => ({
      id: invite.id,
      ownerEmail: invite.owner_email,
      label: invite.label,
      status: invite.status,
      maxUses: invite.max_uses,
      usedCount: invite.used_count,
      expiresAt: invite.expires_at,
      createdAt: invite.created_at
    })),
    fixQueue: fixQueueRows.map((row) =>
      fixRequestAdminResponse(
        row,
        notificationsByFixRequest.get(row.id) || [],
        eventsByFixRequest.get(row.id) || [],
        proposalSummaries.get(row.id)
      )
    )
  });
}

/** @param {Request} request @param {Env} env */
export async function getFunnelSummary(request, env) {
  const admin = await adminAccessStatus(request, env, "view-summary");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-funnel", true, admin.actorEmail);

  const url = new URL(request.url);
  const windowDays = funnelWindowDays(url.searchParams.get("windowDays"));
  if (windowDays === null) {
    return jsonNoStore(
      { error: `windowDays must be a whole number from 1 to ${FUNNEL_MAX_DAYS}.`, field: "windowDays" },
      400
    );
  }
  const summary = await summarizeAccessEvents(env, { windowMs: windowDays * 24 * 60 * 60 * 1000 });
  const sinceIso = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000).toISOString();

  return jsonNoStore({
    ok: true,
    windowDays,
    steps: summary.steps || {},
    conversionPct: summary.conversionPct || {},
    totals: summary.totals || {},
    order: summary.order || [],
    sources: await salesBySource(env, sinceIso),
    agencies: await agencyFunnel(env, sinceIso),
    health: await accountHealth(env)
  });
}
