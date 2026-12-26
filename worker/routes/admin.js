import { agencyFunnel } from "../lib/agency-funnel.js";
import { clientEmailAlerts, clientEmailDigestLines, clientEmailHealth } from "../lib/client-email-health.js";
import { aiEngineErrorAlerts, aiEngineUnpaidAlerts } from "../lib/ai-answer-engines.js";
import { cancelReasonCounts } from "./feedback.js";
import { supportStats } from "./support.js";
import { revenueDigest } from "./admin-metrics.js";
import { accountHealth, aiEngineHealth, salesBySource, subscriptionSummary } from "../lib/attribution.js";
import { dodoCheckoutConfigStatus } from "../../shared/dodo.js";
import {
  ADMIN_EDITABLE_FIX_REQUEST_STATUSES,
  FIX_REQUEST_STATUSES,
  adminNotificationEmail,
  buildOpsAlertEmail,
  buildOpsDigestEmail,
  isEmailConfigured,
  repairDeliveryReadiness
} from "../../shared/fulfillment.js";
import { D1_MAX_CONCURRENCY, runBounded } from "../lib/bounded.js";
import { sendWorkerEmail } from "../lib/email.js";
import { json, jsonNoStore } from "../lib/http.js";
import { csvCell, sha256Hex } from "../lib/security.js";
import {
  cleanText,
  cleanInviteCode,
  cleanIsoDateText,
  cleanUrlText,
  isSafeUuid,
  isoDaysFromNow,
  isoSecondsFromNow,
  normalizeEmail,
  parseJson
} from "../lib/text.js";
import { body, email, isoDateSchema, optionalEmail, parseJsonBody, text, z } from "../lib/validation.js";
import { deleteAccount, deletionBlockedMessage } from "../lib/account-deletion.js";
import { eraseSubjectData, exportSubjectData } from "../lib/subject-data.js";
import { adminAccessStatus, adminDeniedJson, createBetaSession, isFounderEmail, logAdminAction } from "../lib/auth.js";
import { recordWorkspaceEvent } from "../lib/audit-log.js";
import { supportSignInMessage } from "../lib/account-emails.js";
import { fixPackPriceCheck } from "../lib/plan-pricing.js";
import { keptFixPackSql } from "../lib/paid-features.js";
import { searchSyncBehind } from "../lib/traffic-alerts.js";
import { googleTokenOutcomes, sealingKeyMatches } from "../lib/google.js";
import { googleConfigured } from "../lib/google-config.js";
import { dictionaryFor, localizeEmail, recipientLanguage } from "../lib/email-language.js";
import { countRows } from "../lib/db.js";
import { latencyOverBudget, speedDigestLines } from "../lib/performance.js";
import { toolOutcomeAlerts, toolOutcomeSummary } from "../lib/tool-outcomes.js";
import { summarizeAccessEvents } from "../lib/access-events.js";
import { PRESERVED_FIX_REQUEST_STATUSES, hydrateReportRow, preserveFixRequestReports } from "../lib/report-data.js";
import { repairProposalSummaryForFixRequest } from "../lib/repair-proposal-summary.js";
import { fixRequestResponse } from "../lib/serializers.js";
import { pushAlertTargets, sendPushAlert } from "../lib/push-alerts.js";
import { opsTokenValid, reliabilityAlerts, reliabilityDigest, scheduledJobsSummary } from "../lib/reliability.js";
import { paymentReconcileAlerts, paymentReconcileSnapshot } from "../lib/payment-reconcile.js";
import { DEFAULT_INVITE_TTL_DAYS, randomInviteCode } from "./access.js";
import { summarizeIssuePatterns } from "./reports.js";
import { syncAlertEpisodes } from "../lib/ops-alerts.js";
import { FIX_PACK_OFFER } from "./billing/catalog.js";
import { dodoConfigMissing } from "./billing/dodo-client.js";
import { logFixRequestEvent, notifyFixRequestStatus } from "./billing/fix-request-notifications.js";
import { isAllowedAdminStatusTransition, validateFinalReportForFixRequest } from "./billing/fix-requests.js";
import { CLIENT_ERROR_METHOD } from "./client-errors.js";
import { SUPPORT_REPLY_PROMISE } from "../../shared/support-promise.js";

/** @typedef {import("./billing/catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {Awaited<ReturnType<typeof repairProposalSummaryForFixRequest>>} RepairProposalSummary */
/** @typedef {{ fix_request_id?: string, event: string | null, recipient_type: string, recipient_email: string | null, status: string, provider: string | null, provider_message_id: string | null, error: string | null, created_at: string }} NotificationRow */
/** @typedef {{ fix_request_id?: string, event: string, actor_type: string | null, actor_email: string | null, from_status: string | null, to_status: string | null, reason: string | null, created_at: string }} FixEventRow */

/** @param {unknown} value */
const blankToUndefined = (value) => (value === "" || value === null ? undefined : value);

const AccountDeletionBody = body({ email: email(), confirmEmail: text(254) });

const AdminBetaSessionBody = body({ ownerEmail: optionalEmail() }, { email: "ownerEmail" });

const MAX_INVITE_USES = 10;
const MAX_INVITE_TTL_DAYS = 365;

/** @param {number} max @param {string} message */
const wholeNumberUpTo = (max, message) =>
  z.preprocess(
    blankToUndefined,
    z.coerce
      .number({ error: message })
      .int({ error: message })
      .min(1, { error: message })
      .max(max, { error: message })
      .optional()
  );

const InviteBody = body(
  {
    email: optionalEmail(),
    code: z.union([z.string(), z.number()]).nullish(),
    maxUses: wholeNumberUpTo(MAX_INVITE_USES, `Uses must be a whole number from 1 to ${MAX_INVITE_USES}.`),
    expiresAt: z.preprocess(blankToUndefined, isoDateSchema.optional()),
    ttlDays: wholeNumberUpTo(MAX_INVITE_TTL_DAYS, `Days must be a whole number from 1 to ${MAX_INVITE_TTL_DAYS}.`),
    label: text(120)
  },
  { ownerEmail: "email" }
);

