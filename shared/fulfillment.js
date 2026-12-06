import {
  emailButton,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailLink,
  emailList,
  emailSubheading,
  emailText
} from "./email-layout.js";
import { OFFER_KEYS } from "./offers.js";
import { supportStatsLine } from "./support-metrics.js";
import { hostname } from "./url.js";

export const FIX_REQUEST_STATUSES = new Set([
  "new",
  "checkout_created",
  "paid",
  "in_progress",
  "delivered",
  "payment_failed",
  "refunded",
  "refund_failed",
  "disputed"
]);

export const ADMIN_EDITABLE_FIX_REQUEST_STATUSES = new Set(["checkout_created", "in_progress", "delivered"]);

export function normalizeFixRequestStatus(value, fallback = "new") {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return FIX_REQUEST_STATUSES.has(status) ? status : fallback;
}

export function fixRequestStatusLabel(status) {
  const labels = {
    new: "Request saved",
    checkout_created: "Checkout opened",
    paid: "Payment confirmed",
    in_progress: "Repair in progress",
    delivered: "Delivered",
    payment_failed: "Payment failed",
    refunded: "Refunded",
    refund_failed: "Refund failed",
    disputed: "Disputed"
  };
  return labels[normalizeFixRequestStatus(status)] || labels.new;
}

export function repairDeliveryReadiness(fixRequest = {}, proposalSummary = {}) {
  const status = normalizeFixRequestStatus(fixRequest.status || "new");
  const paymentConfirmed = Boolean(
    fixRequest.paid_at ||
    fixRequest.paidAt ||
    fixRequest.payment_id ||
    fixRequest.paymentId ||
    ["paid", "in_progress", "delivered"].includes(status)
  );
  const proposalState = proposalSummary?.status || "skipped";
  const proposalStateAvailable = proposalState !== "unavailable";
  const executable = Number(proposalSummary?.executable || 0);
  const approvedExecutable = Number(proposalSummary?.approvedExecutable || proposalSummary?.approved_executable || 0);
  const requiresApprovedProposal = proposalStateAvailable && executable > 0;
  const hasApprovedExecutable = !requiresApprovedProposal || approvedExecutable > 0;
  const hasCustomerNote = Boolean(fixRequest.customer_note || fixRequest.customerNote);
  const hasDeliveryLink = Boolean(fixRequest.delivery_url || fixRequest.deliveryUrl);
  const hasFinalRerunReport = Boolean(fixRequest.final_report_id || fixRequest.finalReportId);
  const delivered = status === "delivered";
  const deliverableStatus = ["paid", "in_progress"].includes(status);
  const blockers = [];
  const checks = {
    paymentConfirmed,
    deliverableStatus,
    proposalStateAvailable,
    requiresApprovedProposal,
    hasApprovedExecutable,
    hasCustomerNote,
    hasDeliveryLink,
    hasFinalRerunReport
  };

  if (delivered) return { status: "delivered", readyForStart: true, readyForDelivery: true, blockers: [], checks };

  if (!paymentConfirmed) {
    blockers.push(readinessBlocker("payment_unconfirmed", "Payment has not been confirmed by Dodo."));
  }
  if (!deliverableStatus) {
    blockers.push(readinessBlocker("status_not_deliverable", "This request status cannot move to delivery."));
  }
  if (!proposalStateAvailable) {
    blockers.push(readinessBlocker("proposal_state_unavailable", "Repair proposal state could not be verified."));
  }
  if (!hasApprovedExecutable) {
    blockers.push(
      readinessBlocker("approved_proposal_missing", "At least one executable repair proposal needs owner approval.")
    );
  }
  if (!hasCustomerNote) {
    blockers.push(readinessBlocker("customer_note_missing", "Add a customer-facing delivery note."));
  }
  if (!hasDeliveryLink) blockers.push(readinessBlocker("delivery_link_missing", "Add a delivery link."));
  if (!hasFinalRerunReport) blockers.push(readinessBlocker("final_rerun_missing", "Attach a final rerun report."));

  return {
    status: blockers.length ? "blocked" : "ready",
    readyForStart: deliverableStatus,
    readyForDelivery: blockers.length === 0,
    blockers,
    checks
  };
}

const readinessBlocker = (id, label) => ({ id, label });

export function isEmailConfigured(env) {
  const emailBindingReady = typeof env?.EMAIL?.send === "function";
  const fromEmail = normalizeEmail(senderEmail(env?.SEOFIXKIT_EMAIL_FROM || ""));
  return Boolean(emailBindingReady && fromEmail);
}

