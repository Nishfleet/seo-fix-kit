import { zonedDay } from "../../shared/team-access.js";
import {
  EMAIL_COLORS,
  EMAIL_NEW_COLORS,
  emailButton,
  emailCallout,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailList,
  emailPlain,
  emailSubheading,
  emailText
} from "../../shared/email-layout.js";
import { cleanTimeZone } from "../../shared/client-locale.js";
import { teaserSummary } from "../../shared/report-teaser.js";
import { workspaceSettings } from "./workspace-settings.js";
import { hasFullReportAccess } from "./plan-access.js";
import { issuePatternKey } from "../../shared/fix-patterns.js";
import { escapeHtml } from "../../shared/html.js";
import { emailSender } from "./email.js";
import { normalizeEmail, randomHex } from "./text.js";
import { signed } from "../../shared/text.js";
import { reportServedError } from "../../shared/served-error.js";
import { dictionaryFor, localizeEmail, same } from "./email-language.js";
import { EMAIL_LOOK } from "../../shared/new-look-switch.js";
import { siteKey } from "../../shared/chart-notes.js";
import { whatMoved } from "../../shared/what-moved.js";
import { siteNotes } from "./site-notes.js";
import { deliverAlertEmail } from "./alert-delivery.js";

/** @typedef {import("./email-language.js").Translator} Translator */
/** @typedef {import("../../shared/report-teaser.js").TeaserReport} TeaserReport */
/** @typedef {{ owner_email: string, audit_emails: string | null, marketing_emails: string | null, team_due_emails: string | null, lost_link_emails: string | null, new_link_emails: string | null, new_link_scope: string | null, unsubscribe_token: string }} EmailPreferenceRow An email_preferences row */
/** @typedef {{ owner_email?: string | null, access_mode?: string | null, schedule_id?: string | null, max_pages?: unknown, target_url?: string | null, target_host?: string | null }} AuditEmailJob The audit_jobs columns the audit email reads */
/** @typedef {{ severity?: string, title?: string, fix?: string, pageUrl?: string, platformLimit?: unknown, id?: string }} EmailFinding */
/** @typedef {{ title?: string, after?: string }} CriticalChange */
/** @typedef {{ status?: string, previous?: { id?: string } | null, summary?: { scoreDelta?: unknown, fixedIssuesCount?: unknown, newIssuesCount?: unknown, persistentIssuesCount?: unknown }, fixedIssues?: { title?: unknown }[], newIssues?: { title?: unknown }[], pageChanges?: { critical?: CriticalChange[], criticalCount?: unknown } }} EmailReportDelta */
/** @typedef {Omit<TeaserReport, "findings"> & { findings?: EmailFinding[], reportPath?: string, reportDelta?: EmailReportDelta | null }} AuditEmailReport The saved report fields the audit email reads */
/** @typedef {{ next_run_at?: string | null }} AutoSchedule The weekly check this audit just switched on */
/** @typedef {{ title: string, pageCount: number, fix: string }} FixLine */
/** @typedef {[label: string, value: string, color: string, note: string[] | ""]} StatCell */
/** @typedef {[title: string, items: string[], tone: "accent" | "bad", mark: string]} TitledList */

/** @type {Record<string, number>} */
const SEVERITY_RANK = { critical: 0, warning: 1, notice: 2 };
const { ink: INK, muted: MUTED, accent: GOOD, bad: BAD, line: LINE, tint: TINT } = EMAIL_COLORS;
const NL = EMAIL_NEW_COLORS;
/** @param {string} color */
const toneClass = (color) => (color === GOOD ? "sfk-accent" : color === BAD ? "sfk-bad" : "sfk-ink");