/** @param {number} maxLength */
const kept = (maxLength) =>
  z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => (value === undefined ? undefined : cleanText(value ?? "", maxLength)));

const FixRequestAdminBody = body(
  {
    status: z.preprocess(
      (value) => blankToUndefined(typeof value === "string" ? value.trim().toLowerCase() : value),
      z.enum([...FIX_REQUEST_STATUSES], { error: "Choose a valid fulfillment status." }).optional()
    ),
    assignedTo: kept(160),
    adminNote: kept(2000),
    customerNote: kept(2000),
    deliveryUrl: kept(600),
    finalReportId: kept(180),
    dueAt: kept(80),
    nextUpdateAt: kept(80),
    statusReason: kept(500)
  },
  {
    assigned_to: "assignedTo",
    admin_note: "adminNote",
    customer_note: "customerNote",
    delivery_url: "deliveryUrl",
    final_report_id: "finalReportId",
    due_at: "dueAt",
    next_update_at: "nextUpdateAt",
    status_reason: "statusReason"
  }
);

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
async function exportLeadsCsv(request, env) {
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

/** @type {number} how long an admin-made support session lasts */
const SUPPORT_SESSION_SECONDS = 30 * 60;

/** @param {Request} request @param {Env} env */
async function createAdminBetaSession(request, env) {
  const admin = await adminAccessStatus(request, env, "create-beta-proof-session");
  if (!admin.ok) return adminDeniedJson(admin);

  const parsed = await parseJsonBody(request, AdminBetaSessionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { ownerEmail } = parsed.data;
  if (!ownerEmail) return jsonNoStore({ error: "Enter a valid owner email." }, 400);

  const founder = await isFounderEmail(env, ownerEmail);
  const accessMode = founder ? "founder-override" : "support";
  const session = await createBetaSession(request, env, {
    ownerEmail,
    inviteId: null,
    accessMode,
    signInMethod: founder ? "founder" : "support",
    ttlSeconds: SUPPORT_SESSION_SECONDS
  });
  await logAdminAction(request, env, "create-beta-proof-session", true, admin.actorEmail, ownerEmail);
  await recordWorkspaceEvent(env, request, {
    ownerEmail,
    action: "support.signed_in",
    target: `until ${session.expiresAt.slice(11, 16)} UTC`,
    actor: admin.actorEmail
  });
  if (!founder && isEmailConfigured(env)) {
    try {
      const language = await recipientLanguage(env, ownerEmail).catch(() => "en");
      const message = await localizeEmail(
        (t) => supportSignInMessage({ minutes: SUPPORT_SESSION_SECONDS / 60, t }),
        await dictionaryFor(env, language),
        language
      );
      await sendWorkerEmail(env, { to: ownerEmail, ...message, tag: "support-sign-in" });
    } catch (error) {
      console.error("Support sign-in notice failed", /** @type {Error | undefined} */ (error)?.message || "");
    }
  }

  const response = jsonNoStore({ ok: true, ownerEmail, accessMode, expiresAt: session.expiresAt });
  response.headers.append("set-cookie", session.cookie);
  return response;
}

/** @param {Request} request @param {Env} env */
async function getAdminSummary(request, env) {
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
async function getFunnelSummary(request, env) {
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

/** @param {Request} request @param {Env} env */
async function createInvite(request, env) {
  const admin = await adminAccessStatus(request, env, "create-invite");
  if (!admin.ok) return adminDeniedJson(admin);

  const parsed = await parseJsonBody(request, InviteBody);
  if (parsed.error) return json(parsed.error, 400);
  const body = parsed.data;
  const ownerEmail = body.email;
  if (!ownerEmail) return json({ error: "Enter a valid invite email." }, 400);

  const code = cleanInviteCode(body.code || randomInviteCode());
  if (!code) return json({ error: "Invite code must be at least 8 letters or numbers." }, 400);

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const codeHash = await sha256Hex(code);
  const maxUses = body.maxUses ?? 1;
  if (body.expiresAt && body.expiresAt <= now) return json({ error: "Pick an expiry date in the future." }, 400);
  const ttlDays = body.ttlDays ?? DEFAULT_INVITE_TTL_DAYS;
  const expiresAt = body.expiresAt || isoDaysFromNow(ttlDays);
  const label = body.label || "Private beta invite";

  await env.WAITLIST_DB.prepare(
    `INSERT INTO beta_invites (id, code_hash, owner_email, label, status, max_uses, used_count, created_at, expires_at,
      created_by) VALUES (?, ?, ?, ?, 'active', ?, 0, ?, ?, ?)`
  )
    .bind(id, codeHash, ownerEmail, label, maxUses, now, expiresAt, admin.actorEmail)
    .run();
  await logAdminAction(request, env, "create-invite", true, admin.actorEmail, ownerEmail);

  return jsonNoStore({
    ok: true,
    invite: {
      id,
      ownerEmail,
      code,
      label,
      maxUses,
      usedCount: 0,
      expiresAt,
      url: `${new URL(request.url).origin}/beta?email=${encodeURIComponent(ownerEmail)}&invite=${encodeURIComponent(code)}`
    }
  });
}

/** @param {Request} request @param {Env} env */
async function updateFixRequestAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "update-fix-request");
  if (!admin.ok) return adminDeniedJson(admin);

  const id = decodeURIComponent(new URL(request.url).pathname.slice("/admin/fix-requests/".length));
  if (!isSafeUuid(id)) return jsonNoStore({ error: "Fix request not found." }, 404);

  /** @type {FixRequestRecord | null} */
  const existing = await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1").bind(id).first();
  if (!existing?.id) return jsonNoStore({ error: "Fix request not found." }, 404);

  const parsed = await parseJsonBody(request, FixRequestAdminBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const body = parsed.data;
  const requestedStatus = body.status || existing.status || "new";
  const unchangedWebhookStatus = requestedStatus === existing.status && requestedStatus === "paid";
  if (!ADMIN_EDITABLE_FIX_REQUEST_STATUSES.has(requestedStatus) && !unchangedWebhookStatus) {
    return jsonNoStore({ error: "Choose a valid fulfillment status." }, 400);
  }
  if (!isAllowedAdminStatusTransition(existing.status || "new", requestedStatus)) {
    return jsonNoStore(
      { error: "This status change is blocked. Payment and refund states are controlled by Dodo." },
      409
    );
  }
  if (
    ["in_progress", "delivered"].includes(requestedStatus) &&
    (!existing.paid_at || !existing.payment_id) &&
    existing.status !== "paid" &&
    existing.status !== "in_progress" &&
    existing.status !== "delivered"
  ) {
    return jsonNoStore({ error: "Payment must be confirmed before fulfillment starts." }, 409);
  }

  const now = new Date().toISOString();
  /** @param {string | undefined} value @param {unknown} saved */
  const keep = (value, saved) => (value === undefined ? String(saved || "") : value);
  const assignedTo = keep(body.assignedTo, existing.assigned_to);
  const adminNote = keep(body.adminNote, existing.admin_note);
  const customerNote = keep(body.customerNote, existing.customer_note);
  const finalReportId = keep(body.finalReportId, existing.final_report_id);
  const statusReason = keep(body.statusReason, existing.status_reason);
  const sentDeliveryUrl = typeof body.deliveryUrl === "string" ? body.deliveryUrl.trim() : "";
  if (sentDeliveryUrl && !/^https:\/\//i.test(cleanUrlText(sentDeliveryUrl, 600))) {
    return jsonNoStore({ error: "Use a full https:// link for the delivery link.", field: "deliveryUrl" }, 400);
  }
  let deliveryUrl = cleanUrlText(keep(body.deliveryUrl, existing.delivery_url), 600);
  const dueAt = cleanIsoDateText(keep(body.dueAt, existing.due_at)) || null;
  const nextUpdateAt = cleanIsoDateText(keep(body.nextUpdateAt, existing.next_update_at)) || null;
  for (const [field, value, cleaned] of [
    ["dueAt", body.dueAt, dueAt],
    ["nextUpdateAt", body.nextUpdateAt, nextUpdateAt]
  ]) {
    if (value && !cleaned) return jsonNoStore({ error: "Use a date like 2026-12-31T17:00.", field }, 400);
  }
  const finalReportStatus = finalReportId
    ? await validateFinalReportForFixRequest(env, existing, finalReportId)
    : { ok: true, beforeAfterSummary: null };
  if (!finalReportStatus.ok) return jsonNoStore({ error: finalReportStatus.error }, 400);
  const proposalSummary =
    requestedStatus === "delivered"
      ? await repairProposalSummaryForFixRequest(env, existing.id, existing.owner_email)
      : { status: "skipped", total: 0, approved: 0, approvedExecutable: 0, executable: 0 };
  if (requestedStatus === "delivered" && !deliveryUrl && finalReportId) {
    deliveryUrl = `${new URL(request.url).origin}/beta/reports/${encodeURIComponent(finalReportId)}`;
  }
  if (requestedStatus === "delivered" && proposalSummary.status === "unavailable") {
    return jsonNoStore(
      { error: "Delivery cannot be marked complete until repair proposal state can be verified." },
      503
    );
  }
  if (
    requestedStatus === "delivered" &&
    proposalSummary.status === "ready" &&
    proposalSummary.executable > 0 &&
    proposalSummary.approvedExecutable < 1
  ) {
    return jsonNoStore(
      { error: "Delivery needs at least one owner-approved repair proposal before it can be marked delivered." },
      400
    );
  }
  if (requestedStatus === "delivered" && (!deliveryUrl || !finalReportId || !customerNote)) {
    return jsonNoStore(
      { error: "Delivery needs a delivery link, validated final rerun report, and customer-facing note." },
      400
    );
  }
  const inProgressAt =
    requestedStatus === "in_progress" && !existing.in_progress_at ? now : existing.in_progress_at || null;
  const deliveredAt = requestedStatus === "delivered" && !existing.delivered_at ? now : existing.delivered_at || null;
  const beforeAfterSummaryJson = finalReportStatus.beforeAfterSummary
    ? JSON.stringify(finalReportStatus.beforeAfterSummary)
    : existing.before_after_summary_json || "";

  const saved = await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests SET status = ?, assigned_to = ?, admin_note = ?, customer_note = ?, delivery_url = ?,
      final_report_id = ?, due_at = ?, next_update_at = ?, status_reason = ?, in_progress_at = ?, delivered_at = ?,
      before_after_summary_json = ?, updated_at = ? WHERE id = ? AND status IS ? AND updated_at IS ?`
  )
    .bind(
      requestedStatus,
      assignedTo,
      adminNote,
      customerNote,
      deliveryUrl,
      finalReportId,
      dueAt,
      nextUpdateAt,
      statusReason,
      inProgressAt,
      deliveredAt,
      beforeAfterSummaryJson,
      now,
      id,
      existing.status,
      existing.updated_at
    )
    .run();
  if (!saved?.meta?.changes) {
    return jsonNoStore(
      { error: "This order changed while you were editing it. Reload it and try again.", code: "FIX_REQUEST_CHANGED" },
      409
    );
  }
  await syncRepairProposalDeliveryState(env, {
    fixRequestId: id,
    status: requestedStatus,
    deliveryUrl,
    finalReportId,
    now
  });
  await logFixRequestEvent(env, {
    fixRequestId: id,
    event: "admin_status_update",
    actorType: "admin",
    actorEmail: admin.actorEmail,
    fromStatus: existing.status || "new",
    toStatus: requestedStatus,
    reason: statusReason || adminNote,
    detail: { assignedTo, deliveryUrl, finalReportId, dueAt, nextUpdateAt, hadCustomerNote: Boolean(customerNote) }
  });
  await logAdminAction(request, env, "update-fix-request", true, admin.actorEmail, `${id}:${requestedStatus}`);

  const updated = /** @type {FixRequestRecord | null} */ (
    await env.WAITLIST_DB.prepare("SELECT * FROM fix_requests WHERE id = ? LIMIT 1").bind(id).first()
  );
  if (!updated) return jsonNoStore({ error: "Fix request not found." }, 404);
  if (PRESERVED_FIX_REQUEST_STATUSES.includes(updated.status)) await preserveFixRequestReports(env, updated);
  if (requestedStatus === "in_progress" && existing.status !== "in_progress") {
    await notifyFixRequestStatus(env, updated, "in_progress");
  }
  if (
    requestedStatus === "delivered" &&
    (!updated.delivery_notified_at ||
      existing.status !== "delivered" ||
      existing.delivery_url !== updated.delivery_url ||
      existing.final_report_id !== updated.final_report_id)
  ) {
    await notifyFixRequestStatus(env, updated, "delivered");
  }
  /** @type {D1Result<NotificationRow>} */
  const notifications = await env.WAITLIST_DB.prepare(
    `SELECT event, recipient_type, recipient_email, status, provider, provider_message_id, error, created_at FROM
      fix_request_notifications WHERE fix_request_id = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(id)
    .all();
  /** @type {D1Result<FixEventRow>} */
  const events = await env.WAITLIST_DB.prepare(
    `SELECT event, actor_type, actor_email, from_status, to_status, reason, created_at FROM fix_request_events WHERE
      fix_request_id = ? ORDER BY created_at DESC LIMIT 20`
  )
    .bind(id)
    .all();

  return jsonNoStore({
    ok: true,
    request: fixRequestAdminResponse(
      updated,
      notifications.results,
      events.results,
      await repairProposalSummaryForFixRequest(env, id, updated.owner_email)
    )
  });
}

/** @param {Env} env @param {{ fixRequestId: string, status: string, deliveryUrl: string, finalReportId: string, now: string }} change */
async function syncRepairProposalDeliveryState(env, { fixRequestId, status, deliveryUrl, finalReportId, now }) {
  if (!fixRequestId || !["in_progress", "delivered"].includes(status)) return;
  if (status === "in_progress") {
    await env.WAITLIST_DB.prepare(
      `UPDATE repair_proposals SET delivery_status = 'in_progress', updated_at = ? WHERE fix_request_id = ? AND
        approval_status = 'approved' AND execution_mode != 'unsupported' AND delivery_status = 'draft'`
    )
      .bind(now, fixRequestId)
      .run();
    return;
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE repair_proposals SET delivery_status = 'delivered', delivery_url = ?, final_report_id = ?, delivered_at =
      ?, updated_at = ? WHERE fix_request_id = ? AND approval_status = 'approved' AND execution_mode != 'unsupported'`
  )
    .bind(deliveryUrl || null, finalReportId || null, now, now, fixRequestId)
    .run();
}

/** @param {FixRequestRecord} row @param {NotificationRow[]} [notifications] @param {FixEventRow[]} [events]
 * @param {RepairProposalSummary | null} [proposalSummary] @param {string} [now] */
function fixRequestAdminResponse(
  row,
  notifications = [],
  events = [],
  proposalSummary = null,
  now = new Date().toISOString()
) {
  const repairProposalSummary = proposalSummary || {
    status: "unavailable",
    total: 0,
    approved: 0,
    approvedExecutable: 0,
    dismissed: 0,
    executable: 0,
    delivered: 0
  };
  return {
    ...fixRequestResponse(row, now),
    reportId: row.report_id,
    ownerEmail: row.owner_email,
    note: row.note || "",
    adminNote: row.admin_note || "",
    assignedTo: row.assigned_to || "",
    checkoutUrl: row.checkout_url || "",
    checkoutCreatedAt: row.checkout_created_at || "",
    productId: row.product_id || "",
    paymentId: row.payment_id || "",
    lastNotificationAt: row.last_notification_at || "",
    notificationError: row.notification_error || "",
    deliveryNotifiedAt: row.delivery_notified_at || "",
    deliveryNotificationError: row.delivery_notification_error || "",
    reportPath: `/beta/reports/${row.report_id}`,
    briefPath: `/api/reports/${row.report_id}/brief.md`,
    repairProposalSummary,
    deliveryReadiness: repairDeliveryReadiness(row, repairProposalSummary),
    notifications: notifications.map((notification) => ({
      event: notification.event || "",
      recipientType: notification.recipient_type,
      recipientEmail: notification.recipient_email || "",
      status: notification.status,
      provider: notification.provider || "",
      providerMessageId: notification.provider_message_id || "",
      error: notification.error || "",
      createdAt: notification.created_at
    })),
    events: events.map((event) => ({
      event: event.event,
      actorType: event.actor_type || "",
      actorEmail: event.actor_email || "",
      fromStatus: event.from_status || "",
      toStatus: event.to_status || "",
      reason: event.reason || "",
      createdAt: event.created_at
    }))
  };
}

/** @param {NotificationRow[]} rows @returns {Map<string | undefined, NotificationRow[]>} */
function groupNotificationsByFixRequest(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.fix_request_id)) groups.set(row.fix_request_id, []);
    groups.get(row.fix_request_id).push(row);
  }
  return groups;
}

/** @param {FixEventRow[]} rows @returns {Map<string | undefined, FixEventRow[]>} */
function groupEventsByFixRequest(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.fix_request_id)) groups.set(row.fix_request_id, []);
    groups.get(row.fix_request_id).push(row);
  }
  return groups;
}

const DIGEST_QUERY_CONCURRENCY = D1_MAX_CONCURRENCY;

/** @param {{ includeTest?: boolean }} [options] */
async function buildOpsSnapshot(env, options = {}) {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const fixWhere = options.includeTest ? "" : "is_test = 0";
  const openWhere = `${fixWhere ? `${fixWhere} AND ` : ""}status IN ('paid', 'in_progress')`;
  const dayAgo = isoSecondsFromNow(-24 * 60 * 60);
  const hourAgo = isoSecondsFromNow(-60 * 60);
  const [
    openPaid,
    inProgress,
    overdue,
    deliveredToday,
    webhookErrors,
    emailErrors,
    oldestOpen,
    lastDigest,
    runningJobs,
    queuedJobs,
    failedJobs24h,
    overdueSchedules,
    customerEmailsFailed24h,
    customerEmailsRetrying
  ] = await runBounded(
    [
      () => countRows(env, "fix_requests", openWhere),
      () => countRows(env, "fix_requests", `${fixWhere ? `${fixWhere} AND ` : ""}status = 'in_progress'`),
      () => countRows(env, "fix_requests", `${openWhere} AND due_at IS NOT NULL AND due_at < ?`, [now]),
      () =>
        countRows(env, "fix_requests", `${fixWhere ? `${fixWhere} AND ` : ""}delivered_at >= ?`, [
          `${today}T00:00:00.000Z`
        ]),
      () => countRows(env, "dodo_webhook_events", "status = 'error'"),
      () => countRows(env, "fix_request_notifications", "status = 'error'"),
      () =>
        env.WAITLIST_DB.prepare(
          `SELECT created_at FROM fix_requests WHERE ${openWhere} ORDER BY created_at ASC LIMIT 1`
        ).first(),
      () =>
        env.WAITLIST_DB.prepare(
          `SELECT digest_key, status, sent_at, error FROM ops_digest_runs ORDER BY created_at DESC LIMIT 1`
        ).first(),
      () => countRows(env, "audit_jobs", "status = 'running'"),
      () => countRows(env, "audit_jobs", "status = 'queued'"),
      () => countRows(env, "audit_jobs", "status = 'failed' AND completed_at >= ?", [dayAgo]),
      () => countRows(env, "audit_schedules", "status = 'active' AND next_run_at < ?", [hourAgo]),
      () => countRows(env, "lifecycle_emails", "status = 'failed' AND updated_at >= ?", [dayAgo]),
      () => countRows(env, "lifecycle_emails", "status = 'retry'")
    ],
    DIGEST_QUERY_CONCURRENCY,
    (query) => query()
  );
  const weekAgo = isoSecondsFromNow(-7 * 24 * 60 * 60);
  const testAnd = fixWhere ? `${fixWhere} AND ` : "";
  const keptWhere = keptFixPackSql({ includeTest: Boolean(options.includeTest) });
  const [
    signIns,
    auditsCompleted,
    fixPackCheckouts,
    fixPacksPaid,
    planCheckouts,
    plansStarted,
    fixPacksKept7d,
    fixPacksKeptAllTime
  ] = await runBounded(
    [
      () => countRows(env, "access_events", "step = 'session_created' AND created_at >= ?", [weekAgo]),
      () => countRows(env, "audit_jobs", "status = 'completed' AND completed_at >= ?", [weekAgo]),
      () => countRows(env, "fix_requests", `${testAnd}checkout_created_at >= ?`, [weekAgo]),
      () => countRows(env, "fix_requests", `${testAnd}payment_amount > 0 AND paid_at >= ?`, [weekAgo]),
      () => countRows(env, "plan_checkout_sessions", "checkout_created_at >= ?", [weekAgo]),
      () => countRows(env, "offer_entitlements", "source LIKE 'dodo%' AND created_at >= ?", [weekAgo]),
      () => countRows(env, "fix_requests", `${keptWhere} AND delivered_at >= ?`, [weekAgo]),
      () => countRows(env, "fix_requests", keptWhere)
    ],
    DIGEST_QUERY_CONCURRENCY,
    (query) => query()
  );
  return {
    openPaid,
    inProgress,
    overdue,
    deliveredToday,
    webhookErrors,
    emailErrors,
    oldestOpenCreatedAt: oldestOpen?.created_at || "",
    lastDigest: lastDigest || null,
    runningJobs,
    queuedJobs,
    failedJobs24h,
    overdueSchedules,
    customerEmails: { failed24h: customerEmailsFailed24h, retrying: customerEmailsRetrying },
    sales: {
      signIns,
      auditsCompleted,
      fixPackCheckouts,
      fixPacksPaid,
      planCheckouts,
      plansStarted,
      fixPacksKept7d,
      fixPacksKeptAllTime
    },
    sources: await salesBySource(env, weekAgo),
    subscriptions: await subscriptionSummary(env, weekAgo),
    health: await accountHealth(env),
    cancelReasons: await cancelReasonCounts(env, new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()),
    aiEngines: await aiEngineHealth(env, new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()),
    support: await supportStats(env),
    freeTools: await toolOutcomeSummary(env),
    paymentReconcile: await paymentReconcileSnapshot(env).catch((error) => {
      console.error("Payment reconcile snapshot failed", error);
      return null;
    })
  };
}

const SERVER_ERROR_ALERT_PER_HOUR = 5;
const BROWSER_ERROR_ALERT_PER_HOUR = 10;

/** @description Sends one ops alert line the one way every alert goes: push (ntfy, Slack) and an email to the admin address. Ops email always goes out when email is set up, our own inboxes included, because an alert nobody receives is worse than a duplicate. A failed email send is reported, not thrown, so the caller can record it. @returns {Promise<{ pushed: number, pushTargets: string[], emailed: boolean, emailSkipped: string, emailError: string, delivered: boolean }>} */
/** @param {Env} env @param {string} line */
async function deliverOpsAlert(env, line) {
  const adminEmail = adminNotificationEmail(env);
  const pushTargets = pushAlertTargets(env).map((target) => target.kind);
  const pushed = await sendPushAlert(env, line);
  const result = { pushed, pushTargets, emailed: false, emailSkipped: "", emailError: "", delivered: pushed > 0 };
  if (!adminEmail) return { ...result, emailSkipped: "no_admin_email" };
  if (!isEmailConfigured(env)) return { ...result, emailSkipped: "email_not_configured" };
  try {
    await sendWorkerEmail(env, {
      to: adminEmail,
      ...buildOpsAlertEmail({ appOrigin: "https://seofixkit.com", line }),
      tag: "ops-alert"
    });
    return { ...result, emailed: true, delivered: true };
  } catch (error) {
    return {
      ...result,
      emailError: String(/** @type {Error | undefined} */ (error)?.message || "Email send failed.").slice(0, 300)
    };
  }
}

/** @description Why an alert reached nobody, in a line for the admin page and the alert row.
 * @param {{ pushTargets: string[], emailSkipped: string, emailError: string }} result */
function undeliveredReason({ pushTargets, emailSkipped, emailError }) {
  const push = pushTargets.length ? `no push target answered (${pushTargets.join(", ")})` : "no push target is set";
  const email = emailError ? `the email failed: ${emailError}` : `the email was not sent (${emailSkipped})`;
  return `Not delivered: ${push}, and ${email}.`;
}

/** @description Sends a test line through the real alert path and records it with the other alerts. Answers 503 when nothing carried it.
 * @param {Env} env @param {string} actor */
async function testOpsAlertResponse(env, actor) {
  const sentAt = new Date().toISOString();
  const result = await deliverOpsAlert(
    env,
    `Test alert sent ${sentAt}${actor ? ` by ${actor}` : ""}. If you can read this, SEO Fix Kit ops alerts reach you.`
  );
  const status = result.delivered ? "sent" : "error";
  const error = result.delivered ? "" : undeliveredReason(result);
  await env.WAITLIST_DB.prepare(
    `INSERT OR REPLACE INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(`alert:test:${sentAt}`, status, JSON.stringify(result), result.delivered ? sentAt : "", error, sentAt, sentAt)
    .run();
  return jsonNoStore({ ok: result.delivered, ...result, error }, result.delivered ? 200 : 503);
}

/** @description POST /api/ops/test-alert with the ops token: sends a test line through the real alert path, so a person can see an alert arrive. Answers 503 when nothing could carry it.
 * @param {Request} request @param {Env} env */
async function sendTestOpsAlert(request, env) {
  if (!opsTokenValid(request, env)) return jsonNoStore({ error: "Not found." }, 404);
  return testOpsAlertResponse(env, "");
}

/** @description POST /admin/ops/test-alert, for a signed-in admin: the same test alert as the ops route, from the admin page's button.
 * @param {Request} request @param {Env} env */
async function sendAdminTestAlert(request, env) {
  const admin = await adminAccessStatus(request, env, "ops-test-alert");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "ops-test-alert", true, admin.actorEmail);
  return testOpsAlertResponse(env, "the admin page");
}

/** @description What the admin page shows about alerts: where they go, without the secret URLs, and the last 10 sent, failed or test alerts.
 * @param {Env} env */
async function alertDeliveryStatus(env) {
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT digest_key, status, error, sent_at, updated_at FROM ops_digest_runs WHERE digest_key LIKE 'alert:%' ORDER
      BY updated_at DESC LIMIT 10`
  )
    .all()
    .catch(() => ({ results: [] }));
  const adminEmail = adminNotificationEmail(env);
  return {
    pushTargets: pushAlertTargets(env).map((target) => target.kind),
    emailReady: Boolean(adminEmail && isEmailConfigured(env)),
    emailDomain: adminEmail.split("@")[1] || "",
    recent: (rows?.results || []).map((row) => ({
      key: String(row.digest_key || "").replace(/^alert:/, ""),
      status: row.status,
      error: row.error || "",
      at: row.sent_at || row.updated_at || ""
    }))
  };
}

async function fixPackPriceAlerts(env, { now = new Date(), fetchImpl, cache } = {}) {
  const check = await fixPackPriceCheck(env, { now, fetchImpl, ...(cache === undefined ? {} : { cache }) });
  const alerts = [];
  if (check.status === "mismatch") {
    alerts.push({
      key: "fix-pack-price",
      line: `Dodo charges ${check.listed.price} for a Fix Pack, but the site advertises ${check.scheduled.price} today. Change the Dodo price or SEOFIXKIT_LAUNCH_DATE so they agree.`
    });
  }
  if (check.offer && check.endsInDays !== null && check.endsInDays <= EARLY_BIRD_REMINDER_DAYS) {
    alerts.push({
      key: "early-bird-ending",
      line: `The ${check.offer.price} early-bird Fix Pack price ends after ${check.offer.endsLabel}. On ${check.offer.endsAt.slice(0, 10)} (UTC), change the Fix Pack price in Dodo to ${check.offer.regularPrice}.`
    });
  }
  return alerts;
}

const EARLY_BIRD_REMINDER_DAYS = 3;
/** @param {Env} env */
async function googleTokenAlerts(env) {
  if (!googleConfigured(env)) return [];
  const alerts = [];
  const outcomes = await googleTokenOutcomes(env);
  if (outcomes.invalid_client) {
    alerts.push({
      key: "google-invalid-client",
      line: `Google refused our OAuth client ${outcomes.invalid_client} time(s) today (invalid_client), so customers' Google data isn't loading. Check GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET.`
    });
  }
  if (outcomes.unreadable && !(await sealingKeyMatches(env))) {
    alerts.push({
      key: "google-token-key",
      line: "Saved Google, Bing and other connection keys can't be opened with the current GOOGLE_TOKEN_KEY. Connections are not being marked broken; put back the previous key."
    });
  }
  return alerts;
}

/** @param {Env} env */
async function sendUrgentOpsAlerts(env) {
  const adminEmail = adminNotificationEmail(env);
  const emailReady = Boolean(adminEmail && isEmailConfigured(env));
  if (!emailReady && !pushAlertTargets(env).length) return;
  const now = new Date().toISOString();
  const [
    webhookErrors24h,
    notificationErrors,
    failedJobsHour,
    overduePaid,
    stuckQueued,
    serverErrorsHour,
    browserErrorsHour,
    lifecycleEmailsFailed
  ] = await Promise.all([
    countRows(env, "dodo_webhook_events", "status = 'error' AND last_received_at >= ?", [
      isoSecondsFromNow(-24 * 60 * 60)
    ]),
    countRows(env, "fix_requests", "is_test = 0 AND notification_error != ''"),
    countRows(env, "audit_jobs", "status = 'failed' AND completed_at >= ?", [isoSecondsFromNow(-60 * 60)]),
    countRows(
      env,
      "fix_requests",
      "is_test = 0 AND status IN ('paid', 'in_progress') AND due_at IS NOT NULL AND due_at < ?",
      [now]
    ),
    countRows(env, "audit_jobs", "status = 'queued' AND created_at < ?", [isoSecondsFromNow(-30 * 60)]),
    countRows(env, "server_errors", "created_at >= ? AND method != ?", [
      isoSecondsFromNow(-60 * 60),
      CLIENT_ERROR_METHOD
    ]),
    countRows(env, "server_errors", "created_at >= ? AND method = ?", [
      isoSecondsFromNow(-60 * 60),
      CLIENT_ERROR_METHOD
    ]),
    countRows(
      env,
      "lifecycle_emails",
      "status = 'failed' AND updated_at >= ? AND COALESCE(last_error, '') NOT LIKE 'E_RECIPIENT_SUPPRESSED%'",
      [isoSecondsFromNow(-24 * 60 * 60)]
    )
  ]);

  const conditions = [];
  if (stuckQueued > 0) {
    conditions.push({
      key: "audit-queue-stuck",
      line: `${stuckQueued} audit(s) have waited more than 30 minutes to start. Check the audit queue and browser capacity.`
    });
  }
  if (webhookErrors24h > 0) {
    conditions.push({
      key: "webhook-errors",
      line: `${webhookErrors24h} Dodo webhook event(s) errored in the last 24 hours.`
    });
  }
  if (notificationErrors > 0) {
    conditions.push({
      key: "notification-errors",
      line: `${notificationErrors} paid request(s) have customer email notification errors.`
    });
  }
  if (lifecycleEmailsFailed > 0) {
    conditions.push({
      key: "lifecycle-email-failures",
      line: `${lifecycleEmailsFailed} customer email(s) (billing notices, lifecycle, activation or feedback) failed for good in the last 24 hours. See lifecycle_emails.last_error.`
    });
  }
  if (failedJobsHour >= 5) {
    conditions.push({ key: "audit-failures", line: `${failedJobsHour} audits failed in the last hour.` });
  }
  if (serverErrorsHour >= SERVER_ERROR_ALERT_PER_HOUR) {
    const latest = await env.WAITLIST_DB.prepare(
      `SELECT method, path, message FROM server_errors WHERE method != ? ORDER BY created_at DESC LIMIT 1`
    )
      .bind(CLIENT_ERROR_METHOD)
      .first();
    conditions.push({
      key: "server-errors",
      line: `${serverErrorsHour} server errors in the last hour. Latest: ${latest?.method || ""} ${latest?.path || ""}: ${latest?.message || ""}`.slice(
        0,
        300
      )
    });
  }
  if (browserErrorsHour >= BROWSER_ERROR_ALERT_PER_HOUR) {
    const latest = await env.WAITLIST_DB.prepare(
      `SELECT path, message FROM server_errors WHERE method = ? ORDER BY created_at DESC LIMIT 1`
    )
      .bind(CLIENT_ERROR_METHOD)
      .first();
    conditions.push({
      key: "browser-errors",
      line: `${browserErrorsHour} errors in visitors' browsers in the last hour. Latest: ${latest?.path || ""}: ${latest?.message || ""}`.slice(
        0,
        300
      )
    });
  }
  if (overduePaid > 0) {
    conditions.push({ key: "overdue-paid", line: `${overduePaid} paid Fix Pack request(s) are past their due date.` });
  }
  const support = await supportStats(env);
  if (support.paidWaiting > 0) {
    conditions.push({
      key: "support-paid-waiting",
      line: `${support.paidWaiting} message(s) from paying customers have waited more than ${SUPPORT_REPLY_PROMISE.paidFirstReplyHours} hours for a first reply. Paid plans are promised a reply the same business day. Reply, then mark it replied in the admin support inbox.`
    });
  }
  const supportWaiting = support.waitingOverDay;
  if (supportWaiting > 0) {
    conditions.push({
      key: "support-waiting",
      line: `${supportWaiting} support message(s) have waited more than 24 hours for a first reply. Open the support inbox in admin.`
    });
  }
  conditions.push(...(await fixPackPriceAlerts(env)));
  const searchBehind = await searchSyncBehind(env).catch(() => 0);
  if (searchBehind > 0) {
    conditions.push({
      key: "search-sync-behind",
      line: `${searchBehind} Search Console site(s) missed their daily traffic check. The sync is behind; raise SITES_PER_TICK or move it to the queue.`
    });
  }
  conditions.push(...(await googleTokenAlerts(env).catch(() => [])));
  conditions.push(
    ...(await clientEmailAlerts(env).catch((error) => {
      console.error("Client email alerts failed", error);
      return [];
    }))
  );
  const slowApi = await latencyOverBudget(env);
  if (slowApi) conditions.push({ key: "latency-budget", line: slowApi });
  conditions.push(...(await toolOutcomeAlerts(env)));
  conditions.push(
    ...(await aiEngineErrorAlerts(env).catch((error) => {
      console.error("AI engine error alerts failed", error);
      return [];
    })),
    ...(await aiEngineUnpaidAlerts(env).catch((error) => {
      console.error("AI engine credit alerts failed", error);
      return [];
    }))
  );
  conditions.push(
    ...(await reliabilityAlerts(env).catch((error) => {
      console.error("Reliability alerts failed", error);
      return [];
    })),
    ...(await paymentReconcileAlerts(env).catch((error) => {
      console.error("Payment reconcile alerts failed", error);
      return [];
    }))
  );

  await syncAlertEpisodes(env, conditions, async (line) => {
    const result = await deliverOpsAlert(env, line);
    return { delivered: result.delivered, error: result.delivered ? "" : undeliveredReason(result) };
  });
}

