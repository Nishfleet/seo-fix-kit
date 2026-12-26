import { EMAIL_PROVIDER, shouldSkipOwnedInternalEmail } from "../../lib/email.js";
import { contentKey, sendOnce } from "../../lib/once-email.js";
import { OFFER_KEYS } from "../../../shared/offers.js";
import {
  adminNotificationEmail,
  buildBillingAlertEmail,
  buildPaymentNotificationEmail,
  buildStatusNotificationEmail,
  isEmailConfigured
} from "../../../shared/fulfillment.js";
import { cleanText, isDeletedAccountEmail, normalizeEmail, parseJson } from "../../lib/text.js";
import { dictionaryFor, localizeEmail, same } from "../../lib/email-language.js";
import { reportJsonForRow } from "../../lib/report-data.js";
import { workspaceSettings } from "../../lib/workspace-settings.js";

/** @typedef {import("./catalog.js").FixRequestRecord} FixRequestRecord */
/** @typedef {{ recipientType: string, status: string, error?: string, reason?: string, providerMessageId?: string }} SendOutcome */
/** @typedef {{ type: string, email: string }} Recipient */
/** @typedef {(t: (text: string) => string) => any} EmailBuilder Builds one email in the recipient's language; the shared builders return loose email objects */
/** @typedef {{ id: string, owner_email: string, target_host?: string | null }} AlertFixRequest The fix request parts a billing alert names */

/** @param {Env} env
 * @param {{ reason: string, fixRequest?: AlertFixRequest | null, ownerEmail?: string, detail?: Record<string, unknown> | null, eventType: string, webhookId: string, advice?: string }} alert */
export async function notifyAdminBillingAlert(
  env,
  {
    reason,
    fixRequest = null,
    ownerEmail = "",
    detail = {},
    eventType,
    webhookId,
    advice = "The webhook is marked error in the admin dashboard. Check Dodo and refund, cancel or reconcile by hand."
  }
) {
  const recipientEmail = adminNotificationEmail(env);
  const fixRequestId = fixRequest?.id || "";
  const event = `billing_alert_${cleanText(reason, 60)}`;
  /** @param {string} status @param {string} [error] @param {string} [providerMessageId] */
  const log = async (status, error = "", providerMessageId = "") => {
    if (!fixRequestId) return;
    await logFixRequestNotification(env, {
      fixRequestId,
      event,
      recipientType: "admin",
      recipientEmail,
      status,
      provider: EMAIL_PROVIDER,
      providerMessageId,
      error
    }).catch(() => {});
  };
  if (!recipientEmail) return log("skipped", "missing_recipient");
  if (!isEmailConfigured(env)) return log("skipped", "missing_email_config");
  const owner = fixRequest?.owner_email || ownerEmail || "";
  const target = fixRequest?.target_host || "";
  const lines = [
    `Billing alert: ${reason}`,
    "",
    eventType === "account recovery" ? `Recovery: ${webhookId}` : `Dodo event: ${eventType} (webhook ${webhookId})`,
    owner ? `Customer: ${owner}` : "",
    target ? `Site: ${target}` : "",
    fixRequestId ? `Fix request: ${fixRequestId}` : "",
    ...Object.entries(detail || {}).map(([key, value]) => `${key}: ${value ?? ""}`),
    "",
    advice
  ].filter((line, index, all) => line || all[index - 1]);
  const text = lines.join("\n");
  try {
    const subject = `Billing alert: ${reason}${target ? ` for ${target}` : ""}`;
    const outcome = await sendOnce(env, {
      key: `billing:${await contentKey(`${recipientEmail}\n${subject}\n${text}`)}`,
      ownerEmail: owner,
      message: { to: recipientEmail, subject, ...buildBillingAlertEmail({ text }), tag: "billing-alert" }
    });
    if (outcome.status === "sent") await log("sent", "", outcome.messageId);
    else if (outcome.status !== "duplicate") await log(outcome.status === "queued" ? "queued" : "error", outcome.error);
  } catch (error) {
    await log(
      "error",
      String(/** @type {Error | undefined} */ (error)?.message || "Email send failed.").slice(0, 1000)
    );
  }
}

/** @param {Env} env @param {FixRequestRecord} fixRequest @param {Record<string, unknown>} payment the normalized payment the email shows
 * @param {{ offerKey?: string }} [options] */
