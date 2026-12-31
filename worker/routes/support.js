import { SUPPORT_ANSWERS } from "../../shared/support-answers.js";
import { SUPPORT_REPLY_PROMISE } from "../../shared/support-promise.js";
import { buildOpsAlertEmail } from "../../shared/fulfillment.js";
import { median, percent } from "../../shared/support-metrics.js";
import { emailDetails, emailEyebrow, emailText } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { adminAccessStatus, adminDeniedJson, betaAccessStatus, logAdminAction } from "../lib/auth.js";
import { countRows } from "../lib/db.js";
import { SUPPORT_EMAIL } from "../lib/email.js";
import { sendOnce } from "../lib/once-email.js";
import { sendPushAlert } from "../lib/push-alerts.js";
import { json, jsonNoStore, secureHeaders } from "../lib/http.js";
import { checkQuotaSet, randomToken, requestNetworkHash } from "../lib/security.js";
import { cleanText, dayWindow, hourWindow, normalizeEmail, randomHex } from "../lib/text.js";
import { body, number, optionalEmail, parseJsonBody, text, z } from "../lib/validation.js";
import { publicProductPageHtml } from "./pages.js";
import { referralsOn } from "../lib/referrals.js";
import { paidPlanName } from "../lib/offers.js";

const MESSAGES_PER_HOUR = 5;
const EMAILED_MESSAGES_PER_DAY = 200;
export const MIN_SUBMIT_MS = 1500;
export const TOO_QUICK = "That was quick. Check your message, then press Send again.";

/** @param {unknown} input */
export function cleanMessageText(input, maxLength = 4000) {
  return String(input ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLength);
}

const SupportMessageBody = body({
  email: optionalEmail(),
  message: z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value) => cleanMessageText(value)),
  pagePath: text(300),
  company: text(200),
  timeToSubmitMs: number(),
  chatSession: text(64)
});

const SESSION_PATTERN = /^[a-f0-9-]{36}$/;
const ANSWER_IDS = new Set(SUPPORT_ANSWERS.map((entry) => entry.id));
const AnswersShownBody = body({ session: text(64), ids: z.array(z.string().max(40)).max(10).default([]) });
const TicketUpdateBody = body({
  action: z.enum(["replied", "close", "reopen"], { error: "Choose replied, close or reopen." })
});
const DAY_MS = 86_400_000;

/** @typedef {{ id: string, email: string, owner_email: string | null, message: string, created_at: string, replied_at: string | null, page_path: string, status: string, closed_at: string | null, csat_answer: string | null }} TicketRow A support_messages row */

/** @param {Request} request */
export function getSupportAnswers(request, env = {}) {
  const features = { referrals: referralsOn(env) };
  const answers = SUPPORT_ANSWERS.map(({ whenOff, ...entry }) =>
    whenOff && !features[/** @type {keyof typeof features} */ (whenOff.feature)]
      ? { ...entry, answer: whenOff.answer }
      : entry
  );
  const response = json({ ok: true, answers, replyPromise: SUPPORT_REPLY_PROMISE.general });
  response.headers.set("cache-control", "public, max-age=3600");
  return response;
}

/** @param {{ message: string, context: string[] }} input */
export function buildSupportChatEmail({ message, context }) {
  return {
    text: `${message}\n\n${context.join("\n")}`,
    html: [
      emailEyebrow("Support chat"),
      emailText(escapeHtml(message).replaceAll("\n", "<br />"), { html: true }),
      emailDetails(
        context.map((/** @type {string} */ line) => {
          const [label, ...rest] = line.split(": ");
          return rest.length ? [label, rest.join(": ")] : ["Account", line];
        })
      )
    ].join(""),
    preheader: cleanText(message, 120)
  };
}

/** @param {Request} request
 * @param {Env} env */
