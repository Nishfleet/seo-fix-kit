import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { teaserReportsOn } from "./plan-access.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { dictionaryFor, localizeEmail, same } from "./email-language.js";
import { workspaceSettings } from "./workspace-settings.js";

const NUDGE_KIND = "first-audit-nudge";
const NUDGE_AFTER_HOURS = 20;
const NUDGE_WITHIN_DAYS = 6;

function isNudgeableEmail(value = "") {
  const email = String(value).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(email)) return false;
  return (
    !/@(.+\.)?(example\.(com|org|net)|test|invalid|localhost)$/.test(email) && !/\.(test|example|invalid)$/.test(email)
  );
}

function buildFirstAuditNudge({
  appOrigin = "https://seofixkit.com",
  unsubscribeUrl = "",
  teaser = false,
  t = same
} = {}) {
  const auditUrl = `${appOrigin}/beta#new-audit`;
  const headline = t("Paste your homepage and see your score.");
  const gets = (
    teaser
      ? [
          ["A score out of 100", "from your real pages, rendered in a browser."],
          ["How many problems we found", "by severity and area, so you know where you stand."],
          ["Every fix, when you want it.", "Unlock the report to see each problem, its proof and the code to fix it."]
        ]
      : [
          ["A score out of 100", "and every problem we found, with proof from your real page."],
          ["The 3 fixes to do first", "each with code you can copy and paste."],
          ["A weekly check", "that emails you what you fixed and what’s new."]
        ]
  ).map(([title, detail]) => [t(title), t(detail)]);
  const intro = t("You signed in but haven’t checked a site yet. Here’s what you get back:");
  const why = t("You get this once because you signed in to SEO Fix Kit but haven’t run an audit yet.");
  const cta = t("Run my first audit");
  const stop = t("Stop these emails");

  const html = [
    emailEyebrow(t("Get started")),
    emailHeading(headline),
    emailText(intro),
    emailList(gets, { mark: "✓" }),
    emailButton(auditUrl, cta, t),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: stop })
  ].join("");

  const text = [
    headline,
    "",
    intro,
    ...(gets.length ? [""] : []),
    ...gets.map(([title, detail]) => `- ${title} ${detail}`),
    "",
    `${cta}: ${auditUrl}`,
    "",
    why,
    ...(unsubscribeUrl ? [`${stop}: ${unsubscribeUrl}`] : [])
  ].join("\n");

  return {
    subject: t("Your first SEO check takes about a minute"),
    html,
    text,
    preheader: t("A score, the 3 fixes to do first, and the code to paste."),
    tag: NUDGE_KIND
  };
}

async function dueFirstAuditNudges(env, { now = new Date(), limit = 25 } = {}) {
  const latest = new Date(now.getTime() - NUDGE_AFTER_HOURS * 3_600_000).toISOString();
  const earliest = new Date(now.getTime() - NUDGE_WITHIN_DAYS * 86_400_000).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT s.owner_email AS owner_email, MIN(s.created_at) AS first_seen FROM beta_sessions s WHERE NOT EXISTS (SELECT
      1 FROM audit_reports r WHERE r.owner_email = s.owner_email) AND NOT EXISTS (SELECT 1 FROM audit_jobs j WHERE
      j.owner_email = s.owner_email) AND NOT EXISTS (SELECT 1 FROM lifecycle_emails l WHERE l.owner_email =
      s.owner_email AND l.kind = ?) AND NOT EXISTS (SELECT 1 FROM email_preferences p WHERE p.owner_email =
      s.owner_email AND p.audit_emails = 'off') GROUP BY s.owner_email HAVING first_seen <= ? AND first_seen >= ?
      ORDER BY first_seen LIMIT ?`
  )
    .bind(NUDGE_KIND, latest, earliest, limit)
    .all();
  return results.filter((row) => isNudgeableEmail(row.owner_email));
}

async function sendFirstAuditNudges(env, { now = new Date(), appOrigin = "https://seofixkit.com" } = {}) {
  const sent = [];
  const dictionaries = new Map();
  try {
    if (!env.EMAIL || !emailSender(env)) return sent;
    for (const row of await dueFirstAuditNudges(env, { now })) {
      const claim = await env.WAITLIST_DB.prepare(
        `INSERT OR IGNORE INTO lifecycle_emails (owner_email, kind, sent_at) VALUES (?, ?, ?)`
      )
        .bind(row.owner_email, NUDGE_KIND, now.toISOString())
        .run();
      if (!claim.meta.changes) continue;
      try {
        const preferences = await emailPreferencesFor(env, row.owner_email);
        if (!preferences?.auditEmails) continue;
        const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
        const { language: chosen, locale } = await workspaceSettings(env, preferences.ownerEmail);
        const language = chosen || "en";
        const message = await localizeEmail(
          (t) => buildFirstAuditNudge({ appOrigin, unsubscribeUrl, teaser: teaserReportsOn(env), t }),
          await dictionaryFor(env, language, dictionaries),
          language,
          locale
        );
        await sendWorkerEmail(env, { to: preferences.ownerEmail, unsubscribeUrl, ...message });
        sent.push(preferences.ownerEmail);
      } catch (error) {
        console.error("First-audit nudge failed", error);
      }
    }
  } catch (error) {
    console.error("First-audit nudges failed", error);
  }
  return sent;
}

export { buildFirstAuditNudge, dueFirstAuditNudges, isNudgeableEmail, sendFirstAuditNudges };