export function adminNotificationEmail(env) {
  return normalizeEmail(env?.SEOFIXKIT_ADMIN_EMAIL || "");
}

const FIX_PACK_SCOPE =
  "This covers one guided repair pass on the problems in this report, plus one rerun to check the fixes. We don't promise rankings.";

export function buildPaymentNotificationEmail({ appOrigin, fixRequest, report, payment, offerKey, recipientType }) {
  const offer = paymentNotificationOffer(offerKey);
  const reportUrl = `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.report_id)}`;
  const target = fixRequest.target_host || hostname(fixRequest.target_url) || "site";
  const subject =
    recipientType === "admin" ? `Paid: ${offer.name} for ${target}` : `Payment received: ${offer.name} for ${target}`;
  const amount = payment?.amount && payment?.currency ? formatMoneyMinorUnits(payment.currency, payment.amount) : "";
  const intro = recipientType === "admin" ? offer.adminIntro : offer.ownerIntro;
  const text = [
    intro,
    "",
    `Site: ${fixRequest.target_url}`,
    `Report: ${reportUrl}`,
    amount ? `Amount: ${amount}` : "",
    payment?.paymentId ? `Payment ID: ${payment.paymentId}` : "",
    "",
    offer.next,
    "Your report stays in your workspace. It does not expire.",
    offer.scope
  ]
    .filter((line) => line !== "")
    .join("\n");

  const html = [
    emailEyebrow(recipientType === "admin" ? "New payment" : "Payment received"),
    emailHeading(intro),
    emailDetails([
      ["Site", fixRequest.target_url],
      ["Amount", amount],
      ["Payment ID", payment?.paymentId || ""]
    ]),
    emailText(offer.next, { size: 14 }),
    emailText("Your report stays in your workspace. It does not expire.", { size: 14 }),
    emailButton(reportUrl, "Open report"),
    emailFootnote(offer.scope)
  ].join("");

  return {
    subject,
    text,
    html,
    preheader: `${intro} Site: ${target}.`,
    reportUrl,
    reportTitle: report?.title || target
  };
}

function paymentNotificationOffer(offerKey) {
  if (offerKey === OFFER_KEYS.REPAIR_SPRINT) {
    return {
      name: "Repair Sprint",
      adminIntro: "Repair Sprint payment received.",
      ownerIntro: "We received your Repair Sprint payment.",
      next: "Next: we start the repair and email you when work begins.",
      scope:
        "This covers carrying out the repairs you approved for this report, with delivery proof for each one. We don't promise rankings."
    };
  }
  return {
    name: "Fix Pack",
    adminIntro: "Fix Pack payment received.",
    ownerIntro: "We received your Fix Pack payment.",
    next: "Next: apply the fixes in your report. We re-check your site every 3 days and email you the before-and-after once they land.",
    scope: FIX_PACK_SCOPE
  };
}