export async function postSupportMessage(request, env) {
  const parsed = await parseJsonBody(request, SupportMessageBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const input = parsed.data;
  if (input.company) return jsonNoStore({ ok: true });
  if (!(/** @type {number} */ (input.timeToSubmitMs) >= MIN_SUBMIT_MS))
    return jsonNoStore({ error: TOO_QUICK, code: "too_quick" }, 400);
  const saved = await saveSupportMessage(request, env, input);
  return saved.ok ? jsonNoStore({ ok: true, replyTo: saved.replyTo }) : jsonNoStore(saved.body, saved.status);
}

/** @param {Request} request
 * @param {Env} env
 * @param {{ email: unknown, message: string, pagePath?: string, chatSession?: string, subject?: string }} input2 */
export async function saveSupportMessage(
  request,
  env,
  { email, message, pagePath = "", chatSession = "", subject = "" }
) {
  const access = await betaAccessStatus(request, env).catch(() => ({ ok: false }));
  const from = normalizeEmail(email) || (access.ok ? normalizeEmail(access.userEmail || access.ownerEmail) : "");
  if (!from) return { ok: false, status: 400, body: { error: "Enter your email so we can reply.", field: "email" } };
  if (message.length < 2)
    return { ok: false, status: 400, body: { error: "Write a message first.", field: "message" } };
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `support:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: MESSAGES_PER_HOUR,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: `Too many messages from this network. Email ${SUPPORT_EMAIL} instead.`
    }
  ]);
  if (!quota.ok) return { ok: false, status: 429, body: { error: quota.error, resetAt: quota.resetAt } };
  const ownerEmail = access.ok ? access.ownerEmail : null;
  const cleanPath = cleanText(pagePath || "", 300);
  const now = new Date().toISOString();
  const messageId = randomToken();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO support_messages (id, email, message, page_path, owner_email, created_at, chat_session)
      VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(messageId, from, message, cleanPath, ownerEmail, now, SESSION_PATTERN.test(chatSession) ? chatSession : null)
    .run();
  if (!(await withinDailyEmailCap(request, env))) return { ok: true, replyTo: from };
  if (env.EMAIL) {
    const plan = ownerEmail ? await paidPlanName(env, ownerEmail) : "";
    const context = [
      `From: ${from}`,
      ownerEmail ? `Signed in as: ${ownerEmail}` : "Not signed in",
      `Plan: ${plan || "Free"}`,
      `Page: ${cleanPath || "/"}`
    ];
    const baseSubject = subject || `Chat: ${cleanText(message, 60)}`;
    await sendOnce(env, {
      key: `support:${messageId}`,
      ownerEmail: ownerEmail || from,
      message: {
        to: SUPPORT_EMAIL,
        replyTo: from,
        subject: plan ? `[${plan}] ${baseSubject}` : baseSubject,
        ...buildSupportChatEmail({ message, context }),
        tag: "support-chat"
      }
    }).catch((error) => console.error("Support chat email failed", error?.message || "unknown"));
  }
  return { ok: true, replyTo: from };
}

/** @param {Request} request
 * @param {Env} env */
async function withinDailyEmailCap(request, env) {
  const day = dayWindow(new Date());
  const daily = await checkQuotaSet(env, [
    {
      bucket: `support:all-day:${day.key}`,
      limit: EMAILED_MESSAGES_PER_DAY,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Daily support email cap reached."
    }
  ]);
  if (daily.ok) return true;
  const firstOver = await checkQuotaSet(env, [
    {
      bucket: `support:flood-alert:${day.key}`,
      limit: 1,
      windowStart: day.key,
      resetAt: day.resetAt,
      error: "Flood alert already sent today."
    }
  ]);
  if (firstOver.ok) await alertSupportFlood(env, new URL(request.url).origin, day.key);
  return false;
}

/** @param {Env} env
 * @param {string} appOrigin
 * @param {string} dayKey */
async function alertSupportFlood(env, appOrigin, dayKey) {
  const line = `Support chat flood: more than ${EMAILED_MESSAGES_PER_DAY} messages on ${dayKey}. New messages are saved in the admin queue without an email until 00:00 UTC.`;
  console.error(line);
  const email = buildOpsAlertEmail({ appOrigin, line });
  await sendPushAlert(env, email.subject).catch(() => 0);
  if (!env.EMAIL) return;
  await sendOnce(env, {
    key: `support-flood:${dayKey}`,
    message: { to: SUPPORT_EMAIL, ...email, tag: "ops-alert" }
  }).catch((error) => console.error("Support flood alert email failed", error?.message || "unknown"));
}

/** @param {Request} request
 * @param {Env} env */
export async function postAnswersShown(request, env) {
  const parsed = await parseJsonBody(request, AnswersShownBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const { session, ids } = parsed.data;
  const known = [...new Set(ids)].filter((id) => ANSWER_IDS.has(id));
  if (!SESSION_PATTERN.test(session) || !known.length) return jsonNoStore({ ok: true });
  const hour = hourWindow(new Date());
  const quota = await checkQuotaSet(env, [
    {
      bucket: `support-answers:ip:${hour.key}:${await requestNetworkHash(request, env)}`,
      limit: 60,
      windowStart: hour.key,
      resetAt: hour.resetAt,
      error: "Too many requests."
    }
  ]);
  if (!quota.ok) return jsonNoStore({ ok: true });
  const now = new Date().toISOString();
  await env.WAITLIST_DB.batch(
    known.map((id) =>
      env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO support_answer_views (session_id, answer_id, created_at) VALUES (?, ?, ?)`
      ).bind(session, id, now)
    )
  );
  return jsonNoStore({ ok: true });
}

