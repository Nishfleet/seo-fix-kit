import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { earlyBirdOffer } from "../../shared/early-bird.js";
import { distinctFixes } from "../../shared/fix-patterns.js";
import { applyIgnoredIssues } from "../../shared/ignored-issues.js";
import { ownerCanFix } from "../../shared/platform-limits.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import { isNudgeableEmail } from "./activation-emails.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { ignoreRulesFor } from "./ignored-issues.js";
import { hydrateReportRow } from "./report-data.js";
import { dueReferralRewards, REFERRAL_PERCENT } from "./referrals.js";

const HOUR = 3_600_000;
const REMIND_AFTER_HOURS = 2;
const REMIND_WITHIN_HOURS = 48;
const WELCOME_WITHIN_DAYS = 3;
const LAUNCH_BATCH = 40;
const PLAN_NAMES = { [OFFER_KEYS.MONITORING]: "Pro", [OFFER_KEYS.AGENCY_WORKSPACE]: "Agency Workspace" };

function render({ eyebrow, headline, paragraphs, bullets = [], cta, why, unsubscribeUrl = "" }) {
  const html = [
    emailEyebrow(eyebrow),
    emailHeading(headline),
    ...paragraphs.map((text) => emailText(text)),
    bullets.length ? emailList(bullets, { mark: "✓" }) : "",
    emailButton(cta.href, cta.label),
    emailFootnote(why, { unsubscribeUrl })
  ].join("");
  const text = [
    headline,
    "",
    ...paragraphs,
    ...bullets.map(([title, detail]) => `- ${title} ${detail}`),
    "",
    `${cta.label}: ${cta.href}`,
    "",
    why,
    ...(unsubscribeUrl ? [`Stop these emails: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { html, text };
}

function buildCheckoutReminder({
  appOrigin,
  host = "",
  reportId = "",
  offerKey = OFFER_KEYS.FIX_PACK,
  unsubscribeUrl
}) {
  const fixPack = offerKey === OFFER_KEYS.FIX_PACK;
  const name = fixPack ? "Fix Pack" : PLAN_NAMES[offerKey] || "plan";
  const subject = fixPack && host ? `Your ${host} fixes are one step away` : `Your ${name} checkout is still open`;
  const href =
    fixPack && reportId ? `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}` : `${appOrigin}/beta/billing`;
  const body = render({
    eyebrow: "Still there?",
    headline: subject,
    paragraphs: [
      fixPack
        ? `You started a ${name} checkout${host ? ` for ${host}` : ""} but didn't finish. Your report is saved, and every problem it found is waiting with its fix.`
        : `You started a ${name} checkout but didn't finish. Nothing was charged.`,
      "If something went wrong at checkout, or you have a question first, just reply to this email."
    ],
    cta: { href, label: fixPack ? "Finish unlocking my fixes" : `Finish ${name} checkout` },
    why: "You get this once because a checkout was left open.",
    unsubscribeUrl
  });
  return {
    subject,
    ...body,
    preheader: "Your report is saved. Reply if checkout gave you trouble.",
    tag: "checkout-reminder"
  };
}

function buildWelcome({ appOrigin, offerKey }) {
  const name = PLAN_NAMES[offerKey] || "your plan";
  const agency = offerKey === OFFER_KEYS.AGENCY_WORKSPACE;
  const subject = `Welcome to ${name}: three things to set up first`;
  const bullets = agency
    ? [
        ["Add your brand.", "Your logo and colours go on every report and PDF you send clients."],
        ["Add a report domain.", "Clients open reports on your own domain."],
        ["Invite your team.", "Everyone works from the same reports and fix queue."]
      ]
    : [
        ["Turn on weekly checks.", "We rerun your sites every week and email what you fixed and what's new."],
        ["Connect Google Search Console.", "Problems get ranked by the clicks they cost you."],
        ["Track AI answers.", "See whether ChatGPT, Claude, Perplexity and Gemini cite your site."]
      ];
  const body = render({
    eyebrow: "You're in",
    headline: `Thanks for choosing ${name}.`,
    paragraphs: [
      "Every report you run is now unlocked, with the fix for each problem. Here's what gets the most out of it:"
    ],
    bullets,
    cta: { href: `${appOrigin}/beta`, label: "Open my dashboard" },
    why: "Questions or a problem? Reply to this email and it reaches the founder directly. Invoices and cancelling are under Billing in your dashboard."
  });
  return { subject, ...body, preheader: "Three things to set up first.", tag: "plan-welcome" };
}

