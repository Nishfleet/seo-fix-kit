import { updateFeedbackLine } from "../../shared/google-updates.js";
import { hasRankMoves } from "../../shared/serp-insights.js";
import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";

/** @typedef {import("../../shared/serp-insights.js").RankDrop} RankDrop */
/** @typedef {Partial<ReturnType<typeof import("../../shared/serp-insights.js").rankMoves>>} RankMoves */
/** @typedef {ReturnType<typeof import("../../shared/google-updates.js").updateSummary>} UpdateSummary */
/** @typedef {{ down: string[], up: string[], pages: string[] }} MoveLines */
/** @typedef {{ site?: string, drops?: RankDrop[], moves?: RankMoves | null, threshold?: number, reportUrl?: string, engine?: string, googleUpdates?: UpdateSummary[] }} RankAlert */

const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const BAD = "#b42318";
const SHOWN = 10;

/** @param {number} value */
const position = (value) => (value > 0 ? `#${value}` : "out of the top results");

/** @param {{ keyword: string, from: number, to: number, url?: string }} drop */
export function rankDropLine(drop) {
  return `"${drop.keyword}": ${position(drop.from)} to ${position(drop.to)}${drop.url ? ` (${drop.url})` : ""}`;
}

const GOOD = "#067647";

/** @param {RankDrop[]} drops @param {RankMoves | null | undefined} moves @returns {MoveLines} */
export function rankMoveLines(drops, moves) {
  const dropped = new Set(drops.map((row) => row.keyword));
  const left = (moves?.left || [])
    .filter((row) => !dropped.has(row.keyword))
    .map((row) => `"${row.keyword}" left the top ${row.band}: ${position(row.from)} to ${position(row.to)}`);
  const entered = moves?.entered || [];
  const inBand = new Set(entered.map((row) => row.keyword));
  const up = [
    ...entered.map(
      (row) => `"${row.keyword}" entered the top ${row.band}: ${position(row.from)} to ${position(row.to)}`
    ),
    ...(moves?.gained || [])
      .filter((row) => !inBand.has(row.keyword))
      .map((row) => `"${row.keyword}" rose from ${position(row.from)} to ${position(row.to)}`)
  ];
  const pages = (moves?.pageChanged || []).map(
    (row) => `"${row.keyword}" (${position(row.to)}) now ranks ${row.url} instead of ${row.from_url}`
  );
  return { down: [...drops.map(rankDropLine), ...left], up, pages };
}

/** @param {{ drops: RankDrop[], lines: MoveLines, engine: string, site?: string, moves: RankMoves | null | undefined }} input */
function subjectFor({ drops, lines, engine, site, moves }) {
  const total = lines.down.length + lines.up.length + lines.pages.length;
  if (drops.length && total === drops.length) {
    return drops.length === 1
      ? `"${drops[0].keyword}" fell from ${position(drops[0].from)} to ${position(drops[0].to)} on ${engine} for ${site}`
      : `${drops.length} keywords fell on ${engine} for ${site}`;
  }
  if (total === 1) {
    if (moves?.entered?.length === 1)
      return `"${moves.entered[0].keyword}" entered the top ${moves.entered[0].band} on ${engine} for ${site}`;
    if (moves?.left?.length === 1)
      return `"${moves.left[0].keyword}" left the top ${moves.left[0].band} on ${engine} for ${site}`;
    if (lines.up.length) return `${lines.up[0]} on ${engine} for ${site}`;
    if (lines.pages.length)
      return `"${/** @type {Required<RankMoves>} lines.pages has a line, so moves.pageChanged has a row */ (moves).pageChanged[0].keyword}" now ranks a different page on ${engine} for ${site}`;
  }
  if (!lines.down.length && !lines.pages.length) return `${lines.up.length} keywords moved up on ${engine} for ${site}`;
  return `${total} keyword changes on ${engine} for ${site}`;
}

