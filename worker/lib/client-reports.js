import {
  EMAIL_NEW_COLORS,
  emailButton,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailKeepDomains,
  emailLink,
  emailPlain,
  emailText
} from "../../shared/email-layout.js";
import { clientColon, clientLayoutText, clientTranslator } from "../../shared/client-locale.js";
import { escapeHtml } from "../../shared/html.js";
import { apiServedError, reportServedError } from "../../shared/served-error.js";
import { clientLocaleFor } from "./workspace-settings.js";
import { randomToken } from "./security.js";
import { normalizeEmail, parseJson, safeHostname } from "./text.js";
import { emailSender, sendWorkerEmail, sendWorkerEmailWithRetry } from "./email.js";
import { claimEmail, recordEmailFailure, settleEmail } from "./email-claims.js";
import { emailErrorCode } from "./email-guard.js";
import { hasAgencyExtras } from "./paid-features.js";
import { clientEmailBrand, clientEmailSender } from "./agency-sender.js";
import { aiTrafficForReport } from "./ai-traffic.js";
import { aiVisibilityForReport } from "./ai-visibility-report.js";
import { latestReviewThemes } from "./review-themes.js";
import { reportReviewThemes, reviewThemesHeadline } from "../../shared/review-themes.js";
import { BROKEN_CONNECTIONS } from "./connection-alerts.js";
import { deliverApiWebhooks } from "./webhooks.js";
import { EMAIL_LOOK } from "../../shared/new-look-switch.js";

/** @typedef {{ email: string, token: string, unsubscribedAt?: string }} ClientRecipient A recipient saved in audit_schedules.client_emails_json */
/** @typedef {{ client_emails_json?: unknown, client_name?: unknown, client_summary_mode?: unknown, client_summary_fallback?: unknown, pending_client_report_id?: unknown, pending_client_since?: unknown, [column: string]: unknown }} ClientColumns The audit_schedules columns the client email settings live in */
/** @typedef {{ id: string, owner_email: string, target_host?: string | null, client_emails_json?: string | null, client_name?: string | null, client_summary_mode?: string | null, client_summary_fallback?: string | null, pending_client_report_id?: string | null, pending_client_since?: string | null, interval_days?: number | null, status?: string, [column: string]: unknown }} ClientSchedule An audit_schedules row that sends client reports */
/** @typedef {{ id?: string, url?: string, score?: number | string | null, reportDelta?: { status?: string, summary?: { scoreDelta?: number, fixedIssuesCount?: number } } | null, findings?: ({ severity?: string } | null)[], localDepth?: { status?: string, voice?: { share?: number } | null, performance?: { metricsMissing?: boolean, current: { calls: number, websiteClicks: number, directions: number } } | null } | null }} ClientReport The saved audit report fields a client report email reads */
/** @typedef {Awaited<ReturnType<typeof import("./report-branding.js").reportBrandingForOwner>>} ClientBranding */
/** @typedef {import("../../shared/repair-types").ClientSummary} ClientSummary */
/** @typedef {import("../../shared/client-locale.js").ClientTranslator} ClientTranslator */
/** @typedef {{ email: string, status: import("./email-claims.js").DeliveryStatus, code?: string, error?: string }} ClientDelivery */
/** @typedef {{ sent: number, reason?: string, failed?: string[], shareId?: string, deliveries?: ClientDelivery[] }} ClientSendOutcome */

export const CLIENT_RECIPIENT_LIMIT = 5;
const SHARE_DAYS = 30;
export const SUMMARY_MODES = ["off", "review", "publish"];

/** @param {unknown} input @returns {{ ok: false, error: string } | { ok: true, emails: string[] }} */
export function parseClientEmails(input) {
  const list = (Array.isArray(input) ? input : String(input ?? "").split(/[\s,;]+/))
    .map((value) => String(value ?? "").trim())
    .filter(Boolean);
  /** @type {string[]} */
  const emails = [];
  for (const value of list) {
    const email = normalizeEmail(value);
    if (!email) return { ok: false, error: `This isn't an email address: ${value}` };
    if (!emails.includes(email)) emails.push(email);
  }
  if (emails.length > CLIENT_RECIPIENT_LIMIT)
    return { ok: false, error: `Send to at most ${CLIENT_RECIPIENT_LIMIT} client addresses.` };
  return { ok: true, emails };
}

