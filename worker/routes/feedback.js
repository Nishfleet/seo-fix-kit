import { escapeHtml } from "../../shared/html.js";
import {
  CANCEL_REASON_CHOICES as CANCEL_REASONS,
  CANCEL_REASON_CATEGORY,
  cancelCategory
} from "../../shared/cancel-reasons.js";
import { isNudgeableEmail } from "../lib/activation-emails.js";
import { emailPreferencesFor } from "../lib/audit-emails.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { forgetApprovedQuotes } from "../lib/customer-quotes.js";
import { emailSender, sendWorkerEmail } from "../lib/email.js";
import { deliverOnce, deliveryReport, releaseExpiredEmailClaims } from "../lib/email-claims.js";
import { dictionaryFor, localizeEmail } from "../lib/email-language.js";
import { buildFeedbackAsk, FEEDBACK_ASK_KIND } from "../lib/feedback-emails.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { cleanText, randomHex } from "../lib/text.js";
import { publicAssetHead, siteFooter, siteHeader } from "./pages.js";
import { supportStats } from "./support.js";
import { workspaceSettings } from "../lib/workspace-settings.js";

/** @typedef {{ owner_email: string, target_host: string, first_score: number, latest_score: number }} FeedbackDueRow */

const ASK_KIND = FEEDBACK_ASK_KIND;
const MIN_GAIN = 5;
const RECENT_DAYS = 3;

async function dueFeedbackAsks(/** @type {Env} */ env, /** @type {Date} */ now) {
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT * FROM (
       SELECT r.owner_email, r.target_host,
         (SELECT score FROM audit_reports a WHERE a.owner_email = r.owner_email AND a.target_host = r.target_host
           AND a.score IS NOT NULL AND a.served_error IS NULL ORDER BY a.created_at ASC LIMIT 1) AS first_score,
         (SELECT score FROM audit_reports a WHERE a.owner_email = r.owner_email AND a.target_host = r.target_host
           AND a.score IS NOT NULL AND a.served_error IS NULL ORDER BY a.created_at DESC LIMIT 1) AS latest_score
       FROM audit_reports r
       WHERE r.created_at >= ? AND r.owner_email IS NOT NULL AND r.owner_email <> '' AND r.target_host IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM lifecycle_emails_held l WHERE l.owner_email = r.owner_email AND l.kind = ?)
       GROUP BY r.owner_email, r.target_host
     ) g
     WHERE g.latest_score - g.first_score >= ?
     ORDER BY g.owner_email, g.target_host LIMIT 50`
  )
    .bind(since, ASK_KIND, MIN_GAIN)
    .all();
  const seen = new Set();
  return /** @type {FeedbackDueRow[]} */ (results).filter((row) => {
    if (seen.has(row.owner_email) || !isNudgeableEmail(row.owner_email)) return false;
    if (!(Number(row.latest_score) - Number(row.first_score) >= MIN_GAIN)) return false;
    seen.add(row.owner_email);
    return true;
  });
}

async function sendFeedbackAsks(
  /** @type {Env} */ env,
  { now = new Date(), appOrigin = "https://seofixkit.com" } = {}
) {
  const dictionaries = new Map();
  if (!env.EMAIL || !emailSender(env)) return [];
  const report = deliveryReport("Feedback asks");
  await releaseExpiredEmailClaims(env.WAITLIST_DB, now);
  for (const row of await dueFeedbackAsks(env, now)) {
    try {
      const result = await deliverOnce(env.WAITLIST_DB, {
        ownerEmail: row.owner_email,
        kind: ASK_KIND,
        now,
        send: async () => {
          const preferences = await emailPreferencesFor(env, row.owner_email);
          if (!preferences) return { skipped: "no-address" };
          if (!preferences.marketingEmails) return { skipped: "unsubscribed" };
          const token = await feedbackTokenFor(env, row, now);
          const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}/marketing`;
          const { language: chosen, locale } = await workspaceSettings(env, preferences.ownerEmail);
          const language = chosen || "en";
          const message = await localizeEmail(
            (t) =>
              buildFeedbackAsk({
                appOrigin,
                host: row.target_host,
                firstScore: row.first_score,
                latestScore: row.latest_score,
                token,
                unsubscribeUrl,
                t
              }),
            await dictionaryFor(env, language, dictionaries),
            language,
            locale
          );
          await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
        }
      });
      report.record(row.owner_email, result);
    } catch (error) {
      report.jobFailed(row.owner_email, error);
    }
  }
  report.throwIfFailed();
  return report.sent;
}

