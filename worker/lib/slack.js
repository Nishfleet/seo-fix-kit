import { statusAlertText } from "../../shared/gbp-status.js";
import { reportServedError } from "../../shared/served-error.js";
import { forCount } from "../../shared/for-count.js";

/** @typedef {{
 *   report?: SlackReport,
 *   audit?: { url?: string, error?: string },
 *   error?: string,
 *   repair_action?: SlackRepairAction,
 *   large_crawl?: { url?: string, target_url?: string },
 *   lead?: { url?: string, score?: number, email?: string },
 *   url?: string,
 *   report_id?: string,
 *   drops?: Array<{ keyword: string, from: number, to: number }>,
 *   left?: Array<{ keyword: string, from: number, to: number, depth?: number, band?: number }>,
 *   entered?: Array<{ keyword: string, from: number, to: number, band?: number }>,
 *   gained?: Array<{ keyword: string, from: number, to: number }>,
 *   changes?: Array<{ keyword: string, to: number, url: string, from_url: string }>,
 *   engine?: string,
 *   google_update?: { name?: string, start?: string, end?: string, url?: string } | null,
 *   google_updates?: { name?: string, start?: string, end?: string, url?: string }[],
 *   traffic_drop?: SlackTrafficDrop,
 *   site?: { url?: string, host?: string },
 *   kind?: string,
 *   domain?: string,
 *   expires_at?: string,
 *   days_left?: number,
 *   crawlers?: Array<{ crawler?: string, daily_before?: number, last_day?: string, snippet_still_sending?: boolean }>,
 *   lost?: { prompt?: string, label?: string, source?: string, replacedBy?: string[] }[],
 *   lost_count?: number,
 *   areas?: { area?: string, before?: number, now?: number }[],
 *   visibility?: { before?: number, now?: number, mentionDrop?: boolean, share?: { before?: number, now?: number } | null, overtakenBy?: { name?: string, before?: number, now?: number }[] },
 *   sentiment?: { before?: number, now?: number, engines?: { engine?: string, label?: string, before?: number, now?: number }[], topNegativeAspect?: { label?: string } },
 *   connection?: { service?: string, reason?: string, since?: string, reconnect_url?: string },
 *   posts?: Array<{ label?: string, keyword?: string, post_url?: string, status_label?: string }>,
 *   comment?: { author?: string, mentioned?: string[], issue_title?: string, body?: string, url?: string },
 *   critical?: Array<{ title?: string, before?: string, after?: string, url?: string }>,
 *   critical_count?: number,
 *   reviews?: Array<{ stars?: number, reviewer?: string, comment?: string }>,
 *   source?: string,
 *   review_ids?: string[],
 *   mode?: string,
 *   dashboard_url?: string,
 *   links?: Array<{ domain?: string, page?: string, reason?: string, contact?: string, anchor?: string, nofollow?: boolean, pages?: number, regained?: boolean }>,
 *   locations?: Array<{ name?: string, title?: string, state?: string, previous?: string }>,
 *   deploy?: SlackDeploy,
 *   client_name?: string,
 *   title?: string,
 *   client_email?: string,
 *   issue_title?: string,
 *   body?: string,
 *   score?: number,
 *   served_error?: { code?: string, title?: string, next_step?: string } | null,
 *   sent_to?: string[],
 *   share_url?: string
 * }} SlackEventData
 */

/** @typedef {{
 *   url?: string,
 *   id?: string,
 *   score?: number,
 *   summary?: { critical?: number, warnings?: number },
 *   served_error?: { code?: string, title?: string, next_step?: string } | null,
 *   servedError?: { code?: string, title?: string, nextStep?: string } | null,
 *   report_delta?: { status?: string, summary?: { fixedIssuesCount?: number, newIssuesCount?: number, persistentIssuesCount?: number, scoreDelta?: number }, pageChanges?: { criticalCount?: number, critical?: { title?: string, before?: string, after?: string }[] } } | null
 * }} SlackReport
 */

/** @typedef {{ site?: string, start_day?: string, day?: string, clicks?: number, baseline_clicks?: number, click_drop_percent?: number, likely_causes?: string[], top_pages?: { page?: string, clicks_before?: number, clicks_after?: number }[], top_queries?: { query?: string, clicks_before?: number, clicks_after?: number }[], dashboard_url?: string }} SlackTrafficDrop
 */

/** @typedef {{
 *   label?: string,
 *   url?: string,
 *   delta?: { firstRun?: boolean, servedError?: { title?: string, nextStep?: string } | null, scoreBefore?: number | null, scoreNow?: number | null, scoreDelta?: number, newCritical?: string[], newCount?: number, fixed?: string[], fixedCount?: number }
 * }} SlackDeploy
 */

/** @typedef {{ page_url?: string, issue_title?: string, page_label?: string, report_path?: string, report_id?: string }} SlackRepairAction
 */

/** @param {unknown} value
 * @returns {boolean}
 */
export function isSlackWebhookUrl(value) {
  return chatWebhookKind(value) === "slack";
}

/** @param {unknown} value
 * @returns {"" | "slack" | "discord" | "googlechat" | "teams"}
 */
