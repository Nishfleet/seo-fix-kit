import { escapeHtml } from "../../shared/html.js";
import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailSubheading,
  emailText
} from "../../shared/email-layout.js";
import { same } from "./email-language.js";
import { forCount } from "../../shared/for-count.js";

/** @typedef {import("./email-language.js").Translator} Translator */
/** @typedef {{ key?: unknown, pageUrl: string }} ChangedField A field Autopilot changed on a page */
/** @typedef {{ kept?: ChangedField[], rolledBack?: ChangedField[], publishHeld?: boolean | string, error?: unknown }} AutopilotDetail */
/** @typedef {{ site: string, applied?: number, kept?: number, rolledBack?: number, leftChanged?: number, unfinished?: boolean, staged?: number, detail: AutopilotDetail, paused?: string, reportUrl: string }} AutopilotRun */
/** @typedef {{ unsubscribeUrl: string, t: Translator }} EmailLinks */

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

/** @param {AutopilotRun} run @param {{ unsubscribeUrl: string, t?: Translator }} links */
export function buildAutopilotEmail(
  { site, applied, kept, rolledBack, leftChanged = 0, unfinished = false, staged = 0, detail, paused, reportUrl },
  { unsubscribeUrl, t = same }
) {
  if (staged) return stagedEmail({ site, staged, reportUrl }, { unsubscribeUrl, t });
  if (unfinished) return unfinishedEmail({ site, applied, leftChanged, detail, reportUrl }, { unsubscribeUrl, t });
  const subject = paused
    ? t(`Autopilot is paused on ${site}`)
    : rolledBack || leftChanged
      ? t(
          forCount(
            applied,
            `Autopilot kept ${kept} of 1 fix on ${site}`,
            `Autopilot kept ${kept} of ${applied} fixes on ${site}`
          )
        )
      : kept === 1
        ? t(`Autopilot fixed 1 thing on ${site}`)
        : t(`Autopilot fixed ${kept} things on ${site}`);
  const summary = !rolledBack
    ? t("Every change was checked on the live page.")
    : rolledBack === 1
      ? t("1 change didn't show on the live page, so Autopilot put the old value back.")
      : t(`${rolledBack} changes didn't show on the live page, so Autopilot put the old value back.`);
  const lines = (detail.kept || []).slice(0, 8).map((row) => keptLine(String(row.key || ""), row.pageUrl, t));
  const undone = (detail.rolledBack || []).slice(0, 8).map((row) => keptLine(String(row.key || ""), row.pageUrl, t));
  const keptHeading = t("Kept on the live site");
  const undoneHeading = t("Put back to the old value");
  const leftNote = !leftChanged
    ? ""
    : leftChanged === 1
      ? t(
          "1 change didn't show on the live page and couldn't be undone, so it's still in your CMS. Open the report and use Try undo again."
        )
      : t(
          `${leftChanged} changes didn't show on the live page and couldn't be undone, so they're still in your CMS. Open the report and use Try undo again.`
        );
  const heldNote = detail.publishHeld
    ? t(
        "Autopilot put the old values back in your CMS but didn't publish them, because the site has other unpublished changes. Your drafts are untouched. Publish from your CMS when they're ready."
      )
    : "";
  const reason = paused ? t(paused) : "";
  const why = paused
    ? t(`You get this because Autopilot paused itself on ${site}. Any change can be undone from the report.`)
    : t(`You get this because Autopilot is on for ${site}. Any change can be undone from the report.`);
  const cta = paused ? t("Turn Autopilot back on") : t("See every change");
  const stop = t("Stop audit emails");
  const html = [
    emailEyebrow(t("Autopilot"), paused ? "bad" : "accent"),
    emailHeading(subject),
    reason ? emailText(reason) : "",
    emailText(summary),
    lines.length ? emailSubheading(keptHeading) + emailList(lines, { mark: "✓" }) : "",
    undone.length ? emailSubheading(undoneHeading) + emailList(undone, { mark: "↺", tone: "bad" }) : "",
    leftNote
      ? `<p class="sfk-bad" style="color:#b42318;font-size:14px;line-height:21px;margin:12px 0 0">${escapeHtml(leftNote)}</p>`
      : "",
    heldNote ? emailText(heldNote) : "",
    emailButton(reportUrl, cta, t),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: stop })
  ].join("");
  const text = [
    subject,
    "",
    ...(reason ? [reason, ""] : []),
    summary,
    ...(lines.length ? ["", `${keptHeading}:`, ...lines.map((line) => `- ${line}`)] : []),
    ...(undone.length ? ["", `${undoneHeading}:`, ...undone.map((line) => `- ${line}`)] : []),
    ...(leftNote ? ["", leftNote] : []),
    ...(heldNote ? ["", heldNote] : []),
    "",
    `${cta}: ${reportUrl}`,
    "",
    why,
    `${stop}: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: reason || summary, tag: "autopilot" };
}

/** @param {Pick<AutopilotRun, "site" | "applied" | "leftChanged" | "detail" | "reportUrl">} run @param {EmailLinks} links */
function unfinishedEmail({ site, applied, leftChanged, detail, reportUrl }, { unsubscribeUrl, t }) {
  const subject = t(`Autopilot couldn't finish on ${site}`);
  const summary =
    leftChanged === 1
      ? t(
          forCount(
            applied,
            `Autopilot started 1 change, then your CMS stopped it. 1 page still has the new value. Open the report and use Undo what was applied, or keep it.`,
            `Autopilot started ${applied} changes, then your CMS stopped it. 1 page still has the new values. Open the report and use Undo what was applied, or keep them.`
          )
        )
      : t(
          `Autopilot started ${applied} changes, then your CMS stopped it. ${leftChanged} pages still have the new values. Open the report and use Undo what was applied, or keep them.`
        );
  const reason = detail?.error ? String(detail.error) : "";
  const why = t(`You get this because Autopilot is on for ${site}. Any change can be undone from the report.`);
  const cta = t("See every change");
  const stop = t("Stop audit emails");
  const html = [
    emailEyebrow(t("Autopilot"), "bad"),
    emailHeading(subject),
    emailText(summary),
    reason ? emailText(reason, { size: 14, tone: "muted" }) : "",
    emailButton(reportUrl, cta, t),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: stop })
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

/** @param {{ site: string, staged: number, reportUrl: string }} run @param {EmailLinks} links */
function stagedEmail({ site, staged, reportUrl }, { unsubscribeUrl, t }) {
  const subject =
    staged === 1 ? t(`1 fix is ready to approve on ${site}`) : t(`${staged} fixes are ready to approve on ${site}`);
  const summary = t(
    "Autopilot found these in your latest audit and hasn't changed anything yet. Open the report to see each change before and after, then approve or dismiss them."
  );
  const why = t(
    `You get this because Autopilot asks before changing ${site}. Approved changes are checked live and can be undone from the report.`
  );
  const cta = t("Review and approve");
  const stop = t("Stop audit emails");
  const html = [
    emailEyebrow(t("Autopilot"), "accent"),
    emailHeading(subject),
    emailText(summary),
    emailButton(reportUrl, cta, t),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: stop })
  ].join("");
  const text = [subject, "", summary, "", `${cta}: ${reportUrl}`, "", why, `${stop}: ${unsubscribeUrl}`].join("\n");
  return { subject, html, text, preheader: summary, tag: "autopilot" };
}