export function buildStatusNotificationEmail({
  appOrigin,
  fixRequest,
  report,
  recipientType,
  status,
  beforeAfter = null
}) {
  const normalizedStatus = normalizeFixRequestStatus(status, fixRequest.status || "new");
  const reportUrl = `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.report_id)}`;
  const deliveryUrl = fixRequest.delivery_url || "";
  const finalReportUrl = fixRequest.final_report_id
    ? `${appOrigin}/beta/reports/${encodeURIComponent(fixRequest.final_report_id)}`
    : "";
  const target = fixRequest.target_host || hostname(fixRequest.target_url) || "site";
  const customerNote = String(fixRequest.customer_note || "")
    .replace(/\s+/g, " ")
    .trim();
  const subject =
    normalizedStatus === "delivered"
      ? recipientType === "admin"
        ? `Fix Pack marked delivered: ${target}`
        : `Fix Pack delivered: ${target}`
      : recipientType === "admin"
        ? `Fix Pack marked in progress: ${target}`
        : `Fix Pack started: ${target}`;
  const intro =
    normalizedStatus === "delivered"
      ? recipientType === "admin"
        ? "Fix Pack marked delivered."
        : "Your Fix Pack is done."
      : recipientType === "admin"
        ? "Fix Pack marked in progress."
        : "We've started work on your Fix Pack.";
  const timeline = [
    fixRequest.due_at ? `Expected by: ${formatEmailDate(fixRequest.due_at)}` : "",
    fixRequest.next_update_at ? `Next update by: ${formatEmailDate(fixRequest.next_update_at)}` : ""
  ].filter(Boolean);
  const proof = beforeAfterSummaryLines(beforeAfter);
  const text = [
    intro,
    "",
    `Site: ${fixRequest.target_url}`,
    `Original report: ${reportUrl}`,
    deliveryUrl ? `Delivery: ${deliveryUrl}` : "",
    finalReportUrl ? `Final rerun: ${finalReportUrl}` : "",
    customerNote ? `Note: ${customerNote}` : "",
    ...timeline,
    ...proof,
    "",
    "Your reports stay in your workspace. They do not expire.",
    FIX_PACK_SCOPE
  ]
    .filter((line) => line !== "")
    .join("\n");

  const primary = deliveryUrl
    ? { href: deliveryUrl, label: "Open delivery notes" }
    : finalReportUrl
      ? { href: finalReportUrl, label: "Open final rerun" }
      : { href: reportUrl, label: "Open report" };
  const delivered = normalizedStatus === "delivered";
  const html = [
    emailEyebrow(delivered ? "Delivered" : "In progress"),
    emailHeading(intro),
    emailDetails([
      ["Site", fixRequest.target_url],
      ["Original report", emailLink(reportUrl, "Open report"), { html: true }],
      deliveryUrl ? ["Delivery", emailLink(deliveryUrl, "Open delivery notes"), { html: true }] : null,
      finalReportUrl ? ["Final rerun", emailLink(finalReportUrl, "Open final rerun"), { html: true }] : null,
      ["Note", customerNote],
      ["Expected by", fixRequest.due_at ? formatEmailDate(fixRequest.due_at) : ""],
      ["Next update by", fixRequest.next_update_at ? formatEmailDate(fixRequest.next_update_at) : ""],
      ...beforeAfterRows(beforeAfter)
    ]),
    emailText("Your reports stay in your workspace. They do not expire.", { size: 14 }),
    emailButton(primary.href, primary.label),
    emailFootnote(FIX_PACK_SCOPE)
  ].join("");

  return {
    subject,
    text,
    html,
    preheader: `${intro} Site: ${target}.`,
    reportUrl,
    reportTitle: report?.title || target
  };
}

function sourceLines(sources = []) {
  return (sources || []).map((entry) => {
    const money = Object.entries(entry.fixPackRevenueMinor || {})
      .map(([currency, minor]) => `${currency} ${(minor / 100).toFixed(2)}`)
      .join(", ");
    return `${entry.source}: ${entry.signIns} sign-ins, ${entry.buyers} paid${money ? ` (Fix Packs ${money})` : ""}`;
  });
}

function salesLines(sales, subscriptions, revenue) {
  if (!sales) return [];
  return [
    ...(subscriptions
      ? [
          `Subscribers now: ${subscriptions.pro} Pro, ${subscriptions.agency} Agency, MRR about $${subscriptions.mrrUsd}${subscriptions.yearly ? ` (${subscriptions.yearly} paid yearly, counted at a twelfth)` : ""}. Ended in the last 7 days: ${subscriptions.endedLast7Days}`
        ]
      : []),
    `Sign-ins: ${sales.signIns}, audits finished: ${sales.auditsCompleted}`,
    `Fix Pack checkouts: ${sales.fixPackCheckouts} started, ${sales.fixPacksPaid} paid`,
    `Plan checkouts: ${sales.planCheckouts} started, ${sales.plansStarted} plans started`,
    `Fix Packs delivered and kept, all time: ${sales.fixPacksKept}`,
    ...revenueLines(revenue)
  ];
}

const usd = (minor) => `$${Math.round(Number(minor || 0) / 100).toLocaleString("en-US")}`;
const pctText = (value) => (value === null || value === undefined ? "n/a" : `${value}%`);

function revenueLines(revenue) {
  if (!revenue?.month) return [];
  const { month, lastMonth, rates, channels = [] } = revenue;
  const rateLine = (label, entry) =>
    `${label}: ${entry.refunded} refunded (${pctText(entry.refundPct)}), ${entry.disputed} disputed (${pctText(entry.disputePct)}) of ${entry.paid} paid`;
  return [
    `MRR ${usd(month.endMinor)} from ${month.endAccounts} accounts, ARPA ${usd(month.arpaMinor)}. This month: +${usd(month.newMinor)} new, +${usd(month.expansionMinor)} expansion, +${usd(month.reactivationMinor)} reactivation, -${usd(month.contractionMinor)} contraction, -${usd(month.churnMinor)} churned`,
    ...(lastMonth
      ? [`Last month (${lastMonth.month}): NRR ${pctText(lastMonth.nrrPct)}, GRR ${pctText(lastMonth.grrPct)}`]
      : []),
    ...(rates
      ? [rateLine("Fix Packs, 30 days", rates.fixPacks), rateLine("All Dodo payments, 30 days", rates.allPayments)]
      : []),
    ...(channels.length
      ? [
          `Lifetime revenue by first touch: ${channels.map((row) => `${row.channel} ${usd(row.revenueMinor)} from ${row.payers} (LTV ${usd(row.ltvMinor)})`).join(", ")}`
        ]
      : [])
  ];
}