/** @param {ClientColumns} [row] @returns {ClientRecipient[]} */
export function clientRecipients(row = {}) {
  const list = parseJson(row.client_emails_json, []);
  return Array.isArray(list) ? list.filter((item) => item?.email && item?.token) : [];
}

/** @param {ClientColumns} [row] */
export function activeRecipients(row = {}) {
  return clientRecipients(row).filter((item) => !item.unsubscribedAt);
}

/** @param {ClientRecipient[]} [existing] @param {string[]} [emails] @param {Map<string, string>} [suppressed] @returns {ClientRecipient[]} */
export function mergeRecipients(existing = [], emails = [], suppressed = new Map()) {
  const known = new Map(existing.map((item) => [item.email, item]));
  return emails.map((email) => {
    const token = known.get(email)?.token || randomToken();
    const unsubscribedAt = known.get(email)?.unsubscribedAt || suppressed.get(email) || "";
    return unsubscribedAt ? { email, token, unsubscribedAt } : { email, token };
  });
}

/** @param {ClientColumns} [row] */
export function scheduleClientResponse(row = {}) {
  const all = clientRecipients(row);
  return {
    clientEmails: all.filter((item) => !item.unsubscribedAt).map((item) => item.email),
    unsubscribedEmails: all.filter((item) => item.unsubscribedAt).map((item) => item.email),
    clientName: /** @type {string} client_name is a TEXT column */ (row.client_name || ""),
    clientSummaryMode: SUMMARY_MODES.includes(/** @type {string} */ (row.client_summary_mode))
      ? /** @type {string} one of SUMMARY_MODES */ (row.client_summary_mode)
      : "off",
    clientSummaryFallback: row.client_summary_fallback === "skip" ? "skip" : "send",
    awaitingApprovalReportId: /** @type {string} a TEXT column */ (row.pending_client_report_id || ""),
    awaitingApprovalSince: /** @type {string} a TEXT column */ (
      row.pending_client_report_id ? row.pending_client_since || "" : ""
    )
  };
}