/** @description The feedback page token for this ask. A retried send reuses the token its first attempt stored, so the owner never holds a link to a page that was replaced.
 * @param {any} env
 * @param {{ owner_email: string, target_host: string, first_score: number, latest_score: number }} row
 * @param {Date} now
 */
async function feedbackTokenFor(env, row, now) {
  const existing = await env.WAITLIST_DB.prepare(
    `SELECT token FROM customer_feedback WHERE owner_email = ? AND target_host = ? AND answered_at IS NULL
      ORDER BY asked_at DESC LIMIT 1`
  )
    .bind(row.owner_email, row.target_host)
    .first();
  if (existing?.token) return existing.token;
  const token = randomHex(24);
  await env.WAITLIST_DB.prepare(
    `INSERT INTO customer_feedback (token, owner_email, target_host, first_score, latest_score, asked_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
    .bind(token, row.owner_email, row.target_host, row.first_score, row.latest_score, now.toISOString())
    .run();
  return token;
}

const page = (
  /** @type {string} */ origin,
  /** @type {{ title: string, body: string, status?: number }} */ { title, body, status = 200 }
) =>
  new Response(
    `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} - SEO Fix Kit</title>
    <meta name="robots" content="noindex, nofollow" />${publicAssetHead(origin, { rum: false })}
    <style>
      main { margin: 0 auto; max-width: 620px; min-width: 0; padding: clamp(40px, 7vw, 88px) 22px 72px; }
      h1 { font-size: clamp(28px, 5vw, 38px); line-height: var(--leading-heading); margin: 0 0 12px; overflow-wrap: break-word; }
      p, legend, label { color: var(--ink-soft); font-size: 17px; line-height: 1.6; }
      fieldset { border: 0; margin: 0 0 24px; padding: 0; }
      .scale { display: flex; flex-wrap: wrap; gap: 6px; }
      .scale label { align-items: center; border: 1px solid var(--line); border-radius: 8px; cursor: pointer; display: inline-flex; justify-content: center; min-height: 44px; min-width: 44px; }
      .scale input { position: absolute; opacity: 0; }
      .scale input:checked + span { font-weight: 700; color: var(--ink); }
      .scale label:has(input:checked) { border-color: var(--ink); }
      .scale input:focus-visible + span { outline: 2px solid var(--ink); outline-offset: 4px; }
      textarea, input[type="text"] { border: 1px solid var(--line); border-radius: 8px; font: inherit; font-size: 16px; padding: 10px 12px; width: 100%; }
      textarea { min-height: 120px; }
      .check { display: flex; gap: 10px; align-items: flex-start; margin: 16px 0; }
      .check input { margin-top: 6px; }
    </style>
  </head>
  <body data-site-header>
    ${siteHeader(origin)}
    <main class="hero-light" id="main">
      <h1>${escapeHtml(title)}</h1>
      ${body}
    </main>
    ${siteFooter(origin)}
  </body>
</html>`,
    {
      status,
      headers: secureHeaders({
        "cache-control": "no-store",
        "content-type": "text/html; charset=utf-8",
        "x-robots-tag": "noindex, nofollow"
      })
    }
  );

async function feedbackRow(/** @type {Env} */ env, /** @type {string | undefined} */ token) {
  if (!/^[a-f0-9]{48}$/.test(token || "")) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM customer_feedback WHERE token = ?`).bind(token).first();
}

const gone = (/** @type {string} */ origin) =>
  page(origin, {
    title: "This link doesn't work",
    body: `<p>It may have been copied incompletely. You can always email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> (support@seofixkit.com) instead.</p>`,
    status: 404
  });

const thanks = (/** @type {string} */ origin) =>
  page(origin, {
    title: "Thank you",
    body: `<p>That really helps. If you said yes to a quote, I'll check the wording with you before it goes anywhere.</p><p><a class="btn btn-secondary" href="${origin}/beta">Back to your dashboard</a></p>`
  });