/** @param {Env} env @param {string | null | undefined} ownerEmail */
async function emailPreferencesFor(env, ownerEmail) {
  const email = normalizeEmail(ownerEmail);
  if (!email) return null;
  /** @returns {Promise<EmailPreferenceRow | null>} */
  const select = () =>
    env.WAITLIST_DB.prepare(
      `SELECT owner_email, audit_emails, marketing_emails, team_due_emails, lost_link_emails, new_link_emails,
      new_link_scope, unsubscribe_token FROM email_preferences WHERE owner_email = ?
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
  return preferenceResponse(/** @type {EmailPreferenceRow} inserted above, or already there */ (await select()));
}

/** @param {EmailPreferenceRow} row */
const preferenceResponse = (row) => ({
  ownerEmail: row.owner_email,
  auditEmails: row.audit_emails !== "off",
  marketingEmails: row.marketing_emails !== "off",
  teamDueEmails: row.team_due_emails !== "off",
  lostLinkEmails: row.lost_link_emails !== "off",
  newLinkEmails: row.new_link_emails !== "off",
  newLinkScope: /** @type {"all" | "strong"} */ (row.new_link_scope === "all" ? "all" : "strong"),
  unsubscribeToken: row.unsubscribe_token
});

/** @param {Env} env @param {string} ownerEmail @param {unknown} enabled */
async function setAuditEmails(env, ownerEmail, enabled) {
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences) return null;
  await env.WAITLIST_DB.prepare(`UPDATE email_preferences SET audit_emails = ?, updated_at = ? WHERE owner_email = ?`)
    .bind(enabled ? "on" : "off", new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, auditEmails: Boolean(enabled) };
}

/** @description The switch for marketing email (checkout reminders, upsell, win-back, nudges, launch and roadmap news, weekly tasks, feedback asks). It never touches service alerts or audit results, which `setAuditEmails` keeps.
 * @param {Env} env
 * @param {string} ownerEmail
 * @param {unknown} enabled
 */
async function setMarketingEmails(env, ownerEmail, enabled) {
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences) return null;
  await env.WAITLIST_DB.prepare(
    `UPDATE email_preferences SET marketing_emails = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(enabled ? "on" : "off", new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, marketingEmails: Boolean(enabled) };
}

/** @param {Env} env @param {string} email @param {unknown} enabled */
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

/** @param {Env} env @param {string} ownerEmail @param {unknown} enabled */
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

/** @param {Env} env @param {string} ownerEmail @param {{ enabled?: unknown, scope?: unknown }} change */
async function setNewLinkEmails(env, ownerEmail, { enabled, scope }) {
  const preferences = await emailPreferencesFor(env, ownerEmail);
  if (!preferences) return null;
  const next = {
    newLinkEmails: enabled === undefined ? preferences.newLinkEmails : Boolean(enabled),
    newLinkScope: /** @type {"all" | "strong"} */ (
      scope === undefined ? preferences.newLinkScope : scope === "all" ? "all" : "strong"
    )
  };
  await env.WAITLIST_DB.prepare(
    `UPDATE email_preferences SET new_link_emails = ?, new_link_scope = ?, updated_at = ? WHERE owner_email = ?`
  )
    .bind(next.newLinkEmails ? "on" : "off", next.newLinkScope, new Date().toISOString(), preferences.ownerEmail)
    .run();
  return { ...preferences, ...next };
}

/** @param {Env} env @param {string} token */
async function preferencesForToken(env, token) {
  if (!/^[a-f0-9]{48}$/.test(token)) return null;
  /** @type {EmailPreferenceRow | null} */
  const row = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, audit_emails, marketing_emails, team_due_emails, lost_link_emails, new_link_emails,
      new_link_scope, unsubscribe_token FROM email_preferences WHERE
      unsubscribe_token = ? LIMIT 1`
  )
    .bind(token)
    .first();
  return row ? preferenceResponse(row) : null;
}

/** @param {AuditEmailJob} job @param {AuditEmailReport} report */
function shouldEmailAudit(job, report) {
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(String(job.owner_email || ""))) return false;
  if (job.access_mode === "api") return false;
  if (job.schedule_id) return true;
  if (Number(job.max_pages || 1) > 1) return true;
  if (Number(report.reportDelta?.pageChanges?.criticalCount || 0) > 0) return true;
  return report.reportDelta?.status !== "ready";
}

/** @param {AuditEmailReport} report @param {AuditEmailJob} job @returns {string} */
function reportHost(report, job) {
  try {
    return new URL(report.url || job.target_url || "").hostname.replace(/^www\./, "");
  } catch {
    return job.target_host || "your site";
  }
}

/** @param {AuditEmailReport} report @returns {FixLine[]} */
function topFixes(report) {
  /** @type {Map<string, { title: string, key: string, severity: string, fix: string, pages: Set<string> }>} */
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

/** @param {{ area: string, critical: number, warning: number, notice: number }} row @param {(text: string) => string} t */
function lockedAreaLine({ area, critical, warning, notice }, t) {
  const count = critical + warning + notice;
  if (count === 1) return critical ? t(`${area}: 1 problem (1 critical)`) : t(`${area}: 1 problem`);
  return critical ? t(`${area}: ${count} problems (${critical} critical)`) : t(`${area}: ${count} problems`);
}

/** @param {AuditEmailReport} report @param {Translator} t @returns {FixLine[]} */
const lockedAreaLines = (report, t) =>
  teaserSummary(report).areas.map((row) => ({ title: lockedAreaLine(row, t), pageCount: 1, fix: "" }));

/** @param {{ title?: unknown }[]} [issues] */
function uniqueTitles(issues = []) {
  const seen = new Set();
  /** @type {string[]} */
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

/** @param {Env} env @param {string | null | undefined} ownerEmail @param {unknown} host @param {string} [today] */
async function overdueFixCount(env, ownerEmail, host, today = zonedDay()) {
  const bare = String(host || "").replace(/^www\./, "");
  if (!ownerEmail || !bare) return 0;
  try {
    /** @type {{ count: number } | null} */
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

/** @param {string} value
 * @param {{ locale?: string, timeZone?: string }} regional
 * @param {{ locale?: string }} [t] the email's translator, which carries the recipient's locale
 */
function formatNextCheck(value, { locale = "", timeZone = "" } = {}, t = same) {
  const zone = cleanTimeZone(timeZone) || "UTC";
  const tag = t.locale || (/^en(-|$)/.test(locale) ? locale : "en-GB");
  const date = new Date(value);
  /** @param {string} lang */
  const format = (lang) => {
    const day = date.toLocaleDateString(lang, {
      weekday: "long",
      month: /^en\b/i.test(lang) ? "short" : "long",
      day: "numeric",
      timeZone: zone
    });
    const time = new Intl.DateTimeFormat(lang, {
      hour: "numeric",
      minute: "2-digit",
      timeZone: zone,
      timeZoneName: "short"
    }).format(date);
    return `${day}, ${time}`;
  };
  try {
    return format(tag);
  } catch {
    return format("en-GB");
  }
}

/** @param {{ title?: string, after?: string }} change */
function criticalLine({ title = "", after = "" }) {
  const titleWords = title.split(" ");
  const afterWords = after.split(" ");
  let shared = 0;
  while (
    shared < afterWords.length - 1 &&
    afterWords.at(-1 - shared)?.toLowerCase() === titleWords.at(-1 - shared)?.toLowerCase()
  )
    shared += 1;
  const detail = shared >= 2 ? afterWords.slice(0, -shared).join(" ") : after;
  return `${title}${detail ? ` (${detail})` : ""}`;
}

/** @param {{ critical: number, host: string, title?: string, locked?: boolean }} change
 * @param {(text: string) => string} t
 */
function criticalCopy({ critical, host, title = "", locked }, t) {
  const subject =
    critical === 1
      ? t(`${host}: 1 critical change since the last check`)
      : t(`${host}: ${critical} critical changes since the last check`);
  if (!locked) return { subject, headline: t(`${title}. Check it before Google recrawls.`) };
  const headline =
    critical === 1
      ? t(`1 page on ${host} changed in a way that can drop it from Google.`)
      : t(`${critical} pages on ${host} changed in a way that can drop it from Google.`);
  return { subject, headline };
}

/** @param {string[] | ""} note */
const noteText = (note) => (note[1] ? `${note[0]} (${note[1]})` : note[0] || "");

/** @param {{ report: AuditEmailReport, job: AuditEmailJob, appOrigin: string, unsubscribeUrl: string, served: import("../../shared/served-error.js").ServedError, t?: Translator, look?: string }} input
 */
function buildServedErrorAuditEmail({ report, job, appOrigin, unsubscribeUrl, served, t = same, look = EMAIL_LOOK }) {
  const host = reportHost(report, job);
  const scheduled = Boolean(job.schedule_id);
  const reportUrl = `${appOrigin}${report.reportPath || `/beta/reports/${report.id || ""}`}`;
  const subject = t(`${served.title}, so ${host} wasn’t scored`);
  const headline = subject;
  const nothingChanged = t(
    "Nothing on the site was graded, so no problems were marked fixed or new. Your earlier reports are unchanged."
  );
  const nextStep = served.nextStep
    ? t(`Next step: ${served.nextStep}`)
    : t("Next step: Open the site in a browser to see what visitors get, fix it, then run the audit again.");
  const kicker = t(scheduled ? "Scheduled check" : "Audit finished");
  const kickerLine = scheduled ? t(`Scheduled check: ${host}`) : t(`Audit finished: ${host}`);
  const why = scheduled
    ? t(`You get this because scheduled checks are on for ${host}.`)
    : t("You get this when an audit you started finishes.");
  const copy = { open: t("Open report"), openText: t("Open the report"), stop: t("Stop audit emails") };
  const html = [
    emailEyebrow(kicker, "accent", { look }),
    emailHeading(headline, { look }),
    emailText(nothingChanged, { look }),
    nextStep ? emailCallout(escapeHtml(nextStep), { look }) : "",
    emailButton(reportUrl, copy.open, t, { look }),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: copy.stop, look })
  ].join("");
  const text = [
    kickerLine,
    "",
    headline,
    "",
    nothingChanged,
    ...(nextStep ? ["", nextStep] : []),
    "",
    `${copy.openText}: ${reportUrl}`,
    "",
    why,
    `${copy.stop}: ${unsubscribeUrl}`
  ].join("\n");
  return {
    subject,
    html,
    text,
    preheader: t(`Not scored: ${served.title}`),
    tag: scheduled ? "weekly-check" : "audit-ready"
  };
}

/** @param {{ report: AuditEmailReport, job: AuditEmailJob, autoSchedule?: AutoSchedule | null, appOrigin: string, unsubscribeUrl: string, locked?: boolean, overdueCount?: number, regional?: { locale?: string, timeZone?: string }, moved?: string[], t?: Translator, look?: string }} input */
function buildAuditEmail({
  report,
  job,
  autoSchedule,
  appOrigin,
  unsubscribeUrl,
  locked,
  overdueCount = 0,
  regional = {},
  moved = [],
  t = same,
  look = EMAIL_LOOK
}) {
  const served = reportServedError(report);
  if (served) return buildServedErrorAuditEmail({ report, job, appOrigin, unsubscribeUrl, served, t, look });
  const host = reportHost(report, job);
  const scheduled = Boolean(job.schedule_id);
  const delta = report.reportDelta?.status === "ready" ? report.reportDelta : null;
  const summary = delta?.summary || {};
  const score = Math.round(Number(report.score || 0));
  const scoreDelta = Number(summary.scoreDelta || 0);
  const fixedCount = Number(summary.fixedIssuesCount || 0);
  const newCount = Number(summary.newIssuesCount || 0);
  const stillOpen = Number(summary.persistentIssuesCount || 0);
  const openCount = (report.findings || []).filter(
    (finding) => finding?.severity && finding.severity !== "good"
  ).length;
  const pagesScanned = Number(report.summary?.pagesScanned || report.pages?.length || 1);
  const reportUrl = `${appOrigin}${report.reportPath || `/beta/reports/${report.id || ""}`}`;
  const fixes = locked ? lockedAreaLines(report, t) : topFixes(report);
  const fixedTitles = locked ? [] : uniqueTitles(delta?.fixedIssues);
  const newTitles = locked ? [] : uniqueTitles(delta?.newIssues);
  const fixHeading = t(locked ? "Where the problems are" : delta ? "Fix next" : "Fix these first");

  const criticalChanges = delta?.pageChanges?.critical || [];
  const criticalCount = Number(delta?.pageChanges?.criticalCount || criticalChanges.length);
  const criticalLines = locked ? [] : [...new Set(criticalChanges.map(criticalLine))].slice(0, 5);

  const milestone = delta && scoreDelta > 0 ? [100, 90].find((mark) => score >= mark && score - scoreDelta < mark) : 0;
  const change = signed(scoreDelta);

  /** @type {string} */
  let subject;
  /** @type {string} */
  let headline;
  if (criticalCount) {
    ({ subject, headline } = criticalCopy(
      { critical: criticalCount, host, title: criticalChanges[0]?.title, locked },
      t
    ));
  } else if (milestone) {
    const allClear = !openCount && !stillOpen;
    subject =
      milestone === 100
        ? allClear
          ? t(`${host} scored a perfect 100`)
          : t(`${host} scored 100`)
        : t(`${host} crossed 90: score ${score}`);
    headline =
      milestone === 100
        ? allClear
          ? t(`A perfect 100 on ${host}. Every check passes.`)
          : t(`${host} scored 100. Here’s what’s still open.`)
        : t(`${host} crossed 90. That puts it in top shape.`);
  } else if (delta && fixedCount > 0) {
    subject =
      fixedCount === 1
        ? t(`${host}: 1 problem fixed, score ${score}`)
        : t(`${host}: ${fixedCount} problems fixed, score ${score}`);
    headline =
      fixedCount === 1
        ? t(`Nice work. You fixed 1 problem on ${host}.`)
        : t(`Nice work. You fixed ${fixedCount} problems on ${host}.`);
  } else if (delta && newCount > 0) {
    subject = newCount === 1 ? t(`${host}: 1 new problem found`) : t(`${host}: ${newCount} new problems found`);
    headline =
      newCount === 1 ? t(`1 new problem showed up on ${host}.`) : t(`${newCount} new problems showed up on ${host}.`);
  } else if (delta) {
    subject = scheduled ? t(`${host}: scheduled check done, score ${score}`) : t(`${host}: rerun done, score ${score}`);
    headline = openCount || stillOpen ? t(`No change on ${host} since the last check.`) : t(`${host} is still clean.`);
  } else {
    subject = t(`Your ${host} report is ready: score ${score}`);
    headline = openCount
      ? t(`${host} scored ${score}. Here’s what to fix first.`)
      : t(`${host} scored ${score}. We found nothing to fix.`);
  }

  const kicker = t(scheduled ? "Scheduled check" : "Audit finished");
  const kickerLine = scheduled ? t(`Scheduled check: ${host}`) : t(`Audit finished: ${host}`);
  const scoreLine = delta && scoreDelta ? t(`Score: ${score} (${change} since last check)`) : t(`Score: ${score}`);
  const changeRows = criticalCount || fixedCount || newCount;
  /** @type {StatCell[]} */
  const stats = delta
    ? /** @type {(StatCell | null)[]} */ ([
        [
          t("Score"),
          `${score}`,
          scoreDelta > 0 ? GOOD : scoreDelta < 0 ? BAD : INK,
          scoreDelta ? [t("out of 100"), change] : [t("out of 100")]
        ],
        criticalCount ? [t("Critical changes"), String(criticalCount), BAD, ""] : null,
        fixedCount || !changeRows ? [t("Fixed"), String(fixedCount), fixedCount ? GOOD : INK, ""] : null,
        newCount || !changeRows ? [t("New"), String(newCount), newCount ? BAD : INK, ""] : null,
        criticalCount ? null : [t("Still open"), String(stillOpen), INK, ""]
      ]).filter((stat) => stat !== null)
    : [
        [t("Score"), `${score}`, INK, [t("out of 100")]],
        [t("Problems"), String(openCount), openCount ? BAD : GOOD, ""],
        [t("Pages checked"), String(pagesScanned), INK, ""]
      ];

  const narrow = stats.length >= 4;
  const noteStyle = `color:${MUTED};font-size:12px;font-weight:500;letter-spacing:0;line-height:16px`;
  const statCells = stats
    .map(
      ([label, value, color, note], index) =>
        `<td class="sfk-stat" style="${index ? `border-left:1px solid ${LINE};` : ""}padding:0 14px;vertical-align:top;width:${Math.floor(100 / stats.length)}%">` +
        `<div class="sfk-muted" style="color:${MUTED};font-size:12px;line-height:16px;white-space:nowrap">${escapeHtml(label)}</div>` +
        `<div class="sfk-stat-value ${toneClass(color)}" style="color:${color};font-size:26px;font-weight:650;letter-spacing:-0.02em;line-height:34px">${escapeHtml(value)}` +
        (note && !narrow
          ? ` <span class="sfk-muted sfk-stat-note" style="${noteStyle}">${escapeHtml(noteText(note))}</span>`
          : "") +
        "</div>" +
        (note && narrow
          ? `<div class="sfk-muted" style="${noteStyle}">${note.map((part, at) => `<span style="white-space:nowrap">${escapeHtml(at ? `(${part})` : part)}</span>`).join(" ")}</div>`
          : "") +
        "</td>"
    )
    .join("");

  /** @type {TitledList[]} */
  const lists = [
    [t("Critical changes since last check"), criticalLines, "bad", "!"],
    [t("Fixed since last check"), fixedTitles, "accent", "✓"],
    [t("New since last check"), newTitles, "bad", "!"],
    [t("What moved in Google this week"), moved, "accent", "•"]
  ];

  const fixBlock = fixes.length
    ? emailSubheading(fixHeading) +
      fixes
        .map(
          (fix, index) =>
            `<div class="sfk-rule" style="border-top:1px solid ${LINE};padding:12px 0">` +
            `<p style="color:${INK};margin:0;font-size:15px;line-height:22px;font-weight:600">${index + 1}. ${escapeHtml(fix.title)}` +
            (fix.pageCount > 1
              ? ` <span class="sfk-muted" style="color:${MUTED};font-weight:400">· ${escapeHtml(t(`${fix.pageCount} pages`))}</span>`
              : "") +
            "</p>" +
            (fix.fix
              ? `<p class="sfk-muted" style="margin:4px 0 0;color:${MUTED};font-size:14px;line-height:21px">${escapeHtml(fix.fix.slice(0, 180))}</p>`
              : "") +
            "</div>"
        )
        .join("")
    : "";

  const nextCheck = autoSchedule?.next_run_at ? formatNextCheck(autoSchedule.next_run_at, regional, t) : "";
  const autoNote = nextCheck
    ? t(
        `Weekly checks are now on. We’ll check ${host} again on ${nextCheck} and email you what you fixed and what’s new.`
      )
    : "";

  const overdueNote = !overdueCount
    ? ""
    : overdueCount === 1
      ? t(`1 assigned fix is overdue on ${host}.`)
      : t(`${overdueCount} assigned fixes are overdue on ${host}.`);

  const why = scheduled
    ? t(`You get this because scheduled checks are on for ${host}.`)
    : t("You get this when an audit you started finishes.");
  const copy = {
    open: t("Open report"),
    openText: t("Open the report"),
    change: t("Change this"),
    stop: t("Stop audit emails")
  };

  const html = [
    emailEyebrow(kicker),
    emailHeading(headline),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 4px"><tr><td class="sfk-stats" bgcolor="${TINT}" style="background:${TINT};border-radius:12px;padding:16px 4px">`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${statCells}</tr></table>`,
    "</td></tr></table>",
    overdueNote ? emailCallout(escapeHtml(overdueNote), { tone: "neutral" }) : "",
    ...lists.map(([title, items, tone, mark]) =>
      items.length ? emailSubheading(title) + emailList(items, { mark, tone }) : ""
    ),
    fixBlock,
    emailButton(reportUrl, copy.open, t),
    autoNote ? emailCallout(`${escapeHtml(autoNote)} ${emailLink(`${appOrigin}/beta/sites`, copy.change)}.`) : "",
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: copy.stop })
  ].join("");

  const text = [
    kickerLine,
    "",
    headline,
    "",
    scoreLine,
    delta
      ? t(`Fixed: ${fixedCount} · New: ${newCount} · Still open: ${stillOpen}`)
      : t(`Problems: ${openCount} · Pages checked: ${pagesScanned}`),
    ...(overdueNote ? ["", overdueNote] : []),
    ...lists.flatMap(([title, items]) => (items.length ? ["", `${title}:`, ...items.map((item) => `- ${item}`)] : [])),
    ...(fixes.length ? ["", `${fixHeading}:`, ...fixes.map((fix, index) => `${index + 1}. ${fix.title}`)] : []),
    "",
    `${copy.openText}: ${reportUrl}`,
    "",
    ...(autoNote ? [autoNote, `${copy.change}: ${appOrigin}/beta/sites`, ""] : []),
    why,
    `${copy.stop}: ${unsubscribeUrl}`
  ].join("\n");

  const counts = [
    fixedCount || !changeRows ? t(`Fixed: ${fixedCount}`) : "",
    newCount || !changeRows ? t(`New: ${newCount}`) : ""
  ].filter(Boolean);
  const preheader = delta
    ? [scoreDelta ? t(`Score ${score} (${change} since last check).`) : t(`Score ${score}.`), counts.join(" · ")]
        .filter(Boolean)
        .join(" ")
    : fixes.length
      ? t(`First fix: ${fixes[0].title}`)
      : pagesScanned === 1
        ? t(`Score ${score} across 1 page.`)
        : t(`Score ${score} across ${pagesScanned} pages.`);

  return {
    subject,
    html:
      look === "new"
        ? newLookAuditHtml({
            kicker,
            headline,
            stats,
            overdueNote,
            lists,
            fixHeading,
            fixes,
            reportUrl,
            autoNote,
            appOrigin,
            copy,
            why,
            unsubscribeUrl,
            t,
            changed: Boolean(delta)
          })
        : html,
    text,
    preheader,
    tag: scheduled ? "weekly-check" : "audit-ready"
  };
}

/** @param {{ kicker: string, headline: string, stats: StatCell[], overdueNote: string, lists: TitledList[], fixHeading: string, fixes: FixLine[], reportUrl: string, autoNote: string, appOrigin: string, copy: { open: string, openText: string, change: string, stop: string }, why: string, unsubscribeUrl: string, t: Translator, changed: boolean }} input */
function newLookAuditHtml({
  kicker,
  headline,
  stats,
  overdueNote,
  lists,
  fixHeading,
  fixes,
  reportUrl,
  autoNote,
  appOrigin,
  copy,
  why,
  unsubscribeUrl,
  t,
  changed
}) {
  const look = "new";
  /** @param {string} value @param {string} color @param {string[] | ""} note */
  const statValue = (value, color, note) =>
    (changed && color === BAD
      ? `<span class="sfk-bad" style="color:${NL.bad}">${escapeHtml(value)}</span>`
      : escapeHtml(value)) +
    (note
      ? ` <span class="sfk-ink3" style="color:${NL.ink3};font-weight:400">${escapeHtml(noteText(note))}</span>`
      : "");
  const fixBlock = fixes.length
    ? emailSubheading(fixHeading, { look }) +
      fixes
        .map(
          (fix, index) =>
            `<div class="sfk-rule" style="border-top:1px solid ${NL.rule};padding:12px 0">` +
            `<p class="sfk-ink" style="color:${NL.ink};margin:0;font-size:15px;line-height:22px;font-weight:600">${index + 1}. ${emailPlain(fix.title)}` +
            (fix.pageCount > 1
              ? ` <span class="sfk-ink3" style="color:${NL.ink3};font-weight:400">· ${escapeHtml(t(`${fix.pageCount} pages`))}</span>`
              : "") +
            "</p>" +
            (fix.fix
              ? `<p class="sfk-ink2" style="margin:4px 0 0;color:${NL.ink2};font-size:14px;line-height:21px">${emailPlain(fix.fix.slice(0, 180))}</p>`
              : "") +
            "</div>"
        )
        .join("")
    : "";
  return [
    emailEyebrow(kicker, "accent", { look }),
    emailHeading(headline, { look }),
    emailDetails(
      stats.map(
        ([label, value, color, note]) =>
          /** @type {[string, string, { html: boolean }]} */ ([label, statValue(value, color, note), { html: true }])
      ),
      { look }
    ),
    overdueNote ? emailCallout(escapeHtml(overdueNote), { look }) : "",
    ...lists.map(([title, items, tone, mark]) =>
      items.length ? emailSubheading(title, { look }) + emailList(items, { mark, tone, look }) : ""
    ),
    fixBlock,
    emailButton(reportUrl, copy.open, t, { look }),
    autoNote
      ? emailCallout(`${escapeHtml(autoNote)} ${emailLink(`${appOrigin}/beta/sites`, copy.change, { look })}.`, {
          look
        })
      : "",
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: copy.stop, look })
  ].join("");
}

const MOVED_HISTORY_DAYS = 21;

/** @description Search Console clicks for the site from stored history, with fixes, notes and Google updates, turned
 * into a few "what moved and what probably caused it" lines. Empty when Search Console isn't connected or anything fails.
 * @param {Env} env @param {string | null | undefined} ownerEmail @param {string} host @returns {Promise<string[]>} */
async function weeklyMoved(env, ownerEmail, host) {
  try {
    /** @type {D1Result<{ site: string }>} */
    const sites = await env.WAITLIST_DB.prepare(
      `SELECT DISTINCT site FROM search_history WHERE owner_email = ? AND site LIKE ? LIMIT 20`
    )
      .bind(ownerEmail, `%${host.replace(/^www\./, "")}%`)
      .all();
    const site = (sites.results || []).map((row) => row.site).find((value) => siteKey(value) === siteKey(host));
    if (!site) return [];
    /** @type {D1Result<{ day: string, clicks: number }>} */
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT day, clicks FROM search_history WHERE owner_email = ? AND site = ? ORDER BY day DESC LIMIT ?`
    )
      .bind(ownerEmail, site, MOVED_HISTORY_DAYS)
      .all();
    const notes = await siteNotes(
      env,
      /** @type {string} */ (ownerEmail),
      /** @type {string} a host that matched a site has a key */ (siteKey(host))
    ).catch(() => []);
    return whatMoved({ days: rows.results || [], notes, today: new Date().toISOString().slice(0, 10) });
  } catch (error) {
    console.error("Weekly what-moved lines failed", error);
    return [];
  }
}

