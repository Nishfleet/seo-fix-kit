import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { isNudgeableEmail } from "../lib/activation-emails.js";
import { emailPreferencesFor } from "../lib/audit-emails.js";
import { adminAccessStatus, adminDeniedJson, logAdminAction } from "../lib/auth.js";
import { emailSender, sendWorkerEmail } from "../lib/email.js";
import { jsonNoStore, secureHeaders } from "../lib/http.js";
import { cleanText, randomHex } from "../lib/text.js";
import { publicAssetHead, siteFooter, siteHeader } from "./pages.js";

const ASK_KIND = "feedback-ask";
const MIN_GAIN = 5;
const RECENT_DAYS = 3;

async function dueFeedbackAsks(env, now) {
  const since = new Date(now.getTime() - RECENT_DAYS * 86_400_000).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT r.owner_email, r.target_host,
       (SELECT score FROM audit_reports a WHERE a.owner_email = r.owner_email AND a.target_host = r.target_host
         AND a.score IS NOT NULL ORDER BY a.created_at ASC LIMIT 1) AS first_score,
       (SELECT score FROM audit_reports a WHERE a.owner_email = r.owner_email AND a.target_host = r.target_host
         AND a.score IS NOT NULL ORDER BY a.created_at DESC LIMIT 1) AS latest_score
     FROM audit_reports r
     WHERE r.owner_email IS NOT NULL AND r.owner_email <> '' AND r.target_host IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails l WHERE l.owner_email = r.owner_email AND l.kind = ?)
     GROUP BY r.owner_email, r.target_host
     HAVING COUNT(*) >= 2 AND MAX(r.created_at) >= ?
     LIMIT 50`
  )
    .bind(ASK_KIND, since)
    .all();
  const seen = new Set();
  return results.filter((row) => {
    if (seen.has(row.owner_email) || !isNudgeableEmail(row.owner_email)) return false;
    if (!(Number(row.latest_score) - Number(row.first_score) >= MIN_GAIN)) return false;
    seen.add(row.owner_email);
    return true;
  });
}

function buildFeedbackAsk({ appOrigin, host, firstScore, latestScore, token, unsubscribeUrl }) {
  const subject = `${host} went from ${firstScore} to ${latestScore}. How did it go?`;
  const href = `${appOrigin}/feedback/${token}`;
  const html = [
    `<p style="font-size:20px;font-weight:650;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="font-size:15px;line-height:22px;margin:0 0 12px">Your fixes are showing up in the score. Nice work.</p>`,
    `<p style="font-size:15px;line-height:22px;margin:0 0 12px">I'm the founder, and I read every answer. Two questions, about a minute: would you recommend SEO Fix Kit, and what changed for you? If you're happy for me to quote you, there's a box for that. Nothing is published without it.</p>`,
    emailButton(href, "Answer two questions"),
    `<p style="color:#6b6f6c;font-size:13px;margin:16px 0 0">You get this once. Or just reply to this email. <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6f6c">Stop these emails</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    "Your fixes are showing up in the score. Nice work.",
    "I'm the founder, and I read every answer. Two questions, about a minute. Nothing is published unless you tick the box.",
    "",
    `Answer: ${href}`,
    "",
    "You get this once. Or just reply to this email.",
    `Stop these emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: "Two questions, about a minute.", tag: ASK_KIND };
}

async function sendFeedbackAsks(env, { now = new Date(), appOrigin = "https://seofixkit.com" } = {}) {
  const sent = [];
  if (!env.EMAIL || !emailSender(env)) return sent;
  try {
    for (const row of await dueFeedbackAsks(env, now)) {
      const claim = await env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO lifecycle_emails (owner_email, kind, sent_at) VALUES (?, ?, ?)`
      )
        .bind(row.owner_email, ASK_KIND, now.toISOString())
        .run();
      if (!claim.meta.changes) continue;
      try {
        const preferences = await emailPreferencesFor(env, row.owner_email);
        if (!preferences?.auditEmails) continue;
        const token = randomHex(24);
        await env.WAITLIST_DB.prepare(
          `INSERT INTO customer_feedback (token, owner_email, target_host, first_score, latest_score, asked_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        )
          .bind(token, row.owner_email, row.target_host, row.first_score, row.latest_score, now.toISOString())
          .run();
        await sendWorkerEmail(env, {
          to: preferences.ownerEmail,
          ...buildFeedbackAsk({
            appOrigin,
            host: row.target_host,
            firstScore: row.first_score,
            latestScore: row.latest_score,
            token,
            unsubscribeUrl: `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`
          })
        });
        sent.push(preferences.ownerEmail);
      } catch (error) {
        console.error("Feedback ask failed", error);
      }
    }
  } catch (error) {
    console.error("Feedback asks failed", error);
  }
  return sent;
}