/** @param {Env} env @param {string} ownerEmail @param {unknown[]} [emails] @returns {Promise<Map<string, string>>} */
export async function suppressedClientEmails(env, ownerEmail, emails = []) {
  const list = [...new Set(emails.map((email) => String(email || "").toLowerCase()).filter(Boolean))];
  if (!ownerEmail || !list.length) return new Map();
  /** @type {D1Result<{ email: string, created_at: string }>} */
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT email, created_at FROM client_report_suppressions WHERE owner_email = ? AND email IN (${list.map(() => "?").join(", ")})`
  )
    .bind(ownerEmail, ...list)
    .all();
  return new Map(results.map((row) => [String(row.email), String(row.created_at)]));
}

/** @param {{ report: ClientReport, branding: { agencyName?: string, brandColor?: string }, clientName: string, shareUrl: string, pdfUrl: string, unsubscribeUrl: string, missingData?: string[], language?: string, intervalDays?: number, aiVisibility?: { mentionRate: number, citationRate: number, share: number } | null, aiTraffic?: { referrals?: { sessions: number, keyEvents: number } | null } | null, reviewThemes?: Parameters<typeof reportReviewThemes>[0], summary?: ClientSummary | null, look?: string }} input */
export function buildClientReportEmail({
  report,
  branding,
  clientName,
  shareUrl,
  pdfUrl,
  unsubscribeUrl,
  missingData = [],
  language = "en",
  intervalDays = 7,
  aiVisibility = null,
  aiTraffic = null,
  reviewThemes = null,
  summary = null,
  look = EMAIL_LOOK
}) {
  const t = clientTranslator(language);
  const colon = clientColon(language);
  const host = safeHostname(report.url || "") || "your site";
  const agency = branding.agencyName || "Your SEO team";
  const score = Math.round(Number(report.score || 0));
  const served = reportServedError(report);
  const delta = !served && report.reportDelta?.status === "ready" ? report.reportDelta.summary || {} : null;
  const scoreDelta = Number(delta?.scoreDelta || 0);
  const fixed = Number(delta?.fixedIssuesCount || 0);
  const open = (report.findings || []).filter((finding) => finding?.severity && finding.severity !== "good").length;
  const change = delta && scoreDelta ? t("scoreChange", { delta: scoreDelta }) : "";
  const subject = served
    ? t("unreachableSubject", { host, title: served.title })
    : t("reportSubject", { host, score, change });
  const localDepth = report.localDepth?.status === "ready" ? report.localDepth : null;
  const localVoice = localDepth?.voice || null;
  const localProfile =
    localDepth?.performance && !localDepth.performance.metricsMissing ? localDepth.performance : null;
  const reviewHeadline = reviewThemesHeadline(reportReviewThemes(reviewThemes));
  const days = Math.max(1, Math.round(Number(intervalDays) || 7));
  const scoreLine = served
    ? t("unreachableLine", { host })
    : Number(intervalDays) === 7
      ? t("reportLine", { host, score, change })
      : t("reportLineDays", { host, score, change, days });
  const lines = [
    t("greeting", { name: clientName }),
    scoreLine,
    served && served.nextStep ? t("unreachableNext", { step: served.nextStep }) : "",
    delta && fixed ? t("fixedLine", { count: fixed }) : "",
    served ? "" : t("openLine", { count: open }),
    aiVisibility
      ? t("aiLine", {
          mention: aiVisibility.mentionRate,
          citation: aiVisibility.citationRate,
          share: aiVisibility.share
        })
      : "",
    aiTraffic?.referrals
      ? t("aiTrafficLine", {
          sessions: aiTraffic.referrals.sessions.toLocaleString("en"),
          events: aiTraffic.referrals.keyEvents.toLocaleString("en")
        })
      : "",
    localVoice ? t("mapsLine", { share: localVoice.share }) : "",
    localProfile
      ? t("profileLine", {
          calls: localProfile.current.calls,
          clicks: localProfile.current.websiteClicks,
          directions: localProfile.current.directions
        })
      : "",
    reviewHeadline
      ? t(reviewHeadline.kind === "complaint" ? "reviewComplaintLine" : "reviewPraiseLine", {
          theme: t(`reviewTheme_${reviewHeadline.theme}`),
          share: reviewHeadline.share
        })
      : "",
    missingData.length ? t("missingData", { missing: missingData.join(", "), agency }) : ""
  ].filter(Boolean);
  const sentBy = t("sentBy", { agency });
  const summaryParts = summaryEmailParts(summary);
  const heading = served ? subject : t("reportHeading", { host });
  /** @type {[string, string][]} */
  const scoreRow = served ? [] : [[t("seoScore"), `${score}/100${change}`]];
  const intro = Number(intervalDays) === 7 ? t("reportIntro", { host }) : t("reportIntroDays", { host, days });
  const htmlLines = served ? lines : lines.map((line) => (line === scoreLine ? intro : line));
  const html = [
    emailHeading(heading),
    emailDetails(scoreRow),
    ...htmlLines.map((line) => `<p style="margin:0 0 14px">${emailKeepDomains(escapeHtml(line))}</p>`),
    summaryParts.html,
    emailButton(shareUrl, t("openTheReport"), clientLayoutText(t), { accent: branding.brandColor || "" }),
    emailText(emailLink(pdfUrl, t("downloadThePdf"), { accent: branding.brandColor || "" }), { html: true }),
    emailFootnote(sentBy, { unsubscribeUrl, unsubscribeLabel: t("stopReports") })
  ].join("");
  const text = [
    lines.join("\n\n"),
    ...summaryParts.text,
    "",
    `${t("openTheReport")}${colon}${shareUrl}`,
    `PDF${colon}${pdfUrl}`,
    "",
    `${sentBy} ${t("stopReports")}${colon}${unsubscribeUrl}`
  ].join("\n");
  return {
    subject,
    html:
      look === "new"
        ? newLookClientHtml({
            heading,
            scoreRow,
            lines: htmlLines,
            summary,
            shareUrl,
            pdfUrl,
            unsubscribeUrl,
            sentBy,
            t,
            accent: branding.brandColor || ""
          })
        : html,
    text,
    preheader: scoreLine,
    tag: "client-report",
    language: t.language
  };
}

/** @param {{ heading: string, scoreRow: [string, string][], lines: string[], summary: ClientSummary | null, shareUrl: string, pdfUrl: string, unsubscribeUrl: string, sentBy: string, t: ClientTranslator, accent: string }} parts */
function newLookClientHtml({ heading, scoreRow, lines, summary, shareUrl, pdfUrl, unsubscribeUrl, sentBy, t, accent }) {
  const NL = EMAIL_NEW_COLORS;
  const ui = { look: "new", accent };
  const groups = summary?.headline
    ? /** @type {[string | undefined, string[]][]} the filter keeps groups with a non-empty list */ (
        [
          [summary.labels?.wins, summary.wins],
          [summary.labels?.nextSteps, summary.nextSteps]
        ].filter(([, items]) => Array.isArray(items) && items.length)
      )
    : [];
  const summaryHtml = summary?.headline
    ? [
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 4px"><tr><td class="sfk-well" bgcolor="${NL.well}" style="background:${NL.well};border-radius:8px;padding:18px 20px">`,
        `<p class="sfk-ink" style="color:${NL.ink};font-size:16px;font-weight:600;line-height:24px;margin:0 0 12px">${emailPlain(summary.headline)}</p>`,
        ...groups.map(
          ([label, items]) =>
            `<p class="sfk-ink3" style="color:${NL.ink3};font-size:13px;font-weight:500;line-height:20px;margin:12px 0 4px">${escapeHtml(label || "")}</p><ul style="margin:0;padding-left:20px">${items
              .map(
                (item) =>
                  `<li class="sfk-ink" style="color:${NL.ink};font-size:15px;line-height:24px;margin:0 0 4px">${emailPlain(item)}</li>`
              )
              .join("")}</ul>`
        ),
        summary.note
          ? `<p class="sfk-ink" style="color:${NL.ink};font-size:15px;line-height:24px;margin:12px 0 0;white-space:pre-line">${emailPlain(summary.note)}</p>`
          : "",
        "</td></tr></table>"
      ].join("")
    : "";
  return [
    emailHeading(heading, ui),
    emailDetails(scoreRow, ui),
    ...lines.map((line) => emailText(line, ui)),
    summaryHtml,
    emailButton(shareUrl, t("openTheReport"), clientLayoutText(t), ui),
    emailText(emailLink(pdfUrl, t("downloadThePdf"), ui), { ...ui, html: true }),
    emailFootnote(sentBy, { unsubscribeUrl, unsubscribeLabel: t("stopReports"), look: "new" })
  ].join("");
}