export async function notifyPaymentSucceeded(env, fixRequest, payment, options = {}) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const report = await reportForNotification(env, fixRequest.report_id);
  const offerKey = options.offerKey || OFFER_KEYS.FIX_PACK;
  const recipients = fixRequestNotificationRecipients(env, fixRequest);
  /** @type {SendOutcome[]} */
  const results = [];

  for (const recipient of recipients) {
    results.push(
      await sendFixRequestEmail({
        env,
        fixRequest,
        event: "payment_succeeded",
        tag: offerKey === OFFER_KEYS.REPAIR_SPRINT ? "repair-sprint-payment" : "fix-pack-payment",
        recipientType: recipient.type,
        recipientEmail: recipient.email,
        buildEmail: (/** @type {(text: string) => string} */ t) =>
          buildPaymentNotificationEmail({
            appOrigin,
            fixRequest,
            report,
            payment,
            offerKey,
            recipientType: recipient.type,
            t
          })
      })
    );
  }

  const now = new Date().toISOString();
  const errors = results
    .filter((result) => result.status !== "sent" && result.error)
    .map((result) => `${result.recipientType}:${result.error}`)
    .join("; ")
    .slice(0, 1000);
  await env.WAITLIST_DB.prepare(
    `UPDATE fix_requests
     SET last_notification_at = ?,
         notification_error = ?,
         updated_at = ?
     WHERE id = ?`
  )
    .bind(now, errors, now, fixRequest.id)
    .run();
}

/** @param {any} env
 * @param {string} recipientType
 * @param {string} recipientEmail
 * @param {(t: (text: string) => string) => any} build
 */
async function fixRequestEmailFor(env, recipientType, recipientEmail, build) {
  if (recipientType !== "owner") return build(same);
  const settings = await workspaceSettings(env, recipientEmail).catch(() => null);
  const language = settings?.language || "en";
  return localizeEmail(build, await dictionaryFor(env, language).catch(() => null), language, settings?.locale || "");
}

/** @param {{ env: Env, fixRequest: FixRequestRecord, event: string, tag: string, recipientType: string, recipientEmail: string, buildEmail: EmailBuilder }} input
 * @returns {Promise<SendOutcome>} */
async function sendFixRequestEmail({ env, fixRequest, event, tag, recipientType, recipientEmail, buildEmail }) {
  if (await hasSentFixRequestNotification(env, fixRequest.id, event, recipientType)) {
    return { recipientType, status: "duplicate" };
  }
  /** @param {string} status @param {Record<string, unknown>} [extra] */
  const log = (status, extra = {}) =>
    logFixRequestNotification(env, {
      fixRequestId: fixRequest.id,
      event,
      recipientType,
      recipientEmail: recipientEmail || "",
      status,
      provider: EMAIL_PROVIDER,
      ...extra
    });
  if (!recipientEmail) {
    await log("skipped", { error: "missing_recipient" });
    return { recipientType, status: "skipped", error: "missing_recipient" };
  }
  if (!isEmailConfigured(env)) {
    await log("skipped", { error: "missing_email_config" });
    return { recipientType, status: "skipped", error: "missing_email_config" };
  }
  const email = await fixRequestEmailFor(env, recipientType, recipientEmail, buildEmail);
  if (shouldSkipOwnedInternalEmail(env, { to: recipientEmail, tag })) {
    await log("skipped", { error: "owned_internal_email" });
    return { recipientType, status: "skipped", reason: "owned_internal_email" };
  }
  try {
    const outcome = await sendOnce(env, {
      key: `fix:${fixRequest.id}:${event}:${recipientType}`,
      ownerEmail: normalizeEmail(fixRequest.owner_email),
      log: { fixRequestId: fixRequest.id, event, recipientType },
      message: {
        to: recipientEmail,
        subject: email.subject,
        text: email.text,
        html: email.html,
        preheader: email.preheader,
        language: email.language,
        layoutText: email.layoutText,
        tag
      }
    });
    if (outcome.status === "duplicate") return { recipientType, status: "duplicate" };
    if (outcome.status === "sent") {
      await log("sent", { providerMessageId: outcome.messageId });
      return { recipientType, status: "sent", providerMessageId: outcome.messageId };
    }
    const status = outcome.status === "queued" ? "queued" : "error";
    await log(status, { error: outcome.error });
    return { recipientType, status, error: outcome.error };
  } catch (error) {
    const message = String(/** @type {Error | undefined} */ (error)?.message || "Email send failed.").slice(0, 1000);
    await log("error", { error: message });
    return { recipientType, status: "error", error: message };
  }
}

/** @param {Env} env @param {{ owner_email: string, is_test?: number | boolean | null }} fixRequest @returns {Recipient[]} */
export function fixRequestNotificationRecipients(env, fixRequest) {
  const ownerEmail = normalizeEmail(fixRequest.owner_email);
  /** @type {Recipient[]} */
  const recipients = [];
  if (ownerEmail && !isDeletedAccountEmail(ownerEmail)) recipients.push({ type: "owner", email: ownerEmail });
  if (Number(fixRequest.is_test || 0) === 1) return recipients;
  recipients.push({ type: "admin", email: adminNotificationEmail(env) });
  return recipients;
}