/** @description Paid customers are promised a reply the same business day, so their open messages count as late after SUPPORT_REPLY_PROMISE.paidFirstReplyHours, well before the 24-hour line for everyone else. */
/** @param {Env} env @param {Date} now @returns {Promise<number>} */
async function paidMessagesWaiting(env, now) {
  const cutoff = new Date(now.getTime() - SUPPORT_REPLY_PROMISE.paidFirstReplyHours * 3_600_000).toISOString();
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT owner_email FROM support_messages
      WHERE status = 'open' AND replied_at IS NULL AND owner_email IS NOT NULL AND created_at < ? LIMIT 50`
  )
    .bind(cutoff)
    .all();
  const owners = (rows.results || []).map((row) => String(row.owner_email));
  const paid = [];
  for (const owner of owners) if (await paidPlanName(env, owner)) paid.push(owner);
  if (!paid.length) return 0;
  return countRows(
    env,
    "support_messages",
    `status = 'open' AND replied_at IS NULL AND created_at < ? AND owner_email IN (${paid.map(() => "?").join(", ")})`,
    [cutoff, ...paid]
  );
}

/** @param {Env} env */
export async function supportStats(env, now = new Date()) {
  const since = new Date(now.getTime() - 30 * DAY_MS).toISOString();
  const [waitingOverDay, paidWaiting, replies, csat, deflection] = await Promise.all([
    countRows(env, "support_messages", "status = 'open' AND replied_at IS NULL AND created_at < ?", [
      new Date(now.getTime() - SUPPORT_REPLY_PROMISE.firstReplyHours * 3_600_000).toISOString()
    ]),
    paidMessagesWaiting(env, now),
    env.WAITLIST_DB.prepare(
      `SELECT created_at, replied_at FROM support_messages WHERE replied_at IS NOT NULL AND created_at >= ? LIMIT 1000`
    )
      .bind(since)
      .all(),
    env.WAITLIST_DB.prepare(
      `SELECT SUM(csat_answer = 'yes') AS yes, COUNT(*) AS answered FROM support_messages
        WHERE csat_answer IS NOT NULL AND csat_answered_at >= ?`
    )
      .bind(since)
      .first(),
    env.WAITLIST_DB.prepare(
      `SELECT COUNT(DISTINCT v.session_id) AS sessions,
         COUNT(DISTINCT CASE WHEN m.id IS NOT NULL THEN v.session_id END) AS messaged
        FROM support_answer_views v LEFT JOIN support_messages m ON m.chat_session = v.session_id
        WHERE v.created_at >= ?`
    )
      .bind(since)
      .first()
  ]);
  const hours = (replies.results || [])
    .map(
      (row) =>
        (Date.parse(/** @type {string} */ (row.replied_at)) - Date.parse(/** @type {string} */ (row.created_at))) /
        3_600_000
    )
    .filter((value) => value >= 0);
  const firstReply = median(hours);
  const sessions = Number(deflection?.sessions || 0);
  const deflected = sessions - Number(deflection?.messaged || 0);
  const answered = Number(csat?.answered || 0);
  const yes = Number(csat?.yes || 0);
  return {
    waitingOverDay,
    paidWaiting,
    medianFirstReplyHours: firstReply === null ? null : Math.round(firstReply * 10) / 10,
    replied: hours.length,
    csat: { yes, answered, pct: percent(yes, answered) },
    deflection: { sessions, deflected, pct: percent(deflected, sessions) }
  };
}

/** @param {TicketRow} row
 * @param {number} now */
const ticketResponse = (row, now) => ({
  id: row.id,
  email: row.email,
  ownerEmail: row.owner_email || "",
  message: row.message,
  pagePath: row.page_path,
  status: row.status,
  createdAt: row.created_at,
  repliedAt: row.replied_at || "",
  closedAt: row.closed_at || "",
  ageHours: Math.max(0, Math.round((now - Date.parse(row.created_at)) / 3_600_000)),
  csatAnswer: row.csat_answer || ""
});

/** @param {Request} request
 * @param {Env} env */
export async function listSupportTickets(request, env) {
  const admin = await adminAccessStatus(request, env, "view-support");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-support", true, admin.actorEmail);
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, email, owner_email, message, page_path, status, created_at, replied_at, closed_at, csat_answer
      FROM support_messages
      ORDER BY CASE status WHEN 'open' THEN 0 WHEN 'waiting' THEN 1 ELSE 2 END, created_at ASC LIMIT 200`
  ).all();
  const now = Date.now();
  return jsonNoStore({
    ok: true,
    tickets: /** @type {TicketRow[]} */ (results).map((row) => ticketResponse(row, now)),
    stats: await supportStats(env)
  });
}

