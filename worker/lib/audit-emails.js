import { zonedDay } from "../../shared/team-access.js";
import {
  EMAIL_COLORS,
  emailButton,
  emailCallout,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailList,
  emailSubheading
} from "../../shared/email-layout.js";
import { cleanTimeZone } from "../../shared/client-locale.js";
import { teaserSummary } from "../../shared/report-teaser.js";
import { workspaceSettings } from "./workspace-settings.js";
import { hasFullReportAccess } from "./plan-access.js";
import { issuePatternKey } from "../../shared/fix-patterns.js";
import { escapeHtml } from "../../shared/html.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { normalizeEmail, randomHex } from "./text.js";
import { plural, signed } from "../../shared/text.js";

const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };
const { ink: INK, muted: MUTED, accent: GOOD, bad: BAD, line: LINE, tint: TINT } = EMAIL_COLORS;
const toneClass = (color) => (color === GOOD ? "sfk-accent" : color === BAD ? "sfk-bad" : "sfk-ink");

async function emailPreferencesFor(env, ownerEmail) {
  const email = normalizeEmail(ownerEmail);
  if (!email) return null;
  const select = () =>
    env.WAITLIST_DB.prepare(
      `SELECT owner_email, audit_emails, team_due_emails, lost_link_emails, unsubscribe_token FROM email_preferences WHERE owner_email = ?
        LIMIT 1`
    )
      .bind(email)
      .first();
  const existing = await select();
  if (existing) return preferenceResponse(existing);
  const now = new Date().toISOString();
  await env.WAITLIST_DB.prepare(
    `INSERT INTO email_preferences (owner_email, audit_emails, unsubscribe_token, created_at, updated_at) VALUES (?,
      'on', ?, ?, ?) ON CONFLICT(owner_email) DO NOTHING`
  )
    .bind(email, randomHex(24), now, now)
    .run();
  return preferenceResponse(await select());
}

const preferenceResponse = (row) => ({
  ownerEmail: row.owner_email,
  auditEmails: row.audit_emails !== "off",
  teamDueEmails: row.team_due_emails !== "off",
  lostLinkEmails: row.lost_link_emails !== "off",
  unsubscribeToken: row.unsubscribe_token
});

async function setAuditEmails(env, ownerEmail, enabled) {
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences) return null;
  await env.WAITLIST_DB.prepare(`UPDATE email_preferences SET audit_emails = ?, updated_at = ? WHERE owner_email = ?`)
    .bind(enabled ? "on" : "off", new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, auditEmails: Boolean(enabled) };
}