/** @param {EmailReportDelta | null | undefined} delta */
function reportUnchanged(delta) {
  return (
    delta?.status === "ready" && !delta.summary?.scoreDelta && !delta.fixedIssues?.length && !delta.newIssues?.length
  );
}

/** @param {Env} env
 * @param {AuditEmailJob} job
 * @param {AuditEmailReport} report
 */
async function repeatsEarlierRerun(env, job, report) {
  if (job.access_mode !== "schedule" || job.schedule_id || !reportUnchanged(report.reportDelta)) return false;
  const earlier = await env.WAITLIST_DB.prepare(
    `SELECT 1 AS found FROM audit_jobs WHERE report_id = ? AND access_mode = 'schedule' AND schedule_id IS NULL LIMIT 1`
  )
    .bind(report.reportDelta?.previous?.id || "")
    .first();
  return Boolean(earlier);
}

/** @param {Env} env @param {{ job: AuditEmailJob, report: AuditEmailReport, autoSchedule?: AutoSchedule | null, appOrigin: string }} input */
async function sendAuditCompletedEmail(env, { job, report, autoSchedule, appOrigin }) {
  try {
    if (!env.EMAIL || !emailSender(env)) return { sent: false, reason: "email-not-configured" };
    if (!shouldEmailAudit(job, report) || (await repeatsEarlierRerun(env, job, report))) {
      return { sent: false, reason: "not-needed" };
    }
    const preferences = await emailPreferencesFor(env, job.owner_email);
    if (!preferences) return { sent: false, reason: "no-preferences" };
    if (!preferences.auditEmails) return { sent: false, reason: "unsubscribed" };
    const locked = !(await hasFullReportAccess(env, { ownerEmail: preferences.ownerEmail }, report.id || ""));
    const regional = await workspaceSettings(env, preferences.ownerEmail);
    const overdueCount = job.schedule_id
      ? await overdueFixCount(env, job.owner_email, reportHost(report, job), zonedDay(new Date(), regional.timeZone))
      : 0;
    const language = regional.language || "en";
    const moved =
      job.schedule_id && !locked && language === "en"
        ? await weeklyMoved(env, job.owner_email, reportHost(report, job))
        : [];
    const dictionary = await dictionaryFor(env, language);
    let tag = "";
    const build = async (/** @type {string} */ unsubscribeUrl) => {
      const message = await localizeEmail(
        (t) =>
          buildAuditEmail({
            report,
            job,
            autoSchedule,
            appOrigin,
            unsubscribeUrl,
            locked,
            overdueCount,
            regional,
            moved,
            t
          }),
        dictionary,
        language,
        regional.locale
      );
      tag = message.tag;
      return message;
    };
    const outcome = await deliverAlertEmail(env, { ownerEmail: String(job.owner_email), build });
    return outcome === "sent" ? { sent: true, tag } : { sent: false, reason: outcome };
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
  setMarketingEmails,
  setNewLinkEmails,
  setTeamDueEmails
};
