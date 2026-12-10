import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { same } from "./email-language.js";

export const AUTOPILOT_PAUSED =
  "More than half of last run's changes didn't show on the live site, so Autopilot paused. Check your cache or theme, then turn it on again.";

/** @param {string} key
 * @param {string} pageUrl
 * @param {(text: string) => string} t
 */
function keptLine(key, pageUrl, t) {
  if (key.startsWith("alt:")) return t(`image alt text on ${pageUrl}`);
  if (key === "jsonLd") return t(`structured data on ${pageUrl}`);
  if (key === "description") return t(`meta description on ${pageUrl}`);
  if (key === "og:description") return t(`social description on ${pageUrl}`);
  if (key === "og:title") return t(`social title on ${pageUrl}`);
  return t(`title on ${pageUrl}`);
}

export function buildAutopilotEmail(
  { site, applied, kept, rolledBack, leftChanged = 0, unfinished = false, detail, paused, reportUrl },
  { unsubscribeUrl, t = same }
) {
  if (unfinished) return unfinishedEmail({ site, applied, leftChanged, detail, reportUrl }, { unsubscribeUrl, t });
  const subject =
    rolledBack || leftChanged
      ? t(`Autopilot kept ${kept} of ${applied} fixes on ${site}`)
      : kept === 1
        ? t(`Autopilot fixed 1 thing on ${site}`)
        : t(`Autopilot fixed ${kept} things on ${site}`);
  const summary = !rolledBack
    ? t("Every change was checked on the live page.")
    : rolledBack === 1
      ? t("1 change didn't show on the live page, so Autopilot put the old value back.")
      : t(`${rolledBack} changes didn't show on the live page, so Autopilot put the old value back.`);
  const lines = (detail.kept || []).slice(0, 8).map((row) => keptLine(String(row.key || ""), row.pageUrl, t));
  const leftNote = !leftChanged
    ? ""
    : leftChanged === 1
      ? t(
          "1 change didn't show on the live page and couldn't be undone, so it's still in your CMS. Open the report and use Try undo again."
        )
      : t(
          `${leftChanged} changes didn't show on the live page and couldn't be undone, so they're still in your CMS. Open the report and use Try undo again.`
        );
  const pausedNote = [leftNote, paused ? t(paused) : ""].filter(Boolean).join(" ");
  const why = t(`You get this because Autopilot is on for ${site}. Any change can be undone from the report.`);
  const cta = t("See every change");
  const stop = t("Stop audit emails");
  const html = [
    `<p style="color:#0b0f0d;font-size:20px;font-weight:650;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:#0b0f0d;font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    lines.length
      ? `<ul style="color:#0b0f0d;font-size:14px;line-height:21px;margin:12px 0 0;padding-left:18px">${lines
          .map((line) => `<li>${escapeHtml(line)}</li>`)
          .join("")}</ul>`
      : "",
    pausedNote
      ? `<p style="color:#b42318;font-size:14px;line-height:21px;margin:12px 0 0">${escapeHtml(pausedNote)}</p>`
      : "",
    emailButton(reportUrl, cta, t),
    `<p style="color:#6b6f6c;font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6f6c;text-decoration:underline">${escapeHtml(stop)}</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    ...lines.map((line) => `- ${line}`),
    ...(pausedNote ? ["", pausedNote] : []),
    "",
    `${cta}: ${reportUrl}`,
    "",
    why,
    `${stop}: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "autopilot" };
}

function unfinishedEmail({ site, applied, leftChanged, detail, reportUrl }, { unsubscribeUrl, t }) {
  const subject = t(`Autopilot couldn't finish on ${site}`);
  const summary =
    leftChanged === 1
      ? t(
          `Autopilot started ${applied} changes, then your CMS stopped it. 1 page still has the new values. Open the report and use Undo what was applied, or keep them.`
        )
      : t(
          `Autopilot started ${applied} changes, then your CMS stopped it. ${leftChanged} pages still have the new values. Open the report and use Undo what was applied, or keep them.`
        );
  const reason = detail?.error ? String(detail.error) : "";
  const why = t(`You get this because Autopilot is on for ${site}. Any change can be undone from the report.`);
  const cta = t("See every change");
  const stop = t("Stop audit emails");
  const html = [
    `<p style="color:#0b0f0d;font-size:20px;font-weight:650;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:#0b0f0d;font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    reason ? `<p style="color:#6b6f6c;font-size:13px;line-height:20px;margin:12px 0 0">${escapeHtml(reason)}</p>` : "",
    emailButton(reportUrl, cta, t),
    `<p style="color:#6b6f6c;font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)} <a href="${escapeHtml(unsubscribeUrl)}" style="color:#6b6f6c;text-decoration:underline">${escapeHtml(stop)}</a>.</p>`
  ].join("");
  const text = [
    subject,
    "",
    summary,
    ...(reason ? ["", reason] : []),
    "",
    `${cta}: ${reportUrl}`,
    "",
    why,
    `${stop}: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: "autopilot" };
}
