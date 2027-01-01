import { unquoted } from "./quoted-value.js";
import {
  emailButton,
  emailDetails,
  emailEyebrow,
  emailHeading,
  emailList,
  emailSubheading,
  emailText
} from "./email-layout.js";
import { FIX_REQUEST_STATUSES as STATUSES } from "./billing-states.js";
import { supportStatsLine } from "./support-metrics.js";

export const FIX_REQUEST_STATUSES = new Set(STATUSES);

export const ADMIN_EDITABLE_FIX_REQUEST_STATUSES = new Set(["checkout_created", "in_progress", "delivered"]);

/** @param {unknown} value @param {string} [fallback] */
export function normalizeFixRequestStatus(value, fallback = "new") {
  const status = String(value || "")
    .trim()
    .toLowerCase();
  return FIX_REQUEST_STATUSES.has(status) ? status : fallback;
}

/** @param {unknown} status */
export function fixRequestStatusLabel(status) {
  /** @type {Record<string, string>} */
  const labels = {
    new: "Request saved",
    checkout_created: "Checkout not finished",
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

/** @typedef {{ status?: string, paid_at?: string | null, paidAt?: string | null, payment_id?: string | null,
 *   paymentId?: string | null, customer_note?: string | null, customerNote?: string | null, delivery_url?: string | null,
 *   deliveryUrl?: string | null, final_report_id?: string | null, finalReportId?: string | null }} FixRequestFields */
/** @typedef {{ status?: string, executable?: number, approvedExecutable?: number, approved_executable?: number }} ProposalSummary */
/** @param {FixRequestFields} [fixRequest] @param {ProposalSummary | null} [proposalSummary] */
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

/** @param {string} id @param {string} label */
const readinessBlocker = (id, label) => ({ id, label });

/** @param {{ EMAIL?: { send?: unknown }, SEOFIXKIT_EMAIL_FROM?: string } | null | undefined} env */
export function isEmailConfigured(env) {
  const emailBindingReady = typeof env?.EMAIL?.send === "function";
  const fromEmail = normalizeEmail(senderEmail(env?.SEOFIXKIT_EMAIL_FROM || ""));
  return Boolean(emailBindingReady && fromEmail);
}

/** @param {{ SEOFIXKIT_ADMIN_EMAIL?: string } | null | undefined} env */
export function adminNotificationEmail(env) {
  return normalizeEmail(env?.SEOFIXKIT_ADMIN_EMAIL || "");
}

/** @typedef {{ source: string, signIns: number, buyers: number, fixPackRevenueMinor?: Record<string, number> }} SourceRow */
/** @param {SourceRow[] | null} [sources] */
function sourceLines(sources = []) {
  return (sources || []).map((entry) => {
    const money = Object.entries(entry.fixPackRevenueMinor || {})
      .map(([currency, minor]) => `${currency} ${(minor / 100).toFixed(2)}`)
      .join(", ");
    return `${entry.source}: ${entry.signIns} sign-ins, ${entry.buyers} paid${money ? ` (Fix Packs ${money})` : ""}`;
  });
}

/** @param {Record<string, number> | null | undefined} sales @param {Record<string, number> | null | undefined} subscriptions @param {any} revenue */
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
    `Fix Packs delivered and kept: ${sales.fixPacksKept7d} in the last 7 days, ${sales.fixPacksKeptAllTime} all time`,
    ...revenueLines(revenue)
  ];
}

/** @param {unknown} minor */
const usd = (minor) => `$${Math.round(Number(minor || 0) / 100).toLocaleString("en-US")}`;
/** @param {number | null | undefined} value */
const pctText = (value) => (value === null || value === undefined ? "n/a" : `${value}%`);

/** @param {any} revenue the revenue section of the ops snapshot */
function revenueLines(revenue) {
  if (!revenue?.month) return [];
  const { month, lastMonth, rates, channels = [] } = revenue;
  /** @param {string} label @param {{ refunded: number, refundPct: number | null, disputed: number, disputePct: number | null, paid: number }} entry */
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
          `Lifetime revenue by first touch: ${channels.map((/** @type {{ channel: string, revenueMinor: number, payers: number, ltvMinor: number }} */ row) => `${row.channel} ${usd(row.revenueMinor)} from ${row.payers} (LTV ${usd(row.ltvMinor)})`).join(", ")}`
        ]
      : [])
  ];
}

/** @param {any} health the account-health section of the ops snapshot @param {Array<{ reason: string, count: number }>} [cancelReasons] */
function healthLines(health, cancelReasons = []) {
  if (!health) return [];
  return [
    ...(cancelReasons.length
      ? [`Cancel reasons, 30 days: ${cancelReasons.map((row) => `${row.reason} ${row.count}`).join(", ")}`]
      : []),
    `Activation: ${health.activation.activated} of ${health.activation.cohort} sign-ins from 1 to 30 days ago ran an audit (${health.activation.pct}%)`,
    `Retention: ${health.retention.retained} of ${health.retention.subscribers} subscribers older than 28 days audited in the last 28 days (${health.retention.pct}%)`,
    ...(health.heaviest || []).map(
      (/** @type {{ owner: string, audits: number, pages: number, aiAnswers: number }} */ row) =>
        `Heaviest, 30 days: ${row.owner}: ${row.audits} audits, ${row.pages} pages, ${row.aiAnswers} AI answers`
    )
  ];
}

/** @typedef {{ provider: string, model: string, answered: number, failed: number, failing?: boolean, lastError?: string }} EngineRow */
/** @param {EngineRow[] | null} [engines] */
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

/** @param {{ failed24h?: number, retrying?: number }} counts lifecycle, activation and feedback emails */
const customerEmailsLine = ({ failed24h = 0, retrying = 0 }) =>
  `${failed24h} failed in 24h, ${retrying} waiting to retry`;