/** @param {ClientSummary | null | undefined} summary @returns {{ html: string, text: string[] }} */
function summaryEmailParts(summary) {
  if (!summary?.headline) return { html: "", text: [] };
  const labels = summary.labels || {};
  const groups = /** @type {[string | undefined, string[]][]} the filter keeps groups with a non-empty list */ (
    [
      [labels.wins, summary.wins],
      [labels.nextSteps, summary.nextSteps]
    ].filter(([, items]) => Array.isArray(items) && items.length)
  );
  const html = [
    `<div style="border-left:3px solid #1f6f50;margin:0 0 18px;padding:2px 0 2px 14px">`,
    `<p style="font-weight:600;margin:0 0 10px">${escapeHtml(summary.headline)}</p>`,
    ...groups.map(
      ([label, items]) =>
        `<p style="color:#6b6f6c;font-size:13px;margin:0 0 4px">${escapeHtml(label || "")}</p><ul style="margin:0 0 10px;padding-left:18px">${items
          .map((item) => `<li style="margin:0 0 4px">${escapeHtml(item)}</li>`)
          .join("")}</ul>`
    ),
    summary.note ? `<p style="margin:0 0 4px;white-space:pre-line">${escapeHtml(summary.note)}</p>` : "",
    `</div>`
  ].join("");
  const text = [
    "",
    summary.headline,
    ...groups.flatMap(([label, items]) => ["", label || "", ...items.map((item) => `- ${item}`)]),
    ...(summary.note ? ["", summary.note] : [])
  ];
  return { html, text };
}

const HOLD_DAYS = 3;

/** @description The email that asks an agency to review a client summary. `missing` says why there is no summary to
 * show: "unreachable" when the site couldn't be reached this time, "unfinished" when the summary draft failed. A held
 * report still waits for the agency either way.
 */
