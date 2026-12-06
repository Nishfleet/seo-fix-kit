import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";

const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";
const SHOWN = 10;

const position = (value) => (value > 0 ? `#${value}` : "out of the top results");

export function rankDropLine(drop) {
  return `"${drop.keyword}": ${position(drop.from)} to ${position(drop.to)}${drop.url ? ` (${drop.url})` : ""}`;
}

export function buildRankDropEmail({ site, drops, threshold, reportUrl, engine = "Google" }, { unsubscribeUrl }) {
  const count = drops.length;
  const subject =
    count === 1
      ? `"${drops[0].keyword}" fell from ${position(drops[0].from)} to ${position(drops[0].to)} on ${engine} for ${site}`
      : `${count} keywords fell on ${engine} for ${site}`;
  const summary = `Your latest rank check found ${count === 1 ? "a keyword" : `${count} keywords`} down ${threshold} or more places, or out of the results it checked, since the check before.`;
  const lines = drops.slice(0, SHOWN).map(rankDropLine);
  const more = count > SHOWN ? [`and ${count - SHOWN} more in the report`] : [];
  const why = `You get this because rank tracking is on for ${site}. Change how far a keyword may fall before an alert in the report's Google results section.`;
  const html = [
    `<p style="color:${BAD};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">Rank drop</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    `<ul style="color:${INK};font-size:14px;line-height:21px;margin:12px 0 0;padding-left:18px">${[...lines, ...more]
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join("")}</ul>`,
    emailButton(reportUrl, "See what changed"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    ...[...lines, ...more].map((line) => `- ${line}`),
    "",
    `See what changed: ${reportUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "rank-drop" };
}

export async function sendRankDropEmail(env, ownerEmail, alert) {
  if (!alert?.drops?.length || !env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences?.auditEmails) return "skipped";
    const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildRankDropEmail(alert, { unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Rank drop email failed", error);
    return "failed";
  }
}