/** @param {{ unlocked24h?: number, rejectedWebhooks24h?: number, failing?: number, apiReady?: boolean, waiting?: number }} checks */
function paymentCheckLine(checks) {
  const parts = [
    `${checks.unlocked24h || 0} unlocked by reconciliation`,
    `${checks.rejectedWebhooks24h || 0} webhooks rejected`,
    `${checks.failing || 0} checks failing`
  ];
  if (checks.apiReady === false && checks.waiting) parts.push(`${checks.waiting} waiting on the Dodo API key`);
  return `${parts.join(", ")} in 24h`;
}

/** @param {{ appOrigin: string, snapshot: Record<string, any> }} input the daily ops snapshot from the admin metrics */
export function buildOpsDigestEmail({ appOrigin, snapshot }) {
  const failingEngines = (snapshot.aiEngines || []).filter((/** @type {EngineRow} */ engine) => engine.failing).length;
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
    snapshot.paymentReconcile ? `Payment checks: ${paymentCheckLine(snapshot.paymentReconcile)}` : "",
    `Email errors: ${snapshot.emailErrors}`,
    `Audits: ${snapshot.runningJobs ?? 0} running, ${snapshot.queuedJobs ?? 0} queued, ${snapshot.failedJobs24h ?? 0} failed in 24h`,
    `Monitors overdue: ${snapshot.overdueSchedules ?? 0}`,
    snapshot.customerEmails ? `Customer emails: ${customerEmailsLine(snapshot.customerEmails)}` : "",
    snapshot.support ? `Support: ${supportStatsLine(snapshot.support)}` : "",
    snapshot.oldestOpenCreatedAt ? `Oldest open request: ${snapshot.oldestOpenCreatedAt}` : "",
    ...(sales.length ? ["", "Sales, last 7 days:", ...sales] : []),
    ...(sources.length ? ["", "Where they came from, last 7 days:", ...sources] : []),
    ...(health.length ? ["", "Account health:", ...health] : []),
    ...(engines.length ? ["", "AI answer engines, last 24 hours:", ...engines] : []),
    ...(snapshot.speed?.length ? ["", "Speed:", ...snapshot.speed] : []),
    ...(snapshot.clientEmail?.length ? ["", "Client email:", ...snapshot.clientEmail] : []),
    ...(slos.length ? ["", "Service levels:", ...slos] : []),
    ...(upstream.length ? ["", "Upstream providers not green:", ...upstream] : []),
    ...(spend.length ? ["", "Spend and backups:", ...spend] : []),
    "",
    `Admin: ${appOrigin}/beta/admin`
  ]
    .filter(Boolean)
    .join("\n");
  /** @param {string} title @param {string[]} lines */
  const section = (title, lines) => (lines.length ? emailSubheading(title) + emailList(lines, { tone: "muted" }) : "");
  const html = [
    emailEyebrow("Daily ops digest"),
    emailHeading(`${snapshot.openPaid} paid open, ${snapshot.overdue} overdue`),
    emailDetails([
      /** @type {[string, string]} */ (["Paid open", String(snapshot.openPaid)]),
      ["In progress", String(snapshot.inProgress)],
      ["Delivered today", String(snapshot.deliveredToday)],
      ["Overdue", String(snapshot.overdue)],
      ["Webhook errors", String(snapshot.webhookErrors)],
      ...(snapshot.paymentReconcile
        ? [/** @type {[string, string]} */ (["Payment checks", paymentCheckLine(snapshot.paymentReconcile)])]
        : []),
      ["Email errors", String(snapshot.emailErrors)],
      [
        "Audits",
        `${snapshot.runningJobs ?? 0} running, ${snapshot.queuedJobs ?? 0} queued, ${snapshot.failedJobs24h ?? 0} failed in 24h`
      ],
      ["Monitors overdue", String(snapshot.overdueSchedules ?? 0)],
      ...(snapshot.customerEmails
        ? [/** @type {[string, string]} */ (["Customer emails", customerEmailsLine(snapshot.customerEmails)])]
        : []),
      ...(snapshot.support ? [/** @type {[string, string]} */ (["Support", supportStatsLine(snapshot.support)])] : []),
      ["Oldest open request", snapshot.oldestOpenCreatedAt || ""]
    ]),
    section("Sales, last 7 days", sales),
    section("Where they came from, last 7 days", sources),
    section("AI answer engines, last 24 hours", engines),
    section("Account health", health),
    section("Speed", snapshot.speed || []),
    section("Client email", snapshot.clientEmail || []),
    section("Service levels", slos),
    section("Upstream providers not green", upstream),
    section("Spend and backups", spend),
    emailButton(`${appOrigin}/beta/admin`, "Open admin queue")
  ].join("");
  return { subject, text, html, preheader: `${snapshot.openPaid} paid open, ${snapshot.overdue} overdue.` };
}

/** @param {unknown} input */
export function normalizeEmail(input) {
  const email = unquoted(input || "").toLowerCase();
  if (email.length > 254) return "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  return email;
}

/** @param {unknown} value */
function senderEmail(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/<([^>]+)>/);
  return match ? match[1] : raw;
}

/** @param {{ text: string }} input */
export function buildBillingAlertEmail({ text }) {
  const [first = "", ...rest] = String(text || "").split("\n");
  /** @type {Array<[string, string]>} */
  const rows = [];
  /** @type {string[]} */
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

/** @param {{ appOrigin: string, line: string }} input */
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

export { buildPaymentNotificationEmail, buildStatusNotificationEmail, formatEmailDate } from "./fix-pack-emails.js";