const page = (origin, { title, body, status = 200 }) =>
  new Response(
    `<!doctype html>
<html lang="en" data-theme="light">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeHtml(title)} - SEO Fix Kit</title>
    <meta name="robots" content="noindex, nofollow" />${publicAssetHead(origin)}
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
  <body>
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

async function feedbackRow(env, token) {
  if (!/^[a-f0-9]{48}$/.test(token || "")) return null;
  return env.WAITLIST_DB.prepare(`SELECT * FROM customer_feedback WHERE token = ?`).bind(token).first();
}

const gone = (origin) =>
  page(origin, {
    title: "This link doesn't work",
    body: `<p>It may have been copied incompletely. You can always email <a href="mailto:support@seofixkit.com">support@seofixkit.com</a> (support@seofixkit.com) instead.</p>`,
    status: 404
  });

const thanks = (origin) =>
  page(origin, {
    title: "Thank you",
    body: `<p>That really helps. If you said yes to a quote, I'll check the wording with you before it goes anywhere.</p><p><a class="btn btn-secondary" href="${origin}/beta">Back to your dashboard</a></p>`
  });

async function showFeedback(request, env) {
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

async function saveFeedback(request, env) {
  const url = new URL(request.url);
  const row = await feedbackRow(env, url.pathname.split("/").pop());
  if (!row) return gone(url.origin);
  if (row.answered_at) return thanks(url.origin);
  const form = await request.formData().catch(() => null);
  const score = Number(form?.get("score"));
  if (!Number.isInteger(score) || score < 0 || score > 10) return showFeedback(request, env);
  await env.WAITLIST_DB.prepare(
    `UPDATE customer_feedback SET answered_at = ?, recommend_score = ?, quote = ?, publish_ok = ?, display_name = ?
     WHERE token = ? AND answered_at IS NULL`
  )
    .bind(
      new Date().toISOString(),
      score,
      cleanText(String(form.get("quote") || ""), 600),
      form.get("publish") === "yes" ? 1 : 0,
      cleanText(String(form.get("name") || ""), 120),
      row.token
    )
    .run();
  return thanks(url.origin);
}

async function listFeedback(request, env) {
  const admin = await adminAccessStatus(request, env, "view-feedback");
  if (!admin.ok) return adminDeniedJson(admin);
  await logAdminAction(request, env, "view-feedback", true, admin.actorEmail);
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT token, owner_email, target_host, first_score, latest_score, asked_at, answered_at, recommend_score, quote,
       publish_ok, display_name, approved_at FROM customer_feedback ORDER BY asked_at DESC LIMIT 200`
  ).all();
  const answered = results.filter((row) => row.answered_at);
  const promoters = answered.filter((row) => row.recommend_score >= 9).length;
  const detractors = answered.filter((row) => row.recommend_score <= 6).length;
  return jsonNoStore({
    ok: true,
    asked: results.length,
    answered: answered.length,
    nps: answered.length ? Math.round(((promoters - detractors) / answered.length) * 100) : null,
    feedback: results
  });
}

async function approveFeedback(request, env, params) {
  const admin = await adminAccessStatus(request, env, "approve-feedback");
  if (!admin.ok) return adminDeniedJson(admin);
  const result = await env.WAITLIST_DB.prepare(
    `UPDATE customer_feedback SET approved_at = ? WHERE token = ? AND publish_ok = 1 AND answered_at IS NOT NULL`
  )
    .bind(new Date().toISOString(), String(params?.token || ""))
    .run();
  await logAdminAction(request, env, "approve-feedback", Boolean(result.meta.changes), admin.actorEmail);
  if (!result.meta.changes)
    return jsonNoStore({ error: "Only an answer with permission to quote can be approved." }, 409);
  return jsonNoStore({ ok: true });
}

export { approveFeedback, buildFeedbackAsk, listFeedback, saveFeedback, sendFeedbackAsks, showFeedback };