/** @param {{ clientName: string, host: string, headline?: string, reviewUrl: string, held?: boolean, fallback?: string, missing?: string, look?: string }} input */
export function summaryReviewMessage({
  clientName,
  host,
  headline = "",
  reviewUrl,
  held = false,
  fallback = "send",
  missing = "",
  look = EMAIL_LOOK
}) {
  const who = clientName || host;
  const subject = held ? `Approve the report for ${who}` : `Review the client summary for ${who}`;
  const lead =
    missing === "unreachable"
      ? `This week’s check for ${who} couldn’t reach the site, so there’s no summary for your client this time.`
      : missing
        ? `This week’s report for ${who} is in, but the plain-language summary for your client didn’t finish.`
        : `This week’s report for ${who} is in, and we drafted a plain-language summary for your client: “${headline}”.`;
  const ending = fallback === "skip" ? "we won’t send this one" : "we’ll send it without the summary";
  const next = held
    ? missing
      ? `We’re holding the report email until you say so. Open the report to write a summary, or send it as it is. If you don’t within ${HOLD_DAYS} days, ${ending}.`
      : `We’re holding the report email until you approve it. Edit anything you want, then press Approve and send. If you don’t within ${HOLD_DAYS} days, ${ending}.`
    : "Read it, edit anything you want, and publish it. Your client only sees it once you publish.";
  const html = [
    emailEyebrow(held ? "Waiting for your approval" : "Summary ready to review", "accent", { look }),
    emailHeading(subject, { look }),
    emailText(lead, { look }),
    emailText(next, { look }),
    emailButton(reviewUrl, held ? "Review and send" : "Review the summary", undefined, { look }),
    emailFootnote("You get this because client summaries on this schedule wait for your review.", { look })
  ].join("");
  const text = [subject, "", lead, "", next, "", `Review: ${reviewUrl}`].join("\n");
  return { subject, html, text, preheader: lead, tag: "client-summary-review" };
}

export const RESEND_AFTER_MS = 10 * 60_000;

/** @param {Env} env @param {{ reportId: string, ownerEmail: string, clientName: string, now: string }} input */
async function createScheduledShare(env, { reportId, ownerEmail, clientName, now }) {
  const share = {
    id: crypto.randomUUID(),
    expires_at: new Date(Date.parse(now) + SHARE_DAYS * 86_400_000).toISOString()
  };
  await env.WAITLIST_DB.prepare(
    `INSERT INTO report_share_links (id, report_id, owner_email, client_name, status, password_hash, password_hint,
      expires_at, created_at, updated_at, last_viewed_at) VALUES (?, ?, ?, ?, 'active', NULL, NULL, ?, ?, ?, NULL)`
  )
    .bind(share.id, reportId, ownerEmail, clientName || null, share.expires_at, now, now)
    .run();
  return share;
}

/** @param {Env} env @param {{ schedule: ClientSchedule, reportId: string, clientName: string, now: string }} input */
async function scheduledShareFor(env, { schedule, reportId, clientName, now }) {
  const minimumExpiry = new Date(Date.parse(now) + 86_400_000).toISOString();
  /** @type {{ id: string, expires_at: string } | null} */
  const reused = await env.WAITLIST_DB.prepare(
    `SELECT l.id, l.expires_at FROM client_report_sends s JOIN report_share_links l ON l.id = s.share_id
      WHERE s.schedule_id = ? AND s.report_id = ? AND l.owner_email = ? AND l.status = 'active'
      AND l.password_hash IS NULL AND l.expires_at > ? ORDER BY l.expires_at DESC LIMIT 1`
  )
    .bind(schedule.id, reportId, schedule.owner_email, minimumExpiry)
    .first();
  if (reused) return reused;
  return createScheduledShare(env, { reportId, ownerEmail: schedule.owner_email, clientName, now });
}

export const CLIENT_REPORT_SEND_STORE = Object.freeze({
  table: "client_report_sends",
  keyColumns: ["schedule_id", "report_id", "email"],
  keyOf: (/** @type {{ scheduleId: string, reportId: string, email: string }} */ send) => [
    send.scheduleId,
    send.reportId,
    send.email
  ],
  insertColumns: ["owner_email"],
  insertOf: (/** @type {{ ownerEmail: string }} */ send) => [send.ownerEmail]
});

/** @param {any} env
 * @param {{ schedule: any, reportId: string, email: string, now: string, resend?: boolean }} send
 */