async function showFeedback(/** @type {Request} */ request, /** @type {Env} */ env) {
  const url = new URL(request.url);
  const row = await feedbackRow(env, url.pathname.split("/").pop());
  if (!row) return gone(url.origin);
  if (row.answered_at) return thanks(url.origin);
  const scale = Array.from(
    { length: 11 },
    (_, n) => `<label><input type="radio" name="score" value="${n}" required /><span>${n}</span></label>`
  ).join("");
  return page(url.origin, {
    title: "How did it go?",
    body: `<p>${escapeHtml(row.target_host)} went from ${Number(row.first_score)} to ${Number(row.latest_score)}.</p>
      <form method="post" action="${escapeHtml(url.pathname)}">
        <fieldset><legend>How likely are you to recommend SEO Fix Kit to a friend? (0 is not at all, 10 is definitely)</legend><div class="scale">${scale}</div></fieldset>
        <label for="quote">What changed for you, in a sentence or two?</label>
        <textarea id="quote" name="quote" maxlength="600"></textarea>
        <div class="check"><input type="checkbox" id="publish" name="publish" value="yes" /><label for="publish">You can quote this on seofixkit.com. I'll check the wording with you first.</label></div>
        <label for="name">Name and role to show with the quote (optional)</label>
        <input type="text" id="name" name="name" maxlength="120" placeholder="Priya Shah, founder of acme.dev" />
        <p><button class="btn btn-primary" type="submit">Send</button></p>
      </form>`
  });
}

async function saveFeedback(/** @type {Request} */ request, /** @type {Env} */ env) {
  const url = new URL(request.url);
  const row = await feedbackRow(env, url.pathname.split("/").pop());
  if (!row) return gone(url.origin);
  if (row.answered_at) return thanks(url.origin);
  const form = await request.formData().catch(() => null);
  const given = String(form?.get("score") ?? "").trim();
  const score = given ? Number(given) : NaN;
  if (!Number.isInteger(score) || score < 0 || score > 10) return showFeedback(request, env);
  await env.WAITLIST_DB.prepare(
    `UPDATE customer_feedback SET answered_at = ?, recommend_score = ?, quote = ?, publish_ok = ?, display_name = ?
     WHERE token = ? AND answered_at IS NULL`
  )
    .bind(
      new Date().toISOString(),
      score,
      cleanText(String(/** @type {FormData} */ (form).get("quote") || ""), 600),
      /** @type {FormData} */ (form).get("publish") === "yes" ? 1 : 0,
      cleanText(String(/** @type {FormData} */ (form).get("name") || ""), 120),
      row.token
    )
    .run();
  return thanks(url.origin);
}

async function listFeedback(/** @type {Request} */ request, /** @type {Env} */ env) {
  const admin = await adminAccessStatus(request, env, "view-feedback");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-feedback", true, admin.actorEmail);
  const { results = [] } = /** @type {{ results?: { answered_at: string | null, recommend_score: number }[] }} */ (
    await env.WAITLIST_DB.prepare(
      `SELECT token, owner_email, target_host, first_score, latest_score, asked_at, answered_at, recommend_score, quote,
       publish_ok, display_name, approved_at FROM customer_feedback ORDER BY asked_at DESC LIMIT 200`
    ).all()
  );
  const answered = results.filter((row) => row.answered_at);
  const promoters = answered.filter((row) => row.recommend_score >= 9).length;
  const detractors = answered.filter((row) => row.recommend_score <= 6).length;
  const { results: cancellations = [] } = await env.WAITLIST_DB.prepare(
    `SELECT event_id, owner_email, offer_key, reason, detail, answered_at FROM cancel_feedback
      ORDER BY answered_at DESC LIMIT 200`
  ).all();
  return jsonNoStore({
    ok: true,
    cancellations,
    asked: results.length,
    answered: answered.length,
    nps: answered.length ? Math.round(((promoters - detractors) / answered.length) * 100) : null,
    csat: (await supportStats(env)).csat,
    feedback: results
  });
}