function healthLines(health, cancelReasons = []) {
  if (!health) return [];
  return [
    ...(cancelReasons.length
      ? [`Cancel reasons, 30 days: ${cancelReasons.map((row) => `${row.reason} ${row.count}`).join(", ")}`]
      : []),
    `Activation: ${health.activation.activated} of ${health.activation.cohort} sign-ins from 1 to 30 days ago ran an audit (${health.activation.pct}%)`,
    `Retention: ${health.retention.retained} of ${health.retention.subscribers} subscribers older than 28 days audited in the last 28 days (${health.retention.pct}%)`,
    ...(health.heaviest || []).map(
      (row) => `Heaviest, 30 days: ${row.owner}: ${row.audits} audits, ${row.pages} pages, ${row.aiAnswers} AI answers`
    )
  ];
}

function aiEngineLines(engines = []) {
  return (engines || []).map(
    (engine) =>
      `${engine.failing ? "FAILING: " : ""}${engine.provider} ${engine.model}: ${engine.answered} answered, ${engine.failed} failed${
        engine.failing
          ? `. Every call failed, so the model may be retired. Check the provider's deprecations page and set a new model in the worker's AI_VISIBILITY_*_MODEL variable. Last error: ${engine.lastError}`
          : ""
      }`
  );
}

export function buildOpsDigestEmail({ appOrigin, snapshot }) {
  const failingEngines = (snapshot.aiEngines || []).filter((engine) => engine.failing).length;
  const subject = `SEO Fix Kit ops digest: ${snapshot.openPaid} paid open, ${snapshot.overdue} overdue${
    failingEngines ? `, ${failingEngines} AI engine${failingEngines === 1 ? "" : "s"} failing` : ""
  }`;
  const sales = salesLines(snapshot.sales, snapshot.subscriptions, snapshot.revenue);
  const sources = sourceLines(snapshot.sources);
  const health = healthLines(snapshot.health, snapshot.cancelReasons);
  const engines = aiEngineLines(snapshot.aiEngines);
  const slos = snapshot.reliability?.slos || [];
  const upstream = snapshot.reliability?.upstream || [];
  const spend = snapshot.reliability?.spend || [];
  const text = [
    "SEO Fix Kit daily ops digest.",
    "",
    `Paid open: ${snapshot.openPaid}`,
    `In progress: ${snapshot.inProgress}`,
    `Delivered today: ${snapshot.deliveredToday}`,
    `Overdue: ${snapshot.overdue}`,
    `Webhook errors: ${snapshot.webhookErrors}`,
    `Email errors: ${snapshot.emailErrors}`,
    `Audits: ${snapshot.runningJobs ?? 0} running, ${snapshot.queuedJobs ?? 0} queued, ${snapshot.failedJobs24h ?? 0} failed in 24h`,
    `Monitors overdue: ${snapshot.overdueSchedules ?? 0}`,
    snapshot.support ? `Support: ${supportStatsLine(snapshot.support)}` : "",
    snapshot.oldestOpenCreatedAt ? `Oldest open request: ${snapshot.oldestOpenCreatedAt}` : "",
    ...(sales.length ? ["", "Sales, last 7 days:", ...sales] : []),
    ...(sources.length ? ["", "Where they came from, last 7 days:", ...sources] : []),
    ...(health.length ? ["", "Account health:", ...health] : []),
    ...(engines.length ? ["", "AI answer engines, last 24 hours:", ...engines] : []),
    ...(snapshot.speed?.length ? ["", "Speed:", ...snapshot.speed] : []),
    ...(slos.length ? ["", "Service levels:", ...slos] : []),
    ...(upstream.length ? ["", "Upstream providers not green:", ...upstream] : []),
    ...(spend.length ? ["", "Spend and backups:", ...spend] : []),
    "",
    `Admin: ${appOrigin}/beta/admin`
  ]
    .filter(Boolean)
    .join("\n");
  const section = (title, lines) => (lines.length ? emailSubheading(title) + emailList(lines, { tone: "muted" }) : "");
  const html = [
    emailEyebrow("Daily ops digest"),
    emailHeading(`${snapshot.openPaid} paid open, ${snapshot.overdue} overdue`),
    emailDetails([
      ["Paid open", String(snapshot.openPaid)],
      ["In progress", String(snapshot.inProgress)],
      ["Delivered today", String(snapshot.deliveredToday)],
      ["Overdue", String(snapshot.overdue)],
      ["Webhook errors", String(snapshot.webhookErrors)],
      ["Email errors", String(snapshot.emailErrors)],
      [
        "Audits",
        `${snapshot.runningJobs ?? 0} running, ${snapshot.queuedJobs ?? 0} queued, ${snapshot.failedJobs24h ?? 0} failed in 24h`
      ],
      ["Monitors overdue", String(snapshot.overdueSchedules ?? 0)],
      ...(snapshot.support ? [["Support", supportStatsLine(snapshot.support)]] : []),
      ["Oldest open request", snapshot.oldestOpenCreatedAt || ""]
    ]),
    section("Sales, last 7 days", sales),
    section("Where they came from, last 7 days", sources),
    section("AI answer engines, last 24 hours", engines),
    section("Account health", health),
    section("Speed", snapshot.speed || []),
    section("Service levels", slos),
    section("Upstream providers not green", upstream),
    section("Spend and backups", spend),
    emailButton(`${appOrigin}/beta/admin`, "Open admin queue")
  ].join("");
  return { subject, text, html, preheader: `${snapshot.openPaid} paid open, ${snapshot.overdue} overdue.` };
}