export async function claimClientSend(env, { schedule, reportId, email, now, resend = false }) {
  const at = new Date(now);
  const send = {
    scheduleId: schedule.id,
    reportId,
    email,
    ownerEmail: schedule.owner_email,
    now: at,
    ...(resend ? { resendSentBefore: new Date(at.getTime() - RESEND_AFTER_MS).toISOString() } : {})
  };
  const claimId = await claimEmail(env.WAITLIST_DB, send, CLIENT_REPORT_SEND_STORE);
  return claimId ? { ...send, claimId } : null;
}

/** @param {any} env
 * @param {any[]} claims
 * @param {string} shareId
 */
async function recordClientShare(env, claims, shareId) {
  await env.WAITLIST_DB.batch(
    claims.map((claim) =>
      env.WAITLIST_DB.prepare(
        `UPDATE client_report_sends SET share_id = ? WHERE schedule_id = ? AND report_id = ? AND email = ?
          AND claim_id = ?`
      ).bind(shareId, claim.scheduleId, claim.reportId, claim.email, claim.claimId)
    )
  );
}

/** @param {any} env
 * @param {any} claim
 * @param {unknown} error
 */
async function clientSendFailed(env, claim, error) {
  const status = await recordEmailFailure(env.WAITLIST_DB, claim, error, CLIENT_REPORT_SEND_STORE);
  return {
    email: claim.email,
    status,
    code: emailErrorCode(error),
    error: String(error instanceof Error ? error.message : error).slice(0, 300)
  };
}

/** @param {Env} env @param {string} ownerEmail */
export async function brokenFeedsFor(env, ownerEmail) {
  /** @type {string[]} */
  const feeds = [];
  for (const connection of BROKEN_CONNECTIONS) {
    try {
      const row = await env.WAITLIST_DB.prepare(
        `SELECT 1 AS broken FROM ${connection.table} WHERE owner_email = ? AND status = 'needs_reconnect' LIMIT 1`
      )
        .bind(ownerEmail)
        .first();
      if (row?.broken) feeds.push(connection.products);
    } catch {
      continue;
    }
  }
  return feeds;
}

/** @param {Env} env
 * @param {{ schedule: ClientSchedule, report: ClientReport, appOrigin: string, now?: string, branding: ClientBranding, shareOrigin?: string, summary?: ClientSummary | null, resend?: boolean, retryEmails?: string[] | null }} input
 * @returns {Promise<ClientSendOutcome>} */