/** @param {Env} env @param {FixRequestRecord} fixRequest @param {string} status */
export async function notifyFixRequestStatus(env, fixRequest, status) {
  const appOrigin = String(env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com").replace(/\/+$/, "");
  const report = await reportForNotification(env, fixRequest.report_id);
  const event = status === "delivered" ? "delivery_ready" : "repair_started";
  const beforeAfter = parseJson(fixRequest.before_after_summary_json, null);
  const recipients = fixRequestNotificationRecipients(env, fixRequest);
  /** @type {SendOutcome[]} */
  const results = [];

  for (const recipient of recipients) {
    results.push(
      await sendFixRequestEmail({
        env,
        fixRequest,
        event,
        tag: event === "delivery_ready" ? "fix-pack-delivery" : "fix-pack-status",
        recipientType: recipient.type,
        recipientEmail: recipient.email,
        buildEmail: (/** @type {(text: string) => string} */ t) =>
          buildStatusNotificationEmail({
            appOrigin,
            fixRequest,
            report,
            status,
            beforeAfter,
            recipientType: recipient.type,
            t
          })
      })
    );
  }

  const now = new Date().toISOString();
  const errors = results
    .filter((result) => result.status !== "sent" && result.status !== "duplicate" && result.error)
    .map((result) => `${result.recipientType}:${result.error}`)
    .join("; ")
    .slice(0, 1000);
  if (status === "delivered") {
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET delivery_notified_at = COALESCE(delivery_notified_at, ?),
           delivery_notification_error = ?,
           last_notification_at = ?,
           notification_error = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(now, errors, now, errors, now, fixRequest.id)
      .run();
  } else {
    await env.WAITLIST_DB.prepare(
      `UPDATE fix_requests
       SET last_notification_at = ?,
           notification_error = ?,
           updated_at = ?
       WHERE id = ?`
    )
      .bind(now, errors, now, fixRequest.id)
      .run();
  }
}

/** @param {Env} env @param {string} fixRequestId @param {string} event @param {string} recipientType */
export async function hasSentFixRequestNotification(env, fixRequestId, event, recipientType) {
  /** @type {{ id: string } | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT id
     FROM fix_request_notifications
     WHERE fix_request_id = ? AND event = ? AND recipient_type = ?
       AND (status = 'sent' OR (status = 'skipped' AND error = 'owned_internal_email'))
     LIMIT 1`
  )
    .bind(fixRequestId, event, recipientType)
    .first();
  return Boolean(row?.id);
}

/** @param {Env} env
 * @param {{ fixRequestId: string, event: string, recipientType: string, recipientEmail: string, status: string, provider: string, providerMessageId?: string, error?: string }} entry */
export async function logFixRequestNotification(
  env,
  { fixRequestId, event, recipientType, recipientEmail, status, provider, providerMessageId = "", error = "" }
) {
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_request_notifications
      (id, fix_request_id, event, recipient_type, recipient_email, status, provider, provider_message_id, error, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      fixRequestId,
      event,
      recipientType,
      recipientEmail,
      status,
      provider,
      providerMessageId,
      error,
      new Date().toISOString()
    )
    .run();
}

/** @param {Env} env
 * @param {{ fixRequestId: string, event: string, actorType: string, actorEmail?: string, fromStatus?: string, toStatus?: string, reason?: string, detail?: unknown }} entry */
export async function logFixRequestEvent(
  env,
  { fixRequestId, event, actorType, actorEmail = "", fromStatus = "", toStatus = "", reason = "", detail = {} }
) {
  if (!fixRequestId) return;
  await env.WAITLIST_DB.prepare(
    `INSERT INTO fix_request_events
      (id, fix_request_id, event, actor_type, actor_email, from_status, to_status, reason, detail_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      fixRequestId,
      cleanText(event, 80),
      cleanText(actorType, 40),
      cleanText(actorEmail, 254),
      cleanText(fromStatus, 40),
      cleanText(toStatus, 40),
      cleanText(reason, 500),
      JSON.stringify(detail || {}).slice(0, 4000),
      new Date().toISOString()
    )
    .run();
}

/** @param {Env} env @param {string | null | undefined} reportId @returns {Promise<any>} the saved report JSON, parsed (loose: every email builder reads its own parts) */
export async function reportForNotification(env, reportId) {
  if (!reportId) return {};
  /** @type {{ report_json: string | null } | null} */
  const row = await env.WAITLIST_DB.prepare("SELECT report_json FROM audit_reports WHERE id = ? LIMIT 1")
    .bind(reportId)
    .first();
  return parseJson(row ? await reportJsonForRow(env, row) : "", {});
}