async function setTeamDueEmails(env, email, enabled) {
  const preferences = await emailPreferencesFor(env, email);
  if (!preferences) return null;
  await env.WAITLIST_DB.prepare(
    `UPDATE email_preferences SET team_due_emails = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(enabled ? "on" : "off", new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, teamDueEmails: Boolean(enabled) };
}

async function setLostLinkEmails(env, ownerEmail, enabled) {
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences) return null;
  await env.WAITLIST_DB.prepare(
    `UPDATE email_preferences SET lost_link_emails = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(enabled ? "on" : "off", new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, lostLinkEmails: Boolean(enabled) };
}

async function preferencesForToken(env, token) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  const row = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, audit_emails, team_due_emails, lost_link_emails, unsubscribe_token FROM email_preferences WHERE
      unsubscribe_token = ? LIMIT 1`
  )
    .bind(token)
    .first();
  return row ? preferenceResponse(row) : null;
}

function shouldEmailAudit(job, report) {
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(job.owner_email || ""))) return false;
  if (job.access_mode === "api") return false;
  if (job.schedule_id) return true;
  if (Number(job.max_pages || 1) > 1) return true;
  if (Number(report.reportDelta?.pageChanges?.criticalCount || 0) > 0) return true;
  return report.reportDelta?.status !== "ready";
}

function reportHost(report, job) {
  try {
    return new URL(report.url || job.target_url).hostname.replace(/^www\./, "");
  } catch {
    return job.target_host || "your site";
  }
}

function topFixes(report) {
  const groups = new Map();
  for (const finding of report.findings || []) {
    if (!finding?.severity || finding.severity === "good" || finding.platformLimit) continue;
    const title = String(finding.title || "").trim();
    if (!title) continue;
    const key = issuePatternKey(title);
    const group = groups.get(key) || {
      title,
      key,
      severity: finding.severity,
      fix: String(finding.fix || "").trim(),
      pages: new Set()
    };
    if ((SEVERITY_RANK[finding.severity] ?? 3) < (SEVERITY_RANK[group.severity] ?? 3)) {
      group.severity = finding.severity;
    }
    group.pages.add(finding.pageUrl || report.url || "");
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3) || b.pages.size - a.pages.size)
    .slice(0, 3)
    .map(({ key, ...group }) => ({
      ...group,
      title: group.pages.size > 1 ? key : group.title,
      pageCount: group.pages.size
    }));
}

const lockedAreaLines = (report) =>
  teaserSummary(report).areas.map((row) => {
    const count = row.critical + row.warning + row.notice;
    return {
      title: `${plural(count, "problem")} in ${row.area}${row.critical ? ` (${row.critical} critical)` : ""}`,
      pageCount: 1,
      fix: ""
    };
  });

function uniqueTitles(issues = []) {
  const seen = new Set();
  const titles = [];
  for (const issue of issues) {
    const title = String(issue?.title || "").trim();
    if (!title || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
    if (titles.length === 3) break;
  }
  return titles;
}

async function overdueFixCount(env, ownerEmail, host, today = zonedDay()) {
  const bare = String(host || "").replace(/^www\./, "");
  if (!ownerEmail || !bare) return 0;
  try {
    const row = await env.WAITLIST_DB.prepare(
      `SELECT COUNT(*) AS count FROM issue_collaboration c JOIN audit_reports r ON r.id = c.report_id WHERE
        c.owner_email = ? AND r.target_host IN (?, ?) AND c.assignee_email IS NOT NULL AND c.assignee_email <> '' AND
        c.due_on IS NOT NULL AND c.due_on <> '' AND c.due_on < ? AND c.status NOT IN ('fixed', 'ignored')`
    )
      .bind(ownerEmail, bare, `www.${bare}`, today)
      .first();
    return Number(row?.count || 0);
  } catch {
    return 0;
  }
}

function formatNextCheck(value, { locale = "", timeZone = "" } = {}) {
  const zone = cleanTimeZone(timeZone);
  const tag = /^en(-|$)/.test(locale) ? locale : "en-US";
  const date = new Date(value);
  if (!zone) {
    return date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
  }
  const day = date.toLocaleDateString(tag, { weekday: "long", month: "long", day: "numeric", timeZone: zone });
  const time = new Intl.DateTimeFormat(tag, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short"
  }).format(date);
  return `${day}, ${time}`;
}

function buildAuditEmail({
  report,
  job,
  autoSchedule,
  appOrigin,
  unsubscribeUrl,
  locked,
  overdueCount = 0,
  regional = {}
}) {
  const host = reportHost(report, job);
  const scheduled = Boolean(job.schedule_id);
  const delta = report.reportDelta?.status === "ready" ? report.reportDelta : null;
  const summary = delta?.summary || {};
  const score = Math.round(Number(report.score || 0));
  const scoreDelta = Number(summary.scoreDelta || 0);
  const fixedCount = Number(summary.fixedIssuesCount || 0);
  const newCount = Number(summary.newIssuesCount || 0);
  const openCount = (report.findings || []).filter(
    (finding) => finding?.severity && finding.severity !== "good"
  ).length;
  const pagesScanned = Number(report.summary?.pagesScanned || report.pages?.length || 1);
  const reportUrl = `${appOrigin}${report.reportPath || `/beta/reports/${report.id || ""}`}`;
  const fixes = locked ? lockedAreaLines(report) : topFixes(report);
  const fixedTitles = locked ? [] : uniqueTitles(delta?.fixedIssues);
  const newTitles = locked ? [] : uniqueTitles(delta?.newIssues);
  const fixHeading = locked ? "Where the problems are" : delta ? "Fix next" : "Fix these first";

  const criticalChanges = delta?.pageChanges?.critical || [];
  const criticalCount = Number(delta?.pageChanges?.criticalCount || criticalChanges.length);
  const criticalLines = locked
    ? []
    : criticalChanges.slice(0, 5).map((change) => `${change.title}${change.after ? ` (${change.after})` : ""}`);

  const milestone = delta && scoreDelta > 0 ? [100, 90].find((mark) => score >= mark && score - scoreDelta < mark) : 0;

  let subject;
  let headline;
  if (criticalCount) {
    subject = `${host}: ${plural(criticalCount, "critical change")} since the last check`;
    headline = locked
      ? `${plural(criticalCount, "page")} on ${host} changed in a way that can drop it from Google.`
      : `${criticalChanges[0].title}. Check it before Google recrawls.`;
  } else if (milestone) {
    subject = milestone === 100 ? `${host} scored a perfect 100` : `${host} crossed 90: score ${score}`;
    headline =
      milestone === 100
        ? `A perfect 100 on ${host}. Every check passes.`
        : `${host} crossed 90. That puts it in top shape.`;
  } else if (delta && fixedCount > 0) {
    subject = `${host}: ${plural(fixedCount, "problem")} fixed, score ${score}`;
    headline = `Nice work. You fixed ${plural(fixedCount, "problem")} on ${host}.`;
  } else if (delta && newCount > 0) {
    subject = `${host}: ${plural(newCount, "new problem")} found`;
    headline = `${plural(newCount, "new problem")} showed up on ${host}.`;
  } else if (delta) {
    subject = scheduled ? `${host}: scheduled check done, score ${score}` : `${host}: rerun done, score ${score}`;
    headline = openCount ? `No change on ${host} since the last check.` : `${host} is still clean.`;
  } else {
    subject = `Your ${host} report is ready: score ${score}`;
    headline = openCount
      ? `${host} scored ${score}. Here’s what to fix first.`
      : `${host} scored ${score}. We found nothing to fix.`;
  }

  const kicker = scheduled ? "Scheduled check" : "Audit finished";
  const scoreNote = delta && scoreDelta ? ` (${signed(scoreDelta)} since last check)` : "";
  const stats = delta
    ? [
        ["Score", `${score}`, scoreDelta > 0 ? GOOD : scoreDelta < 0 ? BAD : INK, scoreDelta ? signed(scoreDelta) : ""],
        ["Fixed", String(fixedCount), fixedCount ? GOOD : INK, ""],
        ["New", String(newCount), newCount ? BAD : INK, ""],
        ["Still open", String(Number(summary.persistentIssuesCount || 0)), INK, ""]
      ]
    : [
        ["Score", `${score}`, INK, "out of 100"],
        ["Problems", String(openCount), openCount ? BAD : GOOD, ""],
        ["Pages checked", String(pagesScanned), INK, ""]
      ];

  const statCells = stats
    .map(
      ([label, value, color, note], index) =>
        `<td class="sfk-stat" style="${index ? `border-left:1px solid ${LINE};` : ""}padding:0 14px;vertical-align:top;width:${Math.floor(100 / stats.length)}%">` +
        `<div class="sfk-muted" style="color:${MUTED};font-size:12px;line-height:16px;white-space:nowrap">${escapeHtml(label)}</div>` +
        `<div class="sfk-stat-value ${toneClass(color)}" style="color:${color};font-size:26px;font-weight:650;letter-spacing:-0.02em;line-height:34px">${escapeHtml(value)}` +
        (note
          ? ` <span class="sfk-muted sfk-stat-note" style="color:${MUTED};font-size:12px;font-weight:500;letter-spacing:0;line-height:16px">${escapeHtml(note)}</span>`
          : "") +
        "</div></td>"
    )
    .join("");

  const listBlock = (title, items, tone, mark) =>
    items.length ? emailSubheading(title) + emailList(items, { mark, tone }) : "";

  const fixBlock = fixes.length
    ? emailSubheading(fixHeading) +
      fixes
        .map(
          (fix, index) =>
            `<div class="sfk-rule" style="border-top:1px solid ${LINE};padding:12px 0">` +
            `<p style="color:${INK};margin:0;font-size:15px;line-height:22px;font-weight:600">${index + 1}. ${escapeHtml(fix.title)}` +
            (fix.pageCount > 1
              ? ` <span class="sfk-muted" style="color:${MUTED};font-weight:400">· ${fix.pageCount} pages</span>`
              : "") +
            "</p>" +
            (fix.fix
              ? `<p class="sfk-muted" style="margin:4px 0 0;color:${MUTED};font-size:14px;line-height:21px">${escapeHtml(fix.fix.slice(0, 180))}</p>`
              : "") +
            "</div>"
        )
        .join("")
    : "";

  const nextCheck = autoSchedule?.next_run_at ? formatNextCheck(autoSchedule.next_run_at, regional) : "";
  const autoNote = nextCheck
    ? `Weekly checks are now on. We’ll check ${host} again on ${nextCheck} and email you what you fixed and what’s new.`
    : "";

  const overdueNote = overdueCount
    ? `${overdueCount === 1 ? "1 assigned fix is" : `${overdueCount} assigned fixes are`} overdue on ${host}.`
    : "";

  const why = scheduled
    ? `You get this because scheduled checks are on for ${host}.`
    : "You get this when an audit you started finishes.";

  const html = [
    emailEyebrow(kicker),
    emailHeading(headline),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 4px"><tr><td class="sfk-stats" bgcolor="${TINT}" style="background:${TINT};border-radius:12px;padding:16px 4px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${statCells}</tr></table>`,
    "</td></tr></table>",
    overdueNote ? emailCallout(escapeHtml(overdueNote)) : "",
    listBlock("Critical changes since last check", criticalLines, "bad", "!"),
    listBlock("Fixed since last check", fixedTitles, "accent", "✓"),
    listBlock("New since last check", newTitles, "bad", "!"),
    fixBlock,
    emailButton(reportUrl, "Open report"),
    autoNote ? emailCallout(`${escapeHtml(autoNote)} ${emailLink(`${appOrigin}/beta/sites`, "Change this")}.`) : "",
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: "Stop audit emails" })
  ].join("");

  const text = [
    `${kicker}: ${host}`,
    "",
    headline,
    "",
    `Score: ${score}${scoreNote}`,
    delta
      ? `Fixed: ${fixedCount} · New: ${newCount} · Still open: ${Number(summary.persistentIssuesCount || 0)}`
      : `Problems: ${openCount} · Pages checked: ${pagesScanned}`,
    ...(overdueNote ? ["", overdueNote] : []),
    ...(criticalLines.length
      ? ["", "Critical changes since last check:", ...criticalLines.map((line) => `- ${line}`)]
      : []),
    ...(fixedTitles.length ? ["", "Fixed since last check:", ...fixedTitles.map((title) => `- ${title}`)] : []),
    ...(newTitles.length ? ["", "New since last check:", ...newTitles.map((title) => `- ${title}`)] : []),
    ...(fixes.length ? ["", `${fixHeading}:`, ...fixes.map((fix, index) => `${index + 1}. ${fix.title}`)] : []),
    "",
    `Open the report: ${reportUrl}`,
    "",
    ...(autoNote ? [autoNote, `Change this: ${appOrigin}/beta/sites`, ""] : []),
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");

  const preheader = delta
    ? `Score ${score}${scoreNote}. ${plural(fixedCount, "fixed problem")}, ${plural(newCount, "new one")}.`
    : fixes.length
      ? `First fix: ${fixes[0].title}`
      : `Score ${score} across ${plural(pagesScanned, "page")}.`;

  return { subject, html, text, preheader, tag: scheduled ? "weekly-check" : "audit-ready" };
}