const TICKET_UPDATES = {
  replied: `UPDATE support_messages SET status = 'waiting', replied_at = COALESCE(replied_at, ?1) WHERE id = ?2`,
  close: `UPDATE support_messages SET status = 'closed', closed_at = ?1,
    csat_token = CASE WHEN replied_at IS NOT NULL THEN COALESCE(csat_token, ?3) ELSE csat_token END WHERE id = ?2`,
  reopen: `UPDATE support_messages SET status = 'open', closed_at = NULL WHERE id = ?`
};

/** @param {Request} request
 * @param {Env} env
 * @param {Record<string, string>} params */
export async function updateSupportTicket(request, env, params) {
  const admin = await adminAccessStatus(request, env, "update-support");
  if (!admin.ok) return adminDeniedJson(admin);
  const parsed = await parseJsonBody(request, TicketUpdateBody);
  if (parsed.error) return jsonNoStore(parsed.error, 400);
  const id = String(params?.id || "");
  const { action } = parsed.data;
  const statement = env.WAITLIST_DB.prepare(TICKET_UPDATES[action]);
  const now = new Date().toISOString();
  const result = await (
    action === "close"
      ? statement.bind(now, id, randomHex(24))
      : action === "replied"
        ? statement.bind(now, id)
        : statement.bind(id)
  ).run();
  await logAdminAction(request, env, `support-${action}`, Boolean(result.meta.changes), admin.actorEmail, id);
  if (!result.meta.changes) return jsonNoStore({ error: "That message no longer exists." }, 404);
  return jsonNoStore({ ok: true });
}