function buildLaunchAnnouncement({ appOrigin, launchDate, now = new Date(), unsubscribeUrl }) {
  const offer = earlyBirdOffer(launchDate, now);
  const subject = "SEO Fix Kit is live";
  const body = render({
    eyebrow: "We're live",
    headline: "SEO Fix Kit is open. Check your site in a minute.",
    paragraphs: [
      "You asked to hear when SEO Fix Kit opened. It's open now.",
      "It opens your pages in a real browser, finds what stops Google and AI answers from reading them, writes the fix for each problem, and reruns the check to prove it worked."
    ],
    bullets: offer
      ? [
          [
            "Early-bird price:",
            `the Fix Pack is ${offer.price} instead of ${offer.regularPrice} until ${offer.endsLabel}.`
          ]
        ]
      : [],
    cta: { href: `${appOrigin}/check`, label: "Check my site free" },
    why: "You get this once because you joined the SEO Fix Kit waitlist.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "Check your site free in about a minute.", tag: "launch-announcement" };
}

function buildPaymentFailed({ appOrigin, offerKey }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const subject = `Your ${name} payment didn't go through`;
  const body = render({
    eyebrow: "Action needed",
    headline: subject,
    paragraphs: [
      `The latest payment for your ${name} subscription failed, so the plan is paused. Your reports and settings are safe.`,
      "Update your card under Billing and the plan picks up where it left off. Banks sometimes block a first foreign charge, so a quick OK to your bank can also fix it."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Update payment details" },
    why: "You get this because a subscription payment failed. Reply if you need help."
  });
  return { subject, ...body, preheader: "Your reports are safe. Update your card to carry on.", tag: "payment-failed" };
}

function buildCancelled({ appOrigin, offerKey, eventId = "" }) {
  const name = PLAN_NAMES[offerKey] || "plan";
  const subject = `Your ${name} plan is cancelled`;
  const body = render({
    eyebrow: "Cancelled",
    headline: "Sorry to see you go.",
    paragraphs: [
      `Your ${name} plan is cancelled and you won't be charged again. Your reports stay in your account, and the free check keeps working.`,
      "One question, if you have ten seconds: what made you cancel? Pick a reason below, or just hit reply. Every answer reaches me and decides what gets fixed next."
    ],
    cta: eventId
      ? { href: `${appOrigin}/cancel-feedback/${eventId}`, label: "Tell me why, in one tap" }
      : { href: `${appOrigin}/beta`, label: "Open my reports" },
    why: "You get this once because your subscription ended."
  });
  return { subject, ...body, preheader: "Your reports stay. One quick question.", tag: "plan-cancelled" };
}

function buildProUpsell({ appOrigin, host, unsubscribeUrl }) {
  const subject = host ? `Keep ${host} fixed` : "Keep your site fixed";
  const body = render({
    eyebrow: "What's next",
    headline: subject,
    paragraphs: [
      "Your Fix Pack is delivered. Sites drift after a fix: a theme update, a new plugin or a redesign can bring problems back.",
      "Pro reruns your sites every week, unlocks every report with its fix files, and emails you what got fixed and what's new."
    ],
    bullets: [
      ["Weekly checks", "on your verified sites, with the changes since last week."],
      ["Every report unlocked", "with the fix for each problem."],
      ["AI answers tracked", "so you see whether ChatGPT, Claude, Perplexity and Gemini cite you."]
    ],
    cta: { href: `${appOrigin}/pricing`, label: "See Pro" },
    why: "You get this once, after your first Fix Pack was delivered.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "Weekly checks so fixes stay fixed.", tag: "pro-upsell" };
}

function buildWinBack({ appOrigin, unsubscribeUrl }) {
  const subject = "A month on: has anything changed on your site?";
  const body = render({
    eyebrow: "Checking in",
    headline: subject,
    paragraphs: [
      "It's been about a month since your plan ended. Your reports are still in your account.",
      "Sites drift, so a free audit now shows whether anything has broken since. If you left because something was missing or wrong, reply and tell me. It goes straight to me."
    ],
    cta: { href: `${appOrigin}/beta#new-audit`, label: "Run a free audit" },
    why: "You get this once, a month after your plan ended.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "Your reports are still here.", tag: "win-back" };
}

function buildInactiveNudge({ appOrigin, offerKey, unsubscribeUrl }) {
  const name = PLAN_NAMES[offerKey] || "your plan";
  const subject = "Your site hasn't been checked in three weeks";
  const body = render({
    eyebrow: "Quick check",
    headline: subject,
    paragraphs: [
      `You're on ${name}, but no audit has run in the last three weeks, so new problems could be going unnoticed.`,
      "Turn on weekly checks once and we'll rerun your sites every week and email you only what changed."
    ],
    cta: { href: `${appOrigin}/beta#new-audit`, label: "Run an audit and turn on weekly checks" },
    why: "You get this at most once a month while your plan is unused.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "One click turns on weekly checks.", tag: "inactive-nudge" };
}

function buildReferralReward({ appOrigin }) {
  const body = render({
    eyebrow: "Referral reward",
    headline: `Someone you referred bought a Fix Pack. Your next purchase is ${REFERRAL_PERCENT}% off.`,
    paragraphs: [
      `Thank you for sharing SEO Fix Kit. Your next Fix Pack is ${REFERRAL_PERCENT}% off, or your first month of Pro if you start it.`,
      "There's no code to enter: the discount is applied at checkout when you're signed in with this email."
    ],
    cta: { href: `${appOrigin}/beta/billing`, label: "Open billing" },
    why: "You're getting this because someone signed up with your referral link and paid."
  });
  return {
    subject: `You earned ${REFERRAL_PERCENT}% off your next SEO Fix Kit purchase`,
    ...body,
    preheader: "Applied at checkout, no code needed.",
    tag: "referral-reward"
  };
}

function buildSupportCsat({ appOrigin, token }) {
  const href = (answer) => `${appOrigin}/support/csat/${token}?answer=${answer}`;
  const subject = "Did this solve it?";
  const html = [
    emailEyebrow("SEO Fix Kit support"),
    emailHeading(subject),
    emailText("We marked your question as done. One tap tells us whether our reply actually solved it."),
    emailButton(href("yes"), "Yes, it’s solved"),
    emailText(emailLink(href("no"), "No, not yet"), { html: true }),
    emailFootnote("You get this once per question. If it isn’t solved, tapping No reopens it and a person follows up.")
  ].join("");
  const text = [
    subject,
    "",
    "We marked your question as done. One tap tells us whether our reply actually solved it.",
    "",
    `Yes, it’s solved: ${href("yes")}`,
    `No, not yet: ${href("no")}`,
    "",
    "You get this once per question. If it isn’t solved, tapping No reopens it and a person follows up."
  ].join("\n");
  return { subject, html, text, preheader: "One tap: yes or no.", tag: "support-csat" };
}

function buildRoadmapShipped({ appOrigin, title, changelogDate = "", unsubscribeUrl }) {
  const href = `${appOrigin}/changelog${changelogDate ? `#${changelogDate}` : ""}`;
  const subject = `Shipped: ${title}`;
  const body = render({
    eyebrow: "You voted for this",
    headline: subject,
    paragraphs: [
      `You voted for “${title}” on the SEO Fix Kit roadmap. It’s live now.`,
      "The changelog has the details. If it doesn’t do what you hoped, reply to this email."
    ],
    cta: { href, label: "See what shipped" },
    why: "You get this once because you voted for this item on the public roadmap.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "Something you voted for is live.", tag: "roadmap-shipped" };
}

const SEVERITY_ORDER = { critical: 0, warning: 1, notice: 2 };
const severityOrder = (item) => SEVERITY_ORDER[item?.severity] ?? 3;
const openItem = (item) => Boolean(item?.title) && item.severity !== "good" && ownerCanFix(item);

function weeklyTasks(report = {}, limit = 3) {
  const plan = (Array.isArray(report.repairPlan) ? report.repairPlan : []).filter(openItem);
  const source = plan.length
    ? [...plan].sort(
        (a, b) =>
          Number(b.scoreGain || 0) - Number(a.scoreGain || 0) ||
          severityOrder(a) - severityOrder(b) ||
          Number(a.priority || 0) - Number(b.priority || 0)
      )
    : (Array.isArray(report.findings) ? report.findings : [])
        .filter((finding) => openItem(finding) && finding.severity)
        .sort((a, b) => severityOrder(a) - severityOrder(b));
  return distinctFixes(source, limit).map((item) => ({
    title: String(item.title),
    fix: String(item.fix || "").trim(),
    scoreGain: Math.max(0, Math.round(Number(item.scoreGain || 0)))
  }));
}

function isoWeekKey(now) {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function buildWeeklyTasks({ appOrigin, host = "", reportId = "", tasks = [], unsubscribeUrl }) {
  const site = host || "your site";
  const count = tasks.length;
  const subject = count === 3 ? `This week's three tasks for ${site}` : `This week's tasks for ${site}`;
  const body = render({
    eyebrow: "This week",
    headline:
      count === 1 ? `One fix for ${site} this week.` : `${count === 3 ? "Three" : "Two"} fixes for ${site} this week.`,
    paragraphs: [
      "These are the fixes from your latest report that should raise your score the most. Do these first and leave the rest for later."
    ],
    bullets: tasks.map((task, index) => [
      `${index + 1}. ${task.title}.`,
      [task.fix, task.scoreGain > 0 ? `About +${task.scoreGain} points.` : ""].filter(Boolean).join(" ")
    ]),
    cta: {
      href: reportId ? `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}` : `${appOrigin}/beta`,
      label: "Open my report"
    },
    why: "You get this every Monday while your plan is active. It counts as an audit email.",
    unsubscribeUrl
  });
  return { subject, ...body, preheader: "Only the top fixes from your latest report.", tag: "weekly-tasks" };
}

async function dueWeeklyTasks(env, now, kind) {
  if (now.getUTCDay() !== 1) return [];
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT o.owner_email, r.id AS report_id, r.target_host, r.report_json FROM (
       SELECT DISTINCT owner_email FROM offer_entitlements
       WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL
     ) o
     JOIN audit_reports r ON r.id = (
       SELECT x.id FROM audit_reports x WHERE x.owner_email = o.owner_email
         AND (x.expires_at IS NULL OR x.expires_at > ?) ORDER BY x.created_at DESC LIMIT 1
     )
     WHERE NOT EXISTS (SELECT 1 FROM lifecycle_emails l WHERE l.owner_email = o.owner_email AND l.kind = ?)
       AND NOT EXISTS (SELECT 1 FROM email_preferences p WHERE p.owner_email = o.owner_email AND p.audit_emails = 'off')
     LIMIT 25`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, now.toISOString(), kind)
    .all();
  const due = [];
  for (const row of results) {
    const hydrated = await hydrateReportRow(env, row);
    let report;
    try {
      report = JSON.parse(hydrated?.report_json || "null");
    } catch {
      report = null;
    }
    if (!report) continue;
    const kept = applyIgnoredIssues(report, await ignoreRulesFor(env, row.owner_email, row.target_host));
    const tasks = weeklyTasks(kept);
    if (tasks.length) due.push({ ownerEmail: row.owner_email, reportId: row.report_id, host: row.target_host, tasks });
  }
  return due;
}

async function claimAndSend(env, { ownerEmail, kind, now, build, appOrigin, marketing = true }) {
  if (!isNudgeableEmail(ownerEmail)) return false;
  const claim = await env.WAITLIST_DB.prepare(
    `INSERT OR IGNORE INTO lifecycle_emails (owner_email, kind, sent_at) VALUES (?, ?, ?)`
  )
    .bind(ownerEmail, kind, now.toISOString())
    .run();
  if (!claim.meta.changes) return false;
  try {
    const preferences = await emailPreferencesFor(env, ownerEmail);
    if (!preferences) return false;
    if (marketing && !preferences.auditEmails) return false;
    const unsubscribeUrl = marketing ? `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}` : "";
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...build(unsubscribeUrl), unsubscribeUrl });
    return true;
  } catch (error) {
    console.error(`Lifecycle email ${kind} failed`, error);
    return false;
  }
}

async function dueFixPackReminders(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    "SELECT f.owner_email, f.report_id, f.target_host FROM fix_requests f " +
      "WHERE f.is_test = 0 AND f.status = 'checkout_created' AND f.paid_at IS NULL " +
      "AND f.checkout_created_at <= ? AND f.checkout_created_at >= ? " +
      "AND NOT EXISTS (SELECT 1 FROM fix_requests p WHERE p.report_id = f.report_id AND p.paid_at IS NOT NULL) " +
      "ORDER BY f.checkout_created_at LIMIT 25"
  )
    .bind(
      new Date(now.getTime() - REMIND_AFTER_HOURS * HOUR).toISOString(),
      new Date(now.getTime() - REMIND_WITHIN_HOURS * HOUR).toISOString()
    )
    .all();
  return results;
}

async function duePlanReminders(env, now) {
  const window = [
    new Date(now.getTime() - REMIND_AFTER_HOURS * HOUR).toISOString(),
    new Date(now.getTime() - REMIND_WITHIN_HOURS * HOUR).toISOString()
  ];
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, offer_key FROM (
       SELECT owner_email, offer_key, checkout_created_at FROM plan_checkout_sessions
       UNION ALL
       SELECT owner_email, '${OFFER_KEYS.MONITORING}' AS offer_key, checkout_created_at FROM monitoring_checkout_sessions
     ) s
     WHERE s.checkout_created_at <= ? AND s.checkout_created_at >= ?
       AND NOT EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = s.owner_email
         AND e.offer_key = s.offer_key AND e.status = 'active' AND e.revoked_at IS NULL)
     ORDER BY s.checkout_created_at LIMIT 25`
  )
    .bind(...window)
    .all();
  return results;
}

async function dueWelcomes(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT owner_email, offer_key FROM offer_entitlements
     WHERE offer_key IN (?, ?) AND status = 'active' AND revoked_at IS NULL
       AND provider IN ('dodo', 'shopify') AND created_at >= ?
     ORDER BY created_at LIMIT 25`
  )
    .bind(
      OFFER_KEYS.MONITORING,
      OFFER_KEYS.AGENCY_WORKSPACE,
      new Date(now.getTime() - WELCOME_WITHIN_DAYS * 24 * HOUR).toISOString()
    )
    .all();
  return results;
}

function parseDetail(text) {
  try {
    return JSON.parse(text || "{}") || {};
  } catch {
    return {};
  }
}

async function dueSubscriptionEndings(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, owner_email, offer_key, detail_json FROM offer_entitlement_events
     WHERE event = 'subscription_inactive' AND from_status = 'active' AND offer_key IN (?, ?) AND created_at >= ?
     ORDER BY created_at LIMIT 25`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, new Date(now.getTime() - 2 * 24 * HOUR).toISOString())
    .all();
  return results
    .map((row) => {
      const detail = parseDetail(row.detail_json);
      const eventType = String(detail.eventType || detail.shopifyStatus || "").toLowerCase();
      const kind = /on_hold|failed|frozen/.test(eventType)
        ? "payment-failed"
        : /cancel|expired|declined/.test(eventType)
          ? "cancelled"
          : "";
      return { ...row, kind };
    })
    .filter((row) => row.kind);
}

const ACTIVE_PLAN_SQL = (alias) =>
  `EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = ${alias}.owner_email
     AND e.offer_key IN ('${OFFER_KEYS.MONITORING}', '${OFFER_KEYS.AGENCY_WORKSPACE}')
     AND e.status = 'active' AND e.revoked_at IS NULL)`;

async function dueProUpsells(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    "SELECT f.owner_email, MAX(f.target_host) AS target_host FROM fix_requests f " +
      "WHERE f.is_test = 0 AND f.delivered_at IS NOT NULL AND f.delivered_at >= ? AND f.refunded_at IS NULL " +
      `AND NOT ${ACTIVE_PLAN_SQL("f")} GROUP BY f.owner_email LIMIT 25`
  )
    .bind(new Date(now.getTime() - 3 * 24 * HOUR).toISOString())
    .all();
  return results;
}

async function dueWinBacks(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT DISTINCT x.owner_email FROM offer_entitlement_events x
     WHERE x.event = 'subscription_inactive' AND x.from_status = 'active'
       AND x.created_at <= ? AND x.created_at >= ? AND NOT ${ACTIVE_PLAN_SQL("x")}
     LIMIT 25`
  )
    .bind(
      new Date(now.getTime() - 30 * 24 * HOUR).toISOString(),
      new Date(now.getTime() - 33 * 24 * HOUR).toISOString()
    )
    .all();
  return results;
}

async function dueInactiveNudges(env, now) {
  const quiet = new Date(now.getTime() - 21 * 24 * HOUR).toISOString();
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT e.owner_email, MIN(e.offer_key) AS offer_key FROM offer_entitlements e
     WHERE e.offer_key IN (?, ?) AND e.status = 'active' AND e.revoked_at IS NULL AND e.created_at <= ?
       AND NOT EXISTS (SELECT 1 FROM audit_reports r WHERE r.owner_email = e.owner_email AND r.created_at >= ?)
       AND NOT EXISTS (SELECT 1 FROM audit_jobs j WHERE j.owner_email = e.owner_email AND j.created_at >= ?)
     GROUP BY e.owner_email LIMIT 25`
  )
    .bind(OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE, quiet, quiet, quiet)
    .all();
  return results;
}

async function dueLaunchAnnouncements(env, now) {
  if (String(env.SEOFIXKIT_LAUNCH_EMAIL || "").toLowerCase() !== "true") return [];
  const launch = String(env.SEOFIXKIT_LAUNCH_DATE || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(launch) || now < new Date(`${launch}T14:00:00Z`)) return [];
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT email AS owner_email FROM waitlist_leads w
     WHERE w.created_at < ?
       AND NOT EXISTS (SELECT 1 FROM lifecycle_emails l WHERE l.owner_email = w.email AND l.kind = 'launch-announcement')
       AND NOT EXISTS (SELECT 1 FROM email_preferences p WHERE p.owner_email = w.email AND p.audit_emails = 'off')
     ORDER BY w.created_at LIMIT ?`
  )
    .bind(`${launch}T00:00:00Z`, LAUNCH_BATCH)
    .all();
  return results;
}

async function dueSupportCsats(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT id, email, csat_token FROM support_messages
      WHERE status = 'closed' AND replied_at IS NOT NULL AND csat_token IS NOT NULL AND csat_answer IS NULL
        AND closed_at >= ? LIMIT 50`
  )
    .bind(new Date(now.getTime() - 3 * 24 * HOUR).toISOString())
    .all();
  return results;
}

async function dueRoadmapShipped(env, now) {
  const { results = [] } = await env.WAITLIST_DB.prepare(
    `SELECT v.owner_email, i.id, i.title, i.changelog_date FROM roadmap_votes v
      JOIN roadmap_items i ON i.id = v.item_id
      WHERE i.status = 'shipped' AND i.shipped_at >= ? LIMIT 200`
  )
    .bind(new Date(now.getTime() - 7 * 24 * HOUR).toISOString())
    .all();
  return results;
}

async function sendLifecycleEmails(env, { now = new Date(), appOrigin = "https://seofixkit.com" } = {}) {
  const sent = [];
  if (!env.EMAIL || !emailSender(env)) return sent;
  const jobs = [
    async () =>
      (await dueFixPackReminders(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `checkout-reminder:fix:${row.report_id}`,
        build: (unsubscribeUrl) =>
          buildCheckoutReminder({ appOrigin, host: row.target_host, reportId: row.report_id, unsubscribeUrl })
      })),
    async () =>
      (await duePlanReminders(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `checkout-reminder:${row.offer_key}`,
        build: (unsubscribeUrl) => buildCheckoutReminder({ appOrigin, offerKey: row.offer_key, unsubscribeUrl })
      })),
    async () =>
      (await dueWelcomes(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `welcome:${row.offer_key}`,
        marketing: false,
        build: () => buildWelcome({ appOrigin, offerKey: row.offer_key })
      })),
    async () =>
      (await dueSubscriptionEndings(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `${row.kind}:${row.id}`,
        marketing: false,
        build: () =>
          row.kind === "payment-failed"
            ? buildPaymentFailed({ appOrigin, offerKey: row.offer_key })
            : buildCancelled({ appOrigin, offerKey: row.offer_key, eventId: row.id })
      })),
    async () =>
      (await dueProUpsells(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "pro-upsell",
        build: (unsubscribeUrl) => buildProUpsell({ appOrigin, host: row.target_host, unsubscribeUrl })
      })),
    async () =>
      (await dueWinBacks(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "win-back",
        build: (unsubscribeUrl) => buildWinBack({ appOrigin, unsubscribeUrl })
      })),
    async () =>
      (await dueInactiveNudges(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `inactive-nudge:${now.toISOString().slice(0, 7)}`,
        build: (unsubscribeUrl) => buildInactiveNudge({ appOrigin, offerKey: row.offer_key, unsubscribeUrl })
      })),
    async () => {
      const kind = `weekly-tasks:${isoWeekKey(now)}`;
      return (await dueWeeklyTasks(env, now, kind)).map((row) => ({
        ownerEmail: row.ownerEmail,
        kind,
        build: (unsubscribeUrl) =>
          buildWeeklyTasks({ appOrigin, host: row.host, reportId: row.reportId, tasks: row.tasks, unsubscribeUrl })
      }));
    },
    async () =>
      (await dueReferralRewards(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `referral-reward:${row.referred_email}`,
        marketing: false,
        build: () => buildReferralReward({ appOrigin })
      })),
    async () =>
      (await dueSupportCsats(env, now)).map((row) => ({
        ownerEmail: row.email,
        kind: `support-csat:${row.id}`,
        marketing: false,
        build: () => buildSupportCsat({ appOrigin, token: row.csat_token })
      })),
    async () =>
      (await dueRoadmapShipped(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: `roadmap-shipped:${row.id}`,
        build: (unsubscribeUrl) =>
          buildRoadmapShipped({ appOrigin, title: row.title, changelogDate: row.changelog_date, unsubscribeUrl })
      })),
    async () =>
      (await dueLaunchAnnouncements(env, now)).map((row) => ({
        ownerEmail: row.owner_email,
        kind: "launch-announcement",
        build: (unsubscribeUrl) =>
          buildLaunchAnnouncement({ appOrigin, launchDate: env.SEOFIXKIT_LAUNCH_DATE, now, unsubscribeUrl })
      }))
  ];
  for (const job of jobs) {
    try {
      for (const email of await job()) {
        if (await claimAndSend(env, { ...email, now, appOrigin })) sent.push(`${email.kind} ${email.ownerEmail}`);
      }
    } catch (error) {
      console.error("Lifecycle emails failed", error);
    }
  }
  return sent;
}

export {
  buildCancelled,
  buildInactiveNudge,
  buildReferralReward,
  buildProUpsell,
  buildWinBack,
  buildCheckoutReminder,
  buildLaunchAnnouncement,
  buildPaymentFailed,
  buildRoadmapShipped,
  buildSupportCsat,
  buildWeeklyTasks,
  buildWelcome,
  isoWeekKey,
  sendLifecycleEmails,
  weeklyTasks
};