async function sendAuditCompletedEmail(env, { job, report, autoSchedule, appOrigin }) {
  try {
    if (!env.EMAIL || !emailSender(env)) return { sent: false, reason: "email-not-configured" };
    if (!shouldEmailAudit(job, report)) return { sent: false, reason: "not-needed" };
    const preferences = await emailPreferencesFor(env, job.owner_email);
    if (!preferences) return { sent: false, reason: "no-preferences" };
    if (!preferences.auditEmails) return { sent: false, reason: "unsubscribed" };
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const locked = !(await hasFullReportAccess(env, { ownerEmail: preferences.ownerEmail }, report.id || ""));
    const regional = await workspaceSettings(env, preferences.ownerEmail);
    const overdueCount = job.schedule_id
      ? await overdueFixCount(env, job.owner_email, reportHost(report, job), zonedDay(new Date(), regional.timeZone))
      : 0;
    const message = buildAuditEmail({
      report,
      job,
      autoSchedule,
      appOrigin,
      unsubscribeUrl,
      locked,
      overdueCount,
      regional
    });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return { sent: true, tag: message.tag };
  } catch (error) {
    console.error("Audit email failed", error);
    return { sent: false, reason: "error" };
  }
}

export {
  buildAuditEmail,
  emailPreferencesFor,
  overdueFixCount,
  preferencesForToken,
  sendAuditCompletedEmail,
  setAuditEmails,
  setLostLinkEmails,
  setTeamDueEmails
};