export async function sendClientReports(
  env,
  {
    schedule,
    report,
    appOrigin,
    now = new Date().toISOString(),
    branding,
    shareOrigin = "",
    summary = null,
    resend = false,
    retryEmails = null
  }
) {
  const active = activeRecipients(schedule).filter((item) => !retryEmails || retryEmails.includes(item.email));
  const suppressed = await suppressedClientEmails(
    env,
    schedule.owner_email,
    active.map((item) => item.email)
  );
  const recipients = active.filter((item) => !suppressed.has(item.email));
  if (!recipients.length || !report?.id) return { sent: 0, reason: "no-recipients" };
  if (!env.EMAIL || !emailSender(env)) return { sent: 0, reason: "email-not-configured" };
  if (!(await hasAgencyExtras(env, schedule.owner_email))) return { sent: 0, reason: "not-agency" };
  /** @type {{ recipient: ClientRecipient, claim: NonNullable<Awaited<ReturnType<typeof claimClientSend>>> }[]} */
  const claimed = [];
  for (const recipient of recipients) {
    const claim = await claimClientSend(env, { schedule, reportId: report.id, email: recipient.email, now, resend });
    if (claim) claimed.push({ recipient, claim });
  }
  if (!claimed.length) return { sent: 0, reason: "already-sent" };
  const host = schedule.target_host || safeHostname(report.url || "");
  const base = shareOrigin || appOrigin;
  let prepared;
  try {
    prepared = await prepareClientReportEmails(env, {
      schedule,
      report: /** @type {ClientReport & { id: string }} the early return above needs report.id */ (report),
      branding,
      host,
      now
    });
    await recordClientShare(
      env,
      claimed.map((item) => item.claim),
      prepared.share.id
    );
  } catch (error) {
    console.error("Client report could not be prepared", schedule.id, error);
    /** @type {ClientDelivery[]} */
    const deliveries = [];
    for (const { claim } of claimed) deliveries.push(await clientSendFailed(env, claim, error));
    const failed = deliveries.map((item) => item.email);
    const tell = resend ? [] : retryEmails ? deliveries.filter((item) => item.status === "failed") : deliveries;
    if (tell.length)
      await tellAgencyReportFailed(env, {
        schedule,
        report,
        failed: tell.map((item) => item.email),
        shareUrl: `${appOrigin}/beta/reports/${encodeURIComponent(report.id)}`,
        appOrigin,
        early: true
      }).catch((tellError) =>
        console.error("Could not tell the agency a client report failed", schedule.id, tellError)
      );
    return { sent: 0, reason: "error", failed, deliveries };
  }
  const { share, missingData, sender, brand, locale, aiVisibility, reviewThemes, aiTraffic } = prepared;
  /** @type {ClientDelivery[]} */
  const deliveries = [];
  for (const { recipient, claim } of claimed) {
    const unsubscribeUrl = `${appOrigin}/email/client-unsubscribe/${recipient.token}`;
    try {
      const message = buildClientReportEmail({
        report,
        branding: { ...branding, agencyName: brand.name },
        clientName: schedule.client_name || "",
        shareUrl: `${base}/r/${share.id}`,
        pdfUrl: `${base}/r/${share.id}.pdf`,
        unsubscribeUrl,
        missingData,
        language: locale.language,
        intervalDays: Number(schedule.interval_days || 7),
        aiVisibility,
        aiTraffic,
        reviewThemes,
        summary
      });
      await sendWorkerEmailWithRetry(env, {
        to: recipient.email,
        ...message,
        unsubscribeUrl,
        replyTo: schedule.owner_email,
        brand,
        sender,
        owner: schedule.owner_email
      });
    } catch (error) {
      console.error("Client report email failed", schedule.id, error);
      deliveries.push(await clientSendFailed(env, claim, error));
      continue;
    }
    await settleEmail(env.WAITLIST_DB, claim, "sent", "", CLIENT_REPORT_SEND_STORE);
    deliveries.push({ email: recipient.email, status: "sent" });
  }
  const sentTo = deliveries.filter((item) => item.status === "sent").map((item) => item.email);
  const failed = deliveries.filter((item) => item.status !== "sent").map((item) => item.email);
  const gaveUp = deliveries.filter((item) => item.status === "failed").map((item) => item.email);
  const sent = sentTo.length;
  if (sent)
    await deliverApiWebhooks(env, schedule.owner_email, "client_report.sent", {
      site: { host },
      client_name: schedule.client_name || "",
      report_id: report.id,
      score: Math.round(Number(report.score || 0)),
      served_error: apiServedError(report),
      sent_to: sentTo,
      failed,
      share_url: `${base}/r/${share.id}`,
      summary_included: Boolean(summary?.headline)
    }).catch((error) => console.error("Client report webhook failed", schedule.id, error));
  if (gaveUp.length)
    await tellAgencyReportFailed(env, {
      schedule,
      report,
      failed: gaveUp,
      shareUrl: `${base}/r/${share.id}`,
      appOrigin
    }).catch((error) => console.error("Could not tell the agency a client report failed", schedule.id, error));
  return { sent, failed, shareId: share.id, deliveries };
}

/** @param {Env} env @param {{ schedule: ClientSchedule, report: ClientReport & { id: string }, branding: ClientBranding, host: string, now: string }} input */
async function prepareClientReportEmails(env, { schedule, report, branding, host, now }) {
  const share = await scheduledShareFor(env, {
    schedule,
    reportId: report.id,
    clientName: schedule.client_name || safeHostname(report.url || ""),
    now
  });
  const missingData = await brokenFeedsFor(env, schedule.owner_email);
  const sender = await clientEmailSender(env, schedule.owner_email, branding.agencyName);
  const brand = clientEmailBrand(branding, sender);
  const locale = await clientLocaleFor(env, schedule.owner_email, host);
  const aiVisibility = await aiVisibilityForReport(env, schedule.owner_email, host);
  const reviewThemes = await latestReviewThemes(env, schedule.owner_email, host);
  const aiTraffic = await aiTrafficForReport(env, schedule.owner_email, host, report);
  return { share, missingData, sender, brand, locale, aiVisibility, reviewThemes, aiTraffic };
}