export function normalizeEmail(input) {
  const email = String(input || "")
    .trim()
    .toLowerCase();
  if (email.length > 254) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  return email;
}

function senderEmail(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/<([^>]+)>/);
  return match ? match[1] : raw;
}

export function formatEmailDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value || "");
  return `${date.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })} (UTC)`;
}

function beforeAfterRows(summary) {
  return beforeAfterSummaryLines(summary).map((line) => {
    const [label, ...rest] = line.split(": ");
    return [label, rest.join(": ").replace(" -> ", " → ")];
  });
}

export function buildBillingAlertEmail({ text }) {
  const [first = "", ...rest] = String(text || "").split("\n");
  const rows = [];
  const notes = [];
  for (const line of rest) {
    const match = line.match(/^([^:]{1,40}): (.*)$/);
    if (match) rows.push([match[1], match[2]]);
    else if (line.trim()) notes.push(line);
  }
  const headline = first.replace(/^Billing alert:\s*/, "");
  return {
    text,
    html: [
      emailEyebrow("Billing alert", "bad"),
      emailHeading(headline),
      emailDetails(rows),
      ...notes.map((line) => emailText(line, { size: 14 }))
    ].join(""),
    preheader: headline
  };
}

export function buildOpsAlertEmail({ appOrigin, line }) {
  return {
    subject: `SEO Fix Kit alert: ${line}`,
    text: `${line}\n\nAdmin queue: ${appOrigin}/beta/admin`,
    html: [
      emailEyebrow("Ops alert", "bad"),
      emailHeading(line),
      emailButton(`${appOrigin}/beta/admin`, "Open admin queue")
    ].join(""),
    preheader: line
  };
}

function beforeAfterSummaryLines(summary) {
  if (!summary || typeof summary !== "object") return [];
  const lines = [];
  if (Number.isFinite(Number(summary.beforeScore)) && Number.isFinite(Number(summary.afterScore))) {
    const delta = Number(summary.afterScore) - Number(summary.beforeScore);
    lines.push(`Score: ${summary.beforeScore} -> ${summary.afterScore} (${delta >= 0 ? "+" : ""}${delta})`);
  }
  if (Number.isFinite(Number(summary.beforeFindings)) && Number.isFinite(Number(summary.afterFindings))) {
    const fixed = Math.max(0, Number(summary.beforeFindings) - Number(summary.afterFindings));
    lines.push(`Problems: ${summary.beforeFindings} -> ${summary.afterFindings} (${fixed} fewer)`);
  }
  return lines;
}

function formatMoneyMinorUnits(currency, amount) {
  const code = String(currency || "").toUpperCase();
  const value = Number(amount || 0);
  if (!code || !Number.isFinite(value)) return "";
  const zeroDecimalCurrencies = new Set([
    "BIF",
    "CLP",
    "DJF",
    "GNF",
    "JPY",
    "KMF",
    "KRW",
    "MGA",
    "PYG",
    "RWF",
    "UGX",
    "VND",
    "VUV",
    "XAF",
    "XOF",
    "XPF"
  ]);
  const divisor = zeroDecimalCurrencies.has(code) ? 1 : 100;
  return `${code} ${(value / divisor).toFixed(divisor === 1 ? 0 : 2)}`;
}