/** @param {RankAlert} alert @param {{ unsubscribeUrl: string }} links */
export function buildRankDropEmail(
  { site, drops = [], moves = null, threshold, reportUrl, engine = "Google", googleUpdates = [] },
  { unsubscribeUrl }
) {
  const lines = rankMoveLines(drops, moves);
  const subject = subjectFor({ drops, lines, engine, site, moves });
  const onlyDrops = drops.length && !lines.up.length && !lines.pages.length && lines.down.length === drops.length;
  const count = drops.length;
  const summary = onlyDrops
    ? `Your latest rank check found ${count === 1 ? "a keyword" : `${count} keywords`} down ${threshold} or more places, or out of the results it checked, since the check before.`
    : "Your latest rank check found these changes since the check before.";
  /** @param {string} title @param {string[]} list */
  const section = (title, list) => {
    if (!list.length) return { html: "", text: [] };
    const shown = list.slice(0, SHOWN);
    const more = list.length > SHOWN ? [`and ${list.length - SHOWN} more in the report`] : [];
    return {
      html:
        (onlyDrops
          ? ""
          : `<p style="color:${INK};font-size:14px;font-weight:650;line-height:21px;margin:16px 0 0">${escapeHtml(title)}</p>`) +
        `<ul style="color:${INK};font-size:14px;line-height:21px;margin:${onlyDrops ? 12 : 4}px 0 0;padding-left:18px">${[
          ...shown,
          ...more
        ]
          .map((line) => `<li>${escapeHtml(line)}</li>`)
          .join("")}</ul>`,
      text: [...(onlyDrops ? [] : [title]), ...[...shown, ...more].map((line) => `- ${line}`), ""]
    };
  };
  const parts = [
    section("Moved down", lines.down),
    section("Moved up", lines.up),
    section("Ranking page changed", lines.pages)
  ];
  const eyebrow =
    onlyDrops || (!lines.up.length && !lines.pages.length)
      ? ["Rank drop", BAD]
      : !lines.down.length && !lines.pages.length
        ? ["Rank win", GOOD]
        : ["Rank changes", INK];
  const updateLines = (lines.down.length ? googleUpdates : [])
    .filter(
      /** @param {UpdateSummary} entry @returns {entry is NonNullable<UpdateSummary>} */
      (entry) => Boolean(entry?.name)
    )
    .map((entry) =>
      entry.end
        ? `Google's ${entry.name} ran from ${entry.start} to ${entry.end}. Drops during an update often settle a week or two after it ends.`
        : `Google's ${entry.name} has been rolling out since ${entry.start}. Wait until it finishes before making big changes.`
    );
  const feedback = updateLines.length ? updateFeedbackLine(googleUpdates.find((entry) => entry?.name)) : "";
  if (feedback) updateLines.push(feedback);
  const why = `You get this because rank tracking is on for ${site}. Choose which rank changes send an alert in the report's Google results section.`;
  const html = [
    `<p style="color:${eyebrow[1]};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">${eyebrow[0]}</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(subject)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0">${escapeHtml(summary)}</p>`,
    ...parts.map((part) => part.html),
    ...updateLines.map(
      (line) => `<p style="color:${MUTED};font-size:14px;line-height:21px;margin:12px 0 0">${escapeHtml(line)}</p>`
    ),
    emailButton(reportUrl || "", "See what changed"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    subject,
    "",
    summary,
    "",
    ...parts.flatMap((part) => part.text),
    ...updateLines.flatMap((line) => [line, ""]),
    `See what changed: ${reportUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: summary, tag: onlyDrops ? "rank-drop" : "rank-alert" };
}

/** @param {Env} env @param {string} ownerEmail @param {RankAlert} alert */
export async function sendRankDropEmail(env, ownerEmail, alert) {
  if (!(alert?.drops?.length || hasRankMoves(alert?.moves)) || !env.EMAIL || !emailSender(env)) return "skipped";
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