/** @param {string} origin
 * @param {{ heading: string, lead: string, body?: string, status?: number }} input1 */
function csatPage(origin, { heading, lead, body = "", status = 200 }) {
  return new Response(
    publicProductPageHtml({
      origin,
      path: "/support",
      title: "Support",
      description: "Tell us whether our reply solved it.",
      eyebrow: "Support",
      heading,
      lead,
      body,
      extraStyle: `
      .csat-actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 40px; }`
    }),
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

/** @param {Env} env
 * @param {string | null | undefined} token */
async function csatRow(env, token) {
  if (!/^[a-f0-9]{48}$/.test(token || "")) return null;
  return env.WAITLIST_DB.prepare(`SELECT id, csat_answer FROM support_messages WHERE csat_token = ?`)
    .bind(token)
    .first();
}

/** @param {string} origin */
const csatGone = (origin) =>
  csatPage(origin, {
    heading: "This link doesn’t work.",
    lead: "It may have been copied incompletely. Reply to our email or write to support@seofixkit.com instead.",
    status: 404
  });

/** @param {string} action
 * @param {string | null | undefined} answer */
function csatForm(action, answer) {
  /** @param {string} value
   * @param {string} label */
  const button = (value, label) =>
    `<button class="btn ${value === answer ? "btn-primary" : "btn-secondary"}" type="submit" name="answer" value="${value}">${label}</button>`;
  return `
      <form class="csat-actions" id="csat-form" method="post" action="${escapeHtml(action)}">
        ${button("yes", "Yes, it’s solved")}${button("no", "No, not yet")}
      </form>`;
}

/** @param {Request} request
 * @param {Env} env */
export async function showSupportCsat(request, env) {
  const url = new URL(request.url);
  const row = await csatRow(env, url.pathname.split("/").pop());
  if (!row) return csatGone(url.origin);
  const tapped = url.searchParams.get("answer");
  const answer = tapped === "yes" || tapped === "no" ? tapped : "";
  return csatPage(url.origin, {
    heading: "Did our reply solve it?",
    lead:
      answer && !row.csat_answer
        ? "Tap your answer below to send it. No sign-in needed."
        : "One tap tells us. No sign-in needed.",
    body: csatForm(url.pathname, answer || /** @type {string | null} */ (row.csat_answer) || "")
  });
}

/** @param {Request} request
 * @param {Env} env */
export async function saveSupportCsat(request, env) {
  const url = new URL(request.url);
  const row = await csatRow(env, url.pathname.split("/").pop());
  if (!row) return csatGone(url.origin);
  const form = await request.formData().catch(() => null);
  const answer = String(form?.get("answer") || "");
  if (answer !== "yes" && answer !== "no") return showSupportCsat(request, env);
  await env.WAITLIST_DB.prepare(
    `UPDATE support_messages SET csat_answer = ?1, csat_answered_at = ?2,
      status = CASE WHEN ?1 = 'no' THEN 'open' ELSE status END,
      closed_at = CASE WHEN ?1 = 'no' THEN NULL ELSE closed_at END
      WHERE id = ?3`
  )
    .bind(answer, new Date().toISOString(), row.id)
    .run();
  return answer === "yes"
    ? csatPage(url.origin, {
        heading: "Glad that’s sorted.",
        lead: "Thanks for letting us know. If anything else comes up, the chat and support@seofixkit.com are always open."
      })
    : csatPage(url.origin, {
        heading: "Sorry. We’ll pick it back up.",
        lead: `Your message is open again and a person will follow up by email. ${SUPPORT_REPLY_PROMISE.general} Replying to our email with more detail helps.`
      });
}