/** @param {Env} env */
async function sendDailyOpsDigest(env) {
  const digestKey = new Date().toISOString().slice(0, 10);
  const now = new Date().toISOString();
  const inserted = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO ops_digest_runs (digest_key, status, summary_json, sent_at, error, created_at, updated_at)
      VALUES (?, 'running', '', '', '', ?, ?)`
  )
    .bind(digestKey, now, now)
    .run();
  if (inserted?.meta?.changes === 0) return;

  /** @type {Record<string, any> | null} */
  let snapshot = null;
  try {
    snapshot = { ...(await buildOpsSnapshot(env)), revenue: await revenueDigest(env) };
    snapshot.speed = await speedDigestLines(env).catch(() => []);
    snapshot.clientEmail = await clientEmailHealth(env)
      .then(clientEmailDigestLines)
      .catch(() => []);
    snapshot.reliability = await reliabilityDigest(env).catch((error) => {
      console.error("Reliability digest failed", error);
      return null;
    });
    const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
    const adminEmail = adminNotificationEmail(env);
    if (!adminEmail || !isEmailConfigured(env)) {
      await env.WAITLIST_DB.prepare(
        `UPDATE ops_digest_runs SET status = 'skipped', summary_json = ?, error = ?, updated_at = ? WHERE digest_key = ?`
      )
        .bind(JSON.stringify(snapshot), "missing_email_config", new Date().toISOString(), digestKey)
        .run();
      return;
    }

    const email = buildOpsDigestEmail({ appOrigin, snapshot });
    await sendWorkerEmail(env, {
      to: adminEmail,
      subject: email.subject,
      text: email.text,
      html: email.html,
      preheader: email.preheader,
      tag: "ops-digest"
    });
    await env.WAITLIST_DB.prepare(
      `UPDATE ops_digest_runs SET status = 'sent', summary_json = ?, sent_at = ?, error = '', updated_at = ? WHERE digest_key = ?`
    )
      .bind(JSON.stringify(snapshot), new Date().toISOString(), new Date().toISOString(), digestKey)
      .run();
  } catch (error) {
    await env.WAITLIST_DB.prepare(
      `UPDATE ops_digest_runs SET status = 'error', summary_json = ?, error = ?, updated_at = ? WHERE digest_key = ?`
    )
      .bind(
        JSON.stringify(snapshot || {}),
        String(/** @type {Error | undefined} */ (error)?.message || "Digest failed.").slice(0, 1000),
        new Date().toISOString(),
        digestKey
      )
      .run();
  }
}

/** @param {Request} request @param {Env} env */
async function deleteAccountAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "delete-account");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, AccountDeletionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const ownerEmail = normalizeEmail(parsed.data.email);
  if (normalizeEmail(parsed.data.confirmEmail) !== ownerEmail) {
    return jsonNoStore({ error: "Type the account email exactly to confirm." }, 400);
  }
  const result = await deleteAccount(env, ownerEmail, { actor: admin.actorEmail });
  if (!result.ok)
    return jsonNoStore({ error: deletionBlockedMessage(result.blockers), blockers: result.blockers }, 409);
  await logAdminAction(request, env, "delete-account", true, admin.actorEmail, result.deletionId);
  return jsonNoStore(result);
}

/** @param {Request} request @param {Env} env */
async function exportSubjectAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "dsar-export");
  if (!admin.ok) return adminDeniedJson(admin);
  const email = normalizeEmail(new URL(request.url).searchParams.get("email") || "");
  if (!email) return jsonNoStore({ error: "Add ?email= with the address the request came from." }, 400);
  const payload =
    /** @type {NonNullable<Awaited<ReturnType<typeof exportSubjectData>>>} null only for an empty email, refused above */ (
      await exportSubjectData(env, email)
    );
  await logAdminAction(
    request,
    env,
    "dsar-export",
    true,
    admin.actorEmail,
    `${Object.keys(payload.tables).length} tables`
  );
  return new Response(JSON.stringify(payload, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "content-disposition": `attachment; filename="data-request-${payload.exportedAt.slice(0, 10)}.json"`
    }
  });
}

/** @param {Request} request @param {Env} env */
async function eraseSubjectAdmin(request, env) {
  const admin = await adminAccessStatus(request, env, "dsar-erase");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, AccountDeletionBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const email = normalizeEmail(parsed.data.email);
  if (!email || normalizeEmail(parsed.data.confirmEmail) !== email) {
    return jsonNoStore({ error: "Type the email exactly to confirm." }, 400);
  }
  const result = await eraseSubjectData(env, email, { actor: admin.actorEmail });
  if (!result.ok)
    return jsonNoStore({ error: deletionBlockedMessage(result.blockers), blockers: result.blockers }, 409);
  await logAdminAction(request, env, "dsar-erase", true, admin.actorEmail, result.deletionId || "no account");
  return jsonNoStore(result);
}

export {
  eraseSubjectAdmin,
  fixPackPriceAlerts,
  exportSubjectAdmin,
  createAdminBetaSession,
  deleteAccountAdmin,
  createInvite,
  exportLeadsCsv,
  fixRequestAdminResponse,
  getAdminSummary,
  getFunnelSummary,
  sendDailyOpsDigest,
  sendAdminTestAlert,
  sendTestOpsAlert,
  sendUrgentOpsAlerts,
  syncRepairProposalDeliveryState,
  updateFixRequestAdmin
};