async function approveFeedback(
  /** @type {Request} */ request,
  /** @type {Env} */ env,
  /** @type {{ token?: string }} */ params
) {
  const admin = await adminAccessStatus(request, env, "approve-feedback");
  if (!admin.ok) return adminDeniedJson(admin);
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE customer_feedback SET approved_at = ? WHERE token = ? AND publish_ok = 1 AND answered_at IS NOT NULL`
  )
    .bind(new Date().toISOString(), String(params?.token || ""))
    .run();
  await logAdminAction(request, env, "approve-feedback", Boolean(result.meta.changes), admin.actorEmail);
  if (result.meta.changes) await forgetApprovedQuotes();
  if (!result.meta.changes)
    return jsonNoStore({ error: "Only an answer with permission to quote can be approved." }, 409);
  return jsonNoStore({ ok: true });
}

async function cancelEvent(/** @type {Env} */ env, /** @type {string | undefined} */ eventId) {
  if (!/^[0-9a-f-]{36}$/.test(eventId || "")) return null;
  return env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key FROM offer_entitlement_events
      WHERE id = ? AND event = 'subscription_inactive' AND from_status = 'active' LIMIT 1`
  )
    .bind(eventId)
    .first();
}

async function showCancelFeedback(/** @type {Request} */ request, /** @type {Env} */ env) {
  const url = new URL(request.url);
  const event = await cancelEvent(env, url.pathname.split("/").pop());
  if (!event) return gone(url.origin);
  const answered = await env.WAITLIST_DB.prepare(`SELECT 1 AS done FROM cancel_feedback WHERE event_id = ?`)
    .bind(event.id)
    .first();
  if (answered) return cancelThanks(url.origin);
  const options = CANCEL_REASONS.map(
    ([value, label]) =>
      `<div class="check"><input type="radio" id="r-${value}" name="reason" value="${value}" required /><label for="r-${value}">${escapeHtml(label)}</label></div>`
  ).join("");
  return page(url.origin, {
    title: "What made you cancel?",
    body: `<p>One tap helps me decide what to fix next. I read every answer.</p>
      <form method="post" action="${escapeHtml(url.pathname)}">
        <fieldset><legend>The main reason</legend>${options}</fieldset>
        <label for="detail">Anything to add? (optional)</label>
        <textarea id="detail" name="detail" maxlength="600"></textarea>
        <p><button class="btn btn-primary" type="submit">Send</button></p>
      </form>`
  });
}

const cancelThanks = (/** @type {string} */ origin) =>
  page(origin, {
    title: "Thank you",
    body: `<p>Got it. If something we change would bring you back, I'll tell you once, and only once.</p><p><a class="btn btn-secondary" href="${origin}/beta">Your reports stay here</a></p>`
  });

async function saveCancelFeedback(/** @type {Request} */ request, /** @type {Env} */ env) {
  const url = new URL(request.url);
  const event = await cancelEvent(env, url.pathname.split("/").pop());
  if (!event) return gone(url.origin);
  const form = await request.formData().catch(() => null);
  const reason = String(form?.get("reason") || "");
  if (!Object.hasOwn(CANCEL_REASON_CATEGORY, reason)) return showCancelFeedback(request, env);
  const detail = cleanText(String(/** @type {FormData} */ (form).get("detail") || ""), 600);
  await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO cancel_feedback (event_id, owner_email, offer_key, reason, reason_category, detail, answered_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      event.id,
      event.owner_email,
      event.offer_key,
      reason,
      cancelCategory(reason, detail),
      detail,
      new Date().toISOString()
    )
    .run();
  return cancelThanks(url.origin);
}

async function cancelReasonCounts(/** @type {Env} */ env, /** @type {string} */ sinceIso) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT reason, COUNT(*) AS n FROM cancel_feedback WHERE answered_at >= ? GROUP BY reason ORDER BY n DESC`
  )
    .bind(sinceIso)
    .all();
  return results.map((row) => ({ reason: row.reason, count: Number(row.n || 0) }));
}

export {
  approveFeedback,
  buildFeedbackAsk,
  cancelReasonCounts,
  CANCEL_REASONS,
  listFeedback,
  saveCancelFeedback,
  saveFeedback,
  sendFeedbackAsks,
  showCancelFeedback,
  showFeedback
};