export function chatWebhookKind(value) {
  let url;
  try {
    url = new URL(String(value));
  } catch {
    return "";
  }
  if (url.protocol !== "https:") return "";
  const host = url.hostname.toLowerCase();
  if (host === "hooks.slack.com" && url.pathname.startsWith("/services/")) return "slack";
  if (/^(?:ptb\.|canary\.)?discord(?:app)?\.com$/.test(host) && url.pathname.startsWith("/api/webhooks/"))
    return "discord";
  if (host === "chat.googleapis.com" && /^\/v1\/spaces\/[^/]+\/messages$/.test(url.pathname)) return "googlechat";
  if (
    (host.endsWith(".logic.azure.com") || host.endsWith(".api.powerplatform.com")) &&
    /\/workflows\//.test(url.pathname)
  )
    return "teams";
  return "";
}

export const CHAT_LABELS = { slack: "Slack", discord: "Discord", googlechat: "Google Chat", teams: "Microsoft Teams" };

// upstream: https://api.slack.com/reference/surfaces/formatting — Slack mrkdwn needs the three control characters escaped, and a link label must not break out of <url|label>.
/** @param {unknown} value
 * @returns {string}
 */
const esc = (value) =>
  String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

/** @param {string} url
 * @param {unknown} label
 * @returns {string}
 */
const link = (url, label) => `<${url}|${esc(label).replace(/\|/g, "¦")}>`;

/** @param {unknown} url
 * @returns {string}
 */
function host(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, "");
  } catch {
    return String(url || "your site");
  }
}

/** @param {unknown} count
 * @param {string} word
 * @returns {string}
 */
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** @param {{ title?: string, nextStep?: string }} served
 */