/** @param {{ clientName: string, host: string, failed: string[], shareUrl: string, appOrigin: string, early?: boolean, look?: string }} input */
export function clientReportFailedMessage({
  clientName,
  host,
  failed,
  shareUrl,
  appOrigin,
  early = false,
  look = EMAIL_LOOK
}) {
  const who = clientName || host;
  const subject = `Your report for ${who} didn’t reach ${failed.length === 1 ? failed[0] : `${failed.length} people`}`;
  const lead = early
    ? `Something went wrong while we prepared this week’s report email, so it didn’t go to ${failed.join(", ")}.`
    : `We tried three times to email this week’s report and couldn’t send it to ${failed.join(", ")}.`;
  const next = early
    ? "Open the report and press Send to clients to try again."
    : "Send them the report link yourself, and check the address on the Clients page.";
  const html = [
    emailEyebrow("Client report not sent", "bad", { look }),
    emailHeading(subject, { look }),
    emailText(lead, { look }),
    emailText(next, { look }),
    emailButton(shareUrl, early ? "Open the report" : "Open the report link", undefined, { look }),
    emailFootnote(
      `You get this when a scheduled client report email fails. Manage clients at ${appOrigin}/beta/agency.`,
      { look }
    )
  ].join("");
  const text = [subject, "", lead, "", next, "", `Report link: ${shareUrl}`].join("\n");
  return { subject, html, text, preheader: lead, tag: "client-report-failed" };
}

/** @param {Env} env @param {{ schedule: ClientSchedule, report: ClientReport, failed: string[], shareUrl: string, appOrigin: string, early?: boolean }} input */
async function tellAgencyReportFailed(env, { schedule, report, failed, shareUrl, appOrigin, early = false }) {
  const message = clientReportFailedMessage({
    clientName: schedule.client_name || "",
    host: schedule.target_host || safeHostname(report.url || ""),
    failed,
    shareUrl,
    appOrigin,
    early
  });
  await sendWorkerEmail(env, { to: schedule.owner_email, ...message });
}

/** @param {Env} env @param {unknown} token */
export async function scheduleForClientToken(env, token) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(String(token || ""))) return null;
  /** @type {ClientSchedule | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT s.* FROM client_report_tokens t JOIN audit_schedules s ON s.id = t.schedule_id WHERE t.token = ? LIMIT 1`
  )
    .bind(token)
    .first();
  if (!row) return null;
  const recipient = activeRecipients(row).find((item) => item.token === token);
  return recipient ? { schedule: row, recipient } : null;
}

/** @param {Env} env @param {{ id?: unknown, owner_email?: unknown }} schedule @param {ClientRecipient[]} recipients @param {string} [now] */
export function clientTokenStatements(env, schedule, recipients, now = new Date().toISOString()) {
  const db = env.WAITLIST_DB;
  return [
    db.prepare(`DELETE FROM client_report_tokens WHERE schedule_id = ?`).bind(schedule.id),
    ...recipients
      .filter((item) => !item.unsubscribedAt)
      .map((item) =>
        db
          .prepare(
            `INSERT OR REPLACE INTO client_report_tokens (token, schedule_id, owner_email, email, created_at) VALUES
              (?, ?, ?, ?, ?)`
          )
          .bind(item.token, schedule.id, schedule.owner_email, item.email, now)
      )
  ];
}

/** @param {Env} env @param {ClientColumns & { id?: unknown, owner_email?: unknown, target_host?: unknown }} schedule @param {unknown} token */
export async function removeClientRecipient(env, schedule, token) {
  const now = new Date().toISOString();
  const recipient = clientRecipients(schedule).find((item) => item.token === token);
  const updated = clientRecipients(schedule).map((item) =>
    item.token === token && !item.unsubscribedAt ? { ...item, unsubscribedAt: now } : item
  );
  await env.WAITLIST_DB.batch([
    env.WAITLIST_DB.prepare(`UPDATE audit_schedules SET client_emails_json = ?, updated_at = ? WHERE id = ?`).bind(
      JSON.stringify(updated),
      now,
      schedule.id
    ),
    ...(recipient
      ? [
          env.WAITLIST_DB.prepare(
            `INSERT OR IGNORE INTO client_report_suppressions (owner_email, email, host, created_at) VALUES (?, ?, ?, ?)`
          ).bind(schedule.owner_email, recipient.email, schedule.target_host || "", now)
        ]
      : []),
    ...clientTokenStatements(env, schedule, updated, now)
  ]);
}