const servedErrorBody = (served) =>
  [
    `*${esc(served.title || "We got an error page, not the site")}*`,
    "Not scored: nothing on the site was graded, so no problems were marked fixed or new.",
    served.nextStep ? `Next step: ${esc(served.nextStep)}` : ""
  ]
    .filter(Boolean)
    .join("\n");

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function deployAudited(data, origin) {
  /** @type {SlackReport} */
  const report = data.report || {};
  const deploy = data.deploy || {};
  const delta = deploy.delta || {};
  const site = host(report.url || data.audit?.url);
  const reportUrl = report.id ? `${origin}/beta/reports/${report.id}` : `${origin}/beta`;
  const served = delta.servedError || reportServedError(report);
  if (served) {
    const label = deploy.label || "your";
    return {
      text: `After your ${label} deploy, we couldn't reach ${site}: ${served.title}`,
      header: `We couldn't reach ${site} after your ${label} deploy`,
      body: servedErrorBody(served),
      action: { url: reportUrl, label: "Open the report" }
    };
  }
  const score = delta.scoreNow ?? report.score ?? "–";
  const change =
    !delta.firstRun && delta.scoreBefore !== null && delta.scoreBefore !== undefined
      ? `*Score ${delta.scoreBefore} → ${score}* (${(delta.scoreDelta || 0) > 0 ? "+" : ""}${delta.scoreDelta || 0})`
      : `*Score ${score}*`;
  const lines = [change];
  const critical = delta.newCritical || [];
  if (critical.length)
    lines.push(
      `*${plural(critical.length, "new critical problem")}:*`,
      ...critical.slice(0, 5).map((title) => `• ${esc(title)}`)
    );
  else if (!delta.firstRun) lines.push("No new critical problems.");
  const fixed = delta.fixed || [];
  if (fixed.length)
    lines.push(
      `*${plural(delta.fixedCount || fixed.length, "problem")} fixed:*`,
      ...fixed.slice(0, 3).map((title) => `• ${esc(title)}`)
    );
  const label = deploy.label || "your";
  return {
    text: `After your ${label} deploy, ${site} scores ${score}${critical.length ? `, ${plural(critical.length, "new critical problem")}` : ""}`,
    header: `${critical.length ? "New critical problems after" : "Checked after"} your ${label} deploy: ${site}`,
    body: lines.join("\n"),
    action: { url: reportUrl, label: "Open the report" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function auditCompleted(data, origin) {
  if (data.deploy) return deployAudited(data, origin);
  /** @type {SlackReport} */
  const report = data.report || {};
  const audit = data.audit || {};
  const site = host(report.url || audit.url);
  const served = reportServedError(report);
  if (served) {
    return {
      text: `We couldn't reach ${site}: ${served.title}`,
      header: `We couldn't reach ${site}`,
      body: servedErrorBody(served),
      action: { url: report.id ? `${origin}/beta/reports/${report.id}` : `${origin}/beta`, label: "Open the report" }
    };
  }
  /** @type {NonNullable<SlackReport["summary"]>} */
  const summary = report.summary || {};
  const delta = report.report_delta?.status === "ready" ? report.report_delta.summary : null;
  const reportUrl = report.id ? `${origin}/beta/reports/${report.id}` : `${origin}/beta`;
  const counts = [
    summary.critical ? plural(summary.critical, "critical problem") : "",
    summary.warnings ? plural(summary.warnings, "warning") : ""
  ].filter(Boolean);
  const lines = [
    `*Score ${report.score ?? "–"}*${counts.length ? ` · ${counts.join(" · ")}` : " · no critical problems"}`
  ];
  if (delta) {
    const parts = [];
    if (delta.fixedIssuesCount) parts.push(`${delta.fixedIssuesCount} fixed`);
    if (delta.newIssuesCount) parts.push(`${delta.newIssuesCount} new`);
    if (delta.persistentIssuesCount) parts.push(`${delta.persistentIssuesCount} still open`);
    const change = delta.scoreDelta ? ` (${delta.scoreDelta > 0 ? "+" : ""}${delta.scoreDelta} since last run)` : "";
    if (parts.length) lines.push(`Since the last audit: ${parts.join(", ")}${change}.`);
  }
  const critical = report.report_delta?.status === "ready" ? report.report_delta.pageChanges?.critical || [] : [];
  const criticalCount = Number(report.report_delta?.pageChanges?.criticalCount || critical.length);
  if (critical.length) {
    lines.unshift(
      `*${plural(criticalCount, "critical change")} since the last audit:*`,
      ...critical.slice(0, 3).map((change) => `• ${esc(change.title)}${change.after ? ` (${esc(change.after)})` : ""}`),
      ""
    );
    return {
      text: `Critical SEO change on ${site}: ${critical[0].title}`,
      header: `Critical SEO change on ${site}`,
      body: lines.join("\n"),
      action: { url: reportUrl, label: "Open the report" }
    };
  }
  const alarming = Boolean(delta && delta.newIssuesCount && delta.newIssuesCount > 0);
  return {
    text: `${alarming ? "New problems found" : "Audit finished"} on ${site}: score ${report.score ?? "–"}`,
    header: `${alarming ? "New SEO problems on" : "Audit finished for"} ${site}`,
    body: lines.join("\n"),
    action: { url: reportUrl, label: "Open the report" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function auditFailed(data, origin) {
  const site = host(data.audit?.url);
  return {
    text: `Audit failed for ${site}`,
    header: `Audit failed for ${site}`,
    body: esc(data.error || data.audit?.error || "The audit could not finish."),
    action: { url: `${origin}/beta`, label: "Open SEO Fix Kit" }
  };
}

/** @type {Record<string, string>} */
const REPAIR_HEADERS = {
  "repair_action.drafted": "Fix drafted",
  "repair_action.approved": "Fix approved",
  "repair_action.applied": "Fix applied, waiting for a rerun",
  "repair_action.fixed": "Fix confirmed by rerun",
  "repair_action.regressed": "A fixed problem is back",
  "repair_action.client_approved": "Your client approved a fix",
  "repair_action.client_rejected": "Your client rejected a fix"
};

/** @param {SlackEventData} data
 * @param {string} origin */
function contentGradeDropped(data, origin) {
  const drops = /** @type {Array<{ url: string, query: string, score: number, previous_score: number }>} */ (
    /** @type {unknown} */ (Array.isArray(data.drops) ? data.drops : [])
  );
  const header = `${plural(drops.length, "page")} fell behind the top results on ${esc(data.site?.host || "")}`;
  return {
    text: header,
    header,
    body: drops
      .slice(0, 5)
      .map((row) => `• ${esc(row.url)} ("${esc(row.query)}"): ${row.previous_score} → ${row.score}`)
      .join("\n"),
    action: { url: `${origin}/beta`, label: "Open the inventory" }
  };
}

/** @param {string} eventType
 * @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function repairAction(eventType, data, origin) {
  /** @type {SlackRepairAction} */
  const action = data.repair_action || {};
  const site = host(data.report?.url || action.page_url);
  const title = action.issue_title || "A repair";
  const page = action.page_label || action.page_url || "";
  const path = action.report_path || (action.report_id ? `/beta/reports/${action.report_id}` : "/beta");
  return {
    text: `${REPAIR_HEADERS[eventType]} on ${site}: ${title}`,
    header: `${REPAIR_HEADERS[eventType]} on ${site}`,
    body: `*${esc(title)}*${page ? `\n${esc(page)}` : ""}`,
    action: { url: `${origin}${path}`, label: "Open the report" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function rankDropped(data, origin) {
  const site = host(data.url);
  /** @type {Array<{ keyword: string, from: number, to: number, depth?: number }>} */
  const drops = Array.isArray(data.drops) ? data.drops : [];
  /** @type {Array<{ keyword: string, from: number, to: number, depth?: number, band?: number }>} */
  const left = (Array.isArray(data.left) ? data.left : []).filter(
    (row) => !drops.some((drop) => drop.keyword === row.keyword)
  );
  const engine = data.engine === "bing" ? "Bing" : data.engine === "yahoo" ? "Yahoo" : "Google";
  const header = `${plural(drops.length + left.length, "keyword")} dropped on ${engine} for ${site}`;
  return {
    text: header,
    header,
    body: [
      ...drops
        .slice(0, 5)
        .map(
          (row) =>
            `• ${esc(row.keyword)}: #${row.from} → ${row.to ? `#${row.to}` : `out of the top ${row.depth || 10}`}`
        ),
      ...left
        .slice(0, 5)
        .map(
          (row) =>
            `• ${esc(row.keyword)} left the top ${row.band}: #${row.from} → ${row.to ? `#${row.to}` : `out of the top ${row.depth || 10}`}`
        ),
      ...(data.google_update?.name
        ? [
            "",
            data.google_update.end
              ? `Google's ${esc(data.google_update.name)} ran ${esc(data.google_update.start)} to ${esc(data.google_update.end)}.`
              : `Google's ${esc(data.google_update.name)} has been rolling out since ${esc(data.google_update.start)}.`,
            ...(data.google_updates || [])
              .filter((entry) => entry?.name && entry.name !== data.google_update?.name)
              .map((entry) =>
                entry.end
                  ? `Google's ${esc(entry.name)} (${esc(entry.start)} to ${esc(entry.end)}) overlapped too.`
                  : `Google's ${esc(entry.name)}, rolling out since ${esc(entry.start)}, overlapped too.`
              )
          ]
        : [])
    ].join("\n"),
    action: {
      url: data.report_id ? `${origin}/beta/reports/${data.report_id}` : `${origin}/beta`,
      label: "Open the report"
    }
  };
}

/** @param {string} eventType
 * @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function largeCrawl(eventType, data, origin) {
  const crawl = data.large_crawl || {};
  const site = host(crawl.url || crawl.target_url);
  const header =
    eventType === "large_crawl.ready_to_merge" ? `Large crawl finished for ${site}` : `Large crawl started for ${site}`;
  return { text: header, header, body: "", action: { url: `${origin}/beta`, label: "Open SEO Fix Kit" } };
}

/** @param {SlackEventData} data
 * @param {string} origin
 */
function commentMentioned(data, origin) {
  const comment = data.comment || {};
  const who = (comment.mentioned || []).join(", ") || "a teammate";
  const header = `${comment.author || "A teammate"} mentioned ${who}`;
  const url = String(comment.url || "");
  return {
    text: `${header} on ${comment.issue_title || "a problem"}`,
    header,
    body: `*${esc(comment.issue_title || "A problem")}*\n${esc(comment.body || "")}`,
    action: { url: url.startsWith(`${origin}/`) ? url : `${origin}/beta`, label: "Reply" }
  };
}

/** @param {string} eventType
 * @param {SlackEventData} data
 * @param {string} origin
 */
function agencyEvent(eventType, data, origin) {
  const host = data.site?.host || "a client";
  const who = data.client_name || host;
  if (eventType === "proposal.viewed") {
    const header = `${who} opened your proposal`;
    return {
      text: `${header}: ${data.title || ""}`,
      header,
      body: `*${esc(data.title || "Proposal")}*\nA good moment to follow up.`,
      action: { url: `${origin}/beta/agency`, label: "Open proposals" }
    };
  }
  if (eventType === "portal.comment") {
    const header = `${data.client_email || "Your client"} commented on ${host}`;
    return {
      text: `${header}: ${data.issue_title || ""}`,
      header,
      body: `*${esc(data.issue_title || "A problem")}*\n${esc(data.body || "")}`,
      action: {
        url: data.report_id ? `${origin}/beta/reports/${encodeURIComponent(data.report_id)}#repair` : `${origin}/beta`,
        label: "Reply"
      }
    };
  }
  const header = `Report sent to ${who}`;
  const sent = (data.sent_to || []).join(", ");
  const scoreText = data.served_error ? "not scored: the site showed an error page" : `score ${data.score ?? "?"}`;
  return {
    text: `${header} (${scoreText})`,
    header,
    body: `${scoreText[0].toUpperCase()}${scoreText.slice(1)}${sent ? ` · sent to ${esc(sent)}` : ""}`,
    action: {
      url: String(data.share_url || "").startsWith("https://") ? String(data.share_url) : `${origin}/beta/agency`,
      label: "Open the report"
    }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 */
function leadCreated(data, origin) {
  const lead = data.lead || {};
  const header = `New lead: ${host(lead.url)} scored ${Number(lead.score) || 0}/100`;
  return {
    text: header,
    header,
    body: esc(lead.email || ""),
    action: { url: `${origin}/beta/agency`, label: "Open your leads" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function aiCitationLost(data, origin) {
  const site = esc(data.site?.host || "your site");
  const lost = Array.isArray(data.lost) ? data.lost : [];
  const count = Math.max(Number(data.lost_count) || 0, lost.length);
  const header = `${data.site?.host || "Your site"} lost ${count} AI citation${count === 1 ? "" : "s"}`;
  const byPrompt = new Map();
  for (const row of lost) {
    const group = byPrompt.get(row.prompt) || { sources: [], replacedBy: new Set() };
    const label = row.label || row.source;
    if (label && !group.sources.includes(label)) group.sources.push(label);
    for (const host of row.replacedBy || []) group.replacedBy.add(host);
    byPrompt.set(row.prompt, group);
  }
  const groups = [...byPrompt.entries()];
  const lines = groups.slice(0, 5).map(([prompt, group]) => {
    const names =
      group.sources.length > 1
        ? `${group.sources.slice(0, -1).join(", ")} and ${group.sources.at(-1)}`
        : group.sources[0] || "AI";
    const verb = group.sources.length > 1 ? "no longer cite" : "no longer cites";
    const now = [...group.replacedBy].slice(0, 3);
    return `• ${esc(names)} ${verb} ${site} for “${esc(prompt)}”${now.length ? `; now cites ${esc(now.join(", "))}` : ""}`;
  });
  if (groups.length > 5) lines.push(`• and ${groups.length - 5} more question${groups.length - 5 === 1 ? "" : "s"}`);
  return {
    text: header,
    header,
    body: lines.join("\n"),
    action: { url: `${origin}/beta/ai-visibility`, label: "Open AI visibility" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function aiSentimentDropped(data, origin) {
  const drop = data.sentiment || {};
  const header = `AI answers about ${data.site?.host || "your site"} turned more negative`;
  const lines = [
    `• ${drop.before}% → ${drop.now}% of answers negative or mixed`,
    ...(Array.isArray(drop.engines) ? drop.engines : [])
      .slice(0, 3)
      .map((row) => `• ${esc(row.label || row.engine)}: ${row.before}% → ${row.now}%`),
    ...(drop.topNegativeAspect ? [`• Most negative topic: ${esc(drop.topNegativeAspect.label)}`] : [])
  ];
  return {
    text: header,
    header,
    body: lines.join("\n"),
    action: { url: `${origin}/beta/ai-visibility`, label: "See what drives it" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function aiVisibilityDropped(data, origin) {
  const drop = data.visibility || {};
  const rivals = Array.isArray(drop.overtakenBy) ? drop.overtakenBy : [];
  const host = data.site?.host || "your site";
  const header =
    drop.mentionDrop || !rivals.length
      ? `AI answers name ${host} less often`
      : `${rivals[0].name || "A competitor"} overtook ${host} in AI answers`;
  const lines = [
    ...(drop.mentionDrop ? [`• Named in ${drop.before}% → ${drop.now}% of answers`] : []),
    ...rivals
      .slice(0, 3)
      .map(
        (row) => `• ${esc(row.name || "")}: ${row.before}% → ${row.now}% share of voice (you: ${drop.share?.now ?? 0}%)`
      )
  ];
  return {
    text: header,
    header,
    body: lines.join("\n"),
    action: { url: `${origin}/beta/ai-visibility`, label: "See what changed" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function aiAreaDropped(data, origin) {
  const areas = Array.isArray(data.areas) ? data.areas : [];
  const header = `AI answers name ${data.site?.host || "your site"} less in ${areas.length} area${areas.length === 1 ? "" : "s"}`;
  return {
    text: header,
    header,
    body: [
      ...areas.slice(0, 5).map((row) => `• ${esc(row.area)}: ${row.before}% → ${row.now}% of answers`),
      ...(Array.isArray(data.visibility?.overtakenBy) ? data.visibility.overtakenBy : [])
        .slice(0, 3)
        .map(
          (row) =>
            `• ${esc(row.name || "")} overtook you: ${row.before}% → ${row.now}% share of voice (you: ${data.visibility?.share?.now ?? 0}%)`
        )
    ].join("\n"),
    action: { url: `${origin}/beta/ai-visibility`, label: "Open AI visibility" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function trafficDropped(data, origin) {
  /** @type {SlackTrafficDrop} */
  const drop = data.traffic_drop || {};
  const site = drop.site || "your site";
  const header = `Search clicks fell ${drop.click_drop_percent ?? 0}% on ${site}`;
  const range = drop.start_day && drop.start_day !== drop.day ? `${drop.start_day} to ${drop.day}` : drop.day || "";
  const lines = [
    `*${drop.clicks ?? 0} ${forCount(drop.clicks, "click", "clicks")}* on ${esc(range)}, against about ${drop.baseline_clicks ?? 0} on the same weekdays in recent weeks.`
  ];
  const causes = drop.likely_causes || [];
  if (causes.length) lines.push("", "*What we can see:*", ...causes.slice(0, 4).map((line) => `• ${esc(line)}`));
  const losses = [
    ...(drop.top_pages || [])
      .slice(0, 3)
      .map(
        (row) =>
          `• ${esc(row.page)}: ${row.clicks_before} to ${row.clicks_after} ${forCount(row.clicks_after, "click", "clicks")}`
      ),
    ...(drop.top_queries || [])
      .slice(0, 3)
      .map(
        (row) =>
          `• "${esc(row.query)}": ${row.clicks_before} to ${row.clicks_after} ${forCount(row.clicks_after, "click", "clicks")}`
      )
  ];
  if (losses.length) lines.push("", "*Biggest losses:*", ...losses);
  return {
    text: header,
    header,
    body: lines.join("\n"),
    action: { url: `${origin}/beta/sites`, label: "See your sites" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function siteExpiring(data, origin) {
  const days = Number(data.days_left ?? 0);
  const when = days < 0 ? "has expired" : days === 0 ? "expires today" : `expires in ${plural(days, "day")}`;
  const date = String(data.expires_at || "").slice(0, 10);
  const header =
    data.kind === "domain"
      ? `Domain ${data.domain || host(data.site?.url)} ${when}`
      : `SSL certificate for ${data.site?.host || host(data.site?.url)} ${when}`;
  const body =
    data.kind === "domain"
      ? `Renew it with your registrar before ${esc(date)}, or check that auto-renew is on.`
      : `No renewed certificate found. It runs out on ${esc(date)}.`;
  return { text: header, header, body, action: { url: `${origin}/beta/sites`, label: "See your sites" } };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function postLost(data, origin) {
  const posts = Array.isArray(data.posts) ? data.posts : [];
  const header = `${plural(posts.length, "post")} for ${data.site?.host || "your site"} stopped linking to you`;
  return {
    text: header,
    header,
    body: posts
      .slice(0, 5)
      .map(
        (row) =>
          `• ${esc(row.label || "")} for "${esc(row.keyword || "")}": ${esc(row.status_label || "")}. ${row.post_url || ""}`
      )
      .join("\n"),
    action: { url: `${origin}/beta/reports`, label: "Open your reports" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function crawlersSilent(data, origin) {
  const crawlers = data.crawlers || [];
  const site = data.site?.host || host(data.site?.url) || "your site";
  const header =
    crawlers.length === 1
      ? `${crawlers[0].crawler} stopped visiting ${site}`
      : `${crawlers.length} crawlers stopped visiting ${site}`;
  const lines = crawlers.map(
    (row) =>
      `• *${esc(row.crawler || "")}*: about ${row.daily_before ?? 0} visits a day before, none since ${esc(row.last_day || "")}.`
  );
  lines.push(
    "",
    crawlers.some((row) => row.snippet_still_sending)
      ? "Other crawlers still arrive, so check firewall or bot rules, robots.txt and server errors."
      : "No crawler visits arrived at all, so check the snippet is still installed."
  );
  return {
    text: header,
    header,
    body: lines.join("\n"),
    action: { url: `${origin}/beta/sites`, label: "See crawler visits" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function connectionBroken(data, origin) {
  const service = data.connection?.service || "A connected account";
  const header = `${service} disconnected from SEO Fix Kit`;
  const reason = data.connection?.reason ? `${esc(data.connection.reason)}\n` : "";
  return {
    text: header,
    header,
    body: `${reason}Audits, alerts and scheduled client reports go out without this data until you reconnect.`,
    action: { url: `${origin}/beta/sites`, label: "Reconnect" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function pageCriticalChange(data, origin) {
  const site = host(data.url);
  const changes = Array.isArray(data.critical) ? data.critical : [];
  const count = Number(data.critical_count || changes.length || 1);
  const header = `${plural(count, "critical SEO change")} on ${site}`;
  const body = changes
    .slice(0, 5)
    .map((change) => `• ${esc(change.title || "Change")}${change.after ? `: ${esc(change.after)}` : ""}`)
    .join("\n");
  return {
    text: header,
    header,
    body,
    action: {
      url: data.report_id ? `${origin}/beta/reports/${encodeURIComponent(data.report_id)}` : `${origin}/beta`,
      label: data.report_id ? "Open the report" : "Open SEO Fix Kit"
    }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function reviewLowStar(data, origin) {
  const reviews = data.reviews || [];
  const site = data.site?.host || "your site";
  const where =
    new Map([
      ["facebook", "Facebook"],
      ["tripadvisor", "Tripadvisor"],
      ["trustpilot", "Trustpilot"]
    ]).get(String(data.source || "")) || "Google";
  const header =
    reviews.length === 1
      ? `A new low-star ${where} review for ${site}`
      : `${reviews.length} new low-star ${where} reviews for ${site}`;
  const body = reviews
    .slice(0, 5)
    .map((review) => {
      const words = String(review.comment || "No text, rating only.").replace(/\s+/g, " ");
      return `• ${review.stars ?? 0}★ ${esc(review.reviewer || "A customer")}: ${esc(words.length > 200 ? `${words.slice(0, 200)}…` : words)}`;
    })
    .join("\n");
  return { text: header, header, body, action: { url: `${origin}/beta/sites`, label: "Draft a reply" } };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function listingStatusChanged(data, origin) {
  const site = data.site?.host || "your site";
  const changes = (data.locations || []).map((row) => ({
    name: String(row.name || ""),
    title: String(row.title || ""),
    state: String(row.state || "unknown"),
    previous: String(row.previous || "")
  }));
  const { subject, lines } = statusAlertText(
    site,
    changes.length ? changes : [{ name: "", title: site, state: "unknown", previous: "" }]
  );
  return {
    text: subject,
    header: subject,
    body: lines.map((/** @type {string} */ line) => `• ${esc(line)}`).join("\n"),
    action: { url: `${origin}/beta/sites`, label: "See what to do" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function reviewReplyRejected(data, origin) {
  const site = data.site?.host || "your site";
  const header = `Automatic review replies paused for ${site}`;
  const body = `Google rejected an automatic reply on ${esc(site)}, so we paused automatic replies. Rewrite it and turn them back on.`;
  return {
    text: header,
    header,
    body,
    action: { url: data.dashboard_url || `${origin}/beta/sites`, label: "Rewrite the reply" }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function linkLost(data, origin) {
  const links = data.links || [];
  const site = data.site?.host || "your site";
  const profile = data.source === "profile";
  const header = profile
    ? links.length === 1
      ? `${site} lost a strong link from ${links[0].domain || "a site"}`
      : `${site} lost ${links.length} strong links`
    : links.length === 1
      ? `A link you won for ${site} is gone`
      : `${links.length} links you won for ${site} are gone`;
  const reasons = new Map([
    ["missing", "link removed"],
    ["page-gone", "page gone"],
    ["nofollow", "now nofollow"],
    ["noindex", "page noindexed"],
    ["redirected", "page redirects elsewhere"],
    ["link-removed", "link taken out"],
    ["now-nofollow", "link made nofollow"]
  ]);
  const body = links
    .slice(0, 8)
    .map(
      (row) =>
        `• ${esc(row.domain || "")}: ${reasons.get(String(row.reason || "")) || esc(row.reason || "")} on ${esc(row.page || "")}${row.contact ? ` (contact ${esc(row.contact)})` : ""}`
    )
    .join("\n");
  return { text: header, header, body, action: { url: `${origin}/beta/sites`, label: "See your links" } };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function linkGained(data, origin) {
  const links = data.links || [];
  const site = data.site?.host || "your site";
  const header =
    links.length === 1
      ? `${site} got a new link from ${links[0].domain || "a site"}`
      : `${site} got ${links.length} new links`;
  const body = links
    .slice(0, 8)
    .map(
      (row) =>
        `• ${esc(row.domain || "")}${row.regained ? " (won back)" : ""}${row.nofollow ? " (nofollow)" : ""}: ${esc(row.page || "")}${row.anchor ? ` "${esc(row.anchor)}"` : ""}${Number(row.pages) > 1 ? ` (+${Number(row.pages) - 1} more pages)` : ""}`
    )
    .join("\n");
  return { text: header, header, body, action: { url: `${origin}/beta/sites`, label: "See your links" } };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function rankImproved(data, origin) {
  const site = host(data.url);
  /** @type {Array<{ keyword: string, from: number, to: number, band?: number }>} */
  const entered = Array.isArray(data.entered) ? data.entered : [];
  /** @type {Array<{ keyword: string, from: number, to: number }>} */
  const gained = (Array.isArray(data.gained) ? data.gained : []).filter(
    (row) => !entered.some((item) => item.keyword === row.keyword)
  );
  const from = (/** @type {{ from: number }} */ row) => (row.from ? `#${row.from}` : "unranked");
  const engine = data.engine === "bing" ? "Bing" : data.engine === "yahoo" ? "Yahoo" : "Google";
  const header = `${plural(entered.length + gained.length, "keyword")} moved up on ${engine} for ${site}`;
  return {
    text: header,
    header,
    body: [
      ...entered
        .slice(0, 5)
        .map((row) => `• ${esc(row.keyword)} entered the top ${row.band}: ${from(row)} → #${row.to}`),
      ...gained.slice(0, 5).map((row) => `• ${esc(row.keyword)}: ${from(row)} → #${row.to}`)
    ].join("\n"),
    action: {
      url: data.report_id ? `${origin}/beta/reports/${data.report_id}` : `${origin}/beta`,
      label: "Open the report"
    }
  };
}

/** @param {SlackEventData} data
 * @param {string} origin
 * @returns {{ text: string, header: string, body: string, action: { url: string, label: string } }}
 */
function rankPageChanged(data, origin) {
  const site = host(data.url);
  /** @type {Array<{ keyword: string, to: number, url: string, from_url: string }>} */
  const changes = Array.isArray(data.changes) ? data.changes : [];
  const header = `${plural(changes.length, "keyword")} ${forCount(changes.length, "now ranks", "now rank")} a different page for ${site}`;
  return {
    text: header,
    header,
    body: changes
      .slice(0, 5)
      .map((row) => `• ${esc(row.keyword)} (#${row.to}): ${esc(row.from_url)} → ${esc(row.url)}`)
      .join("\n"),
    action: {
      url: data.report_id ? `${origin}/beta/reports/${data.report_id}` : `${origin}/beta`,
      label: "Open the report"
    }
  };
}

/** @param {string} eventType
 * @param {SlackEventData} [data]
 * @param {string} [origin]
 */
export function alertParts(eventType, data = {}, origin = "https://seofixkit.com") {
  const base = String(origin).replace(/\/+$/, "");
  if (eventType === "lead.created") return leadCreated(data, base);
  if (eventType === "ai_visibility.citation_lost") return aiCitationLost(data, base);
  if (eventType === "ai_visibility.dropped") return aiVisibilityDropped(data, base);
  if (eventType === "ai_visibility.area_dropped") return aiAreaDropped(data, base);
  if (eventType === "ai_visibility.sentiment_dropped") return aiSentimentDropped(data, base);
  if (eventType === "rank.dropped") return rankDropped(data, base);
  if (eventType === "rank.improved") return rankImproved(data, base);
  if (eventType === "rank.page_changed") return rankPageChanged(data, base);
  if (eventType === "content.grade_dropped") return contentGradeDropped(data, base);
  if (eventType === "traffic.dropped") return trafficDropped(data, base);
  if (eventType === "crawlers.silent") return crawlersSilent(data, base);
  if (eventType === "connection.broken") return connectionBroken(data, base);
  if (eventType === "post_stack.post_lost") return postLost(data, base);
  if (eventType === "review.low_star") return reviewLowStar(data, base);
  if (eventType === "review.reply_rejected") return reviewReplyRejected(data, base);
  if (eventType === "link.lost") return linkLost(data, base);
  if (eventType === "link.gained") return linkGained(data, base);
  if (eventType === "listing.status_changed") return listingStatusChanged(data, base);
  if (eventType === "comment.mentioned") return commentMentioned(data, base);
  if (eventType === "page.critical_change") return pageCriticalChange(data, base);
  if (["client_report.sent", "proposal.viewed", "portal.comment"].includes(eventType))
    return agencyEvent(eventType, data, base);
  return eventType.startsWith("repair_action.")
    ? repairAction(eventType, data, base)
    : eventType === "audit.completed"
      ? auditCompleted(data, base)
      : eventType === "audit.failed"
        ? auditFailed(data, base)
        : eventType === "site.expiring"
          ? siteExpiring(data, base)
          : largeCrawl(eventType, data, base);
}

const SLACK_SECTION_LIMIT = 3000;

/** @param {string} body */
const slackSection = (body) =>
  body.length <= SLACK_SECTION_LIMIT
    ? body
    : `${body.slice(0, SLACK_SECTION_LIMIT - 1).replace(/(&[a-z]*|<[^>]*|[\ud800-\udbff])$/, "")}…`;

/** @param {string} eventType
 * @param {SlackEventData} [data]
 * @param {string} [origin]
 */
export function slackMessage(eventType, data = {}, origin = "https://seofixkit.com") {
  const message = alertParts(eventType, data, origin);
  /** @type {Array<{ type: string, text?: { type: string, text: string, emoji?: boolean }, elements?: { type: string, text: string }[] }>} */
  const blocks = [{ type: "header", text: { type: "plain_text", text: message.header.slice(0, 150), emoji: false } }];
  if (message.body) blocks.push({ type: "section", text: { type: "mrkdwn", text: slackSection(message.body) } });
  blocks.push({
    type: "context",
    elements: [{ type: "mrkdwn", text: `${link(message.action.url, message.action.label)} · SEO Fix Kit` }]
  });
  return { text: message.text, blocks };
}

/** @param {string} [origin]
 */
export function slackConnectedMessage(origin = "https://seofixkit.com") {
  const base = String(origin).replace(/\/+$/, "");
  return {
    text: "SEO Fix Kit alerts are connected to this channel.",
    blocks: [
      {
        type: "section",
        text: {
          type: "mrkdwn",
          text: "*SEO Fix Kit alerts are connected to this channel.*\nYou’ll hear when an audit finishes or fails, when a rerun confirms a fix, when a fixed problem comes back, and when search clicks drop."
        }
      },
      { type: "context", elements: [{ type: "mrkdwn", text: `${link(`${base}/beta`, "Open SEO Fix Kit")}` }] }
    ]
  };
}

/** @param {string} mrkdwn
 * @param {boolean} doubleStars
 * @returns {string}
 */
function fromMrkdwn(mrkdwn, doubleStars) {
  const text = String(mrkdwn || "")
    .replace(/<([^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
  return doubleStars ? text.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1**$2**") : text;
}

/** @param {string} kind
 * @param {{ text: string, header: string, body: string, action: { url: string, label: string } }} message
 */
function chatPayload(kind, message) {
  const unlinked = (/** @type {string} */ text) => text.replace(/\]\(/g, "]\u200b(");
  if (kind === "discord") {
    return {
      content: message.text.slice(0, 1900),
      allowed_mentions: { parse: [] },
      embeds: [
        {
          title: message.header.slice(0, 250),
          url: message.action.url,
          description: unlinked(fromMrkdwn(message.body, true)).slice(0, 4000),
          footer: { text: "SEO Fix Kit" }
        }
      ]
    };
  }
  if (kind === "googlechat") {
    const plain = (/** @type {string} */ text) => text.replace(/<(?=[^\s=])/g, "‹");
    return {
      text: `*${plain(message.header)}*${message.body ? `\n${plain(fromMrkdwn(message.body, false))}` : ""}\n<${message.action.url}|${message.action.label.replace(/[|>]/g, "")}>`
    };
  }
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: message.header, weight: "Bolder", size: "Medium", wrap: true },
            ...(message.body ? [{ type: "TextBlock", text: unlinked(fromMrkdwn(message.body, true)), wrap: true }] : [])
          ],
          actions: [{ type: "Action.OpenUrl", title: message.action.label, url: message.action.url }]
        }
      }
    ]
  };
}

/** @param {string} kind
 * @param {string} eventType
 * @param {SlackEventData} [data]
 * @param {string} [origin]
 */
export function chatMessage(kind, eventType, data = {}, origin = "https://seofixkit.com") {
  if (eventType === "webhook.test") return chatConnectedMessage(kind, origin);
  if (kind === "slack") return slackMessage(eventType, data, origin);
  return chatPayload(kind, alertParts(eventType, data, origin));
}

/** @param {string} kind
 * @param {string} [origin]
 */
export function chatConnectedMessage(kind, origin = "https://seofixkit.com") {
  if (kind === "slack") return slackConnectedMessage(origin);
  const base = String(origin).replace(/\/+$/, "");
  return chatPayload(kind, {
    text: "SEO Fix Kit alerts are connected.",
    header: "SEO Fix Kit alerts are connected",
    body: "You’ll hear when an audit finishes or fails, when a rerun confirms a fix, when a fixed problem comes back, and when search clicks drop.",
    action: { url: `${base}/beta`, label: "Open SEO Fix Kit" }
  });
}
