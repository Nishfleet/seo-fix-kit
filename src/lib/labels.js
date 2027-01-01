import { formatDate } from "./format.js";
import { FIX_PACK_RERUN_SENTENCE } from "../../shared/offers.js";
import { forCount } from "../../shared/for-count.js";

export function growthTypeLabel(type = "") {
  const labels = {
    comparison_outline: "Comparison",
    faq_block: "FAQ brief",
    free_tool_idea: "Free tool",
    internal_link_hub: "Hub",
    page_refresh: "Page refresh"
  };
  return labels[type] || "Draft";
}

export function geoCheckLabel(key) {
  const labels = {
    crawlableContent: "250+ words of text",
    entityClarity: "Title, description and H1",
    answerReadySections: "Question-style headings",
    usefulSchema: "Useful schema",
    internalContext: "Internal links"
  };
  return labels[key] || key;
}

export function repairStatusLabel(status) {
  const labels = {
    open: "Open",
    in_progress: "In progress",
    drafted: "Drafted",
    approved: "Approved",
    applied: "Applied",
    fixed: "Fixed",
    ignored: "Ignored",
    regressed: "Regressed"
  };
  return labels[status] || "Open";
}

export function repairApprovalLabel(state) {
  const labels = { drafted: "Drafted", approved: "Approved", ignored: "Ignored" };
  return labels[state] || "Drafted";
}

export function repairExecutionLabel(state) {
  const labels = { not_started: "Not started", recorded: "Recorded", applied: "Applied", blocked: "Blocked" };
  return labels[state] || "Not started";
}

export function repairActionModeLabel(mode) {
  const labels = {
    self_serve: "Do it yourself",
    teammate: "Teammate",
    fix_pack: "Fix Pack",
    cms_draft: "CMS draft",
    github_pr: "GitHub PR (planned)"
  };
  return labels[mode] || "Do it yourself";
}

export function proposalStatusLabel(status = "") {
  const labels = {
    pending: "Pending",
    approved: "Approved",
    dismissed: "Dismissed",
    draft: "Draft",
    in_progress: "In progress",
    delivered: "Delivered"
  };
  return labels[status] || status || "Pending";
}

const PLAN_RETURNS = {
  "monitoring-return": "pro",
  "proof_monitoring-return": "pro",
  "agency_workspace-return": "agency"
};

export function checkoutReturnNotice(
  param,
  { monitoringActive = false, agencyActive = false, upgradeFailed = false } = {}
) {
  if (param === "cancelled")
    return { tone: "info", text: "Checkout was cancelled. You haven’t been charged.", waiting: false };
  if (param === "expired")
    return { tone: "error", text: "That checkout link expired. Start checkout again.", waiting: false };
  const plan = PLAN_RETURNS[param];
  if (!plan) return null;
  const name = plan === "agency" ? "Agency Workspace" : "Pro";
  const active = plan === "agency" ? agencyActive : monitoringActive || agencyActive;
  if (active) return { tone: "success", text: `Thanks. ${name} is on.`, waiting: false };
  if (plan === "agency" && upgradeFailed)
    return {
      tone: "error",
      text: "The upgrade payment didn’t go through, so you’re still on Pro and nothing changed. Update your card under Manage billing, then try again.",
      waiting: false
    };
  return {
    tone: "info",
    text: `Thanks. ${name} turns on here as soon as the payment is confirmed, usually within a minute.`,
    waiting: true
  };
}

export function checkoutMessage(status, checkoutReturned) {
  if (status === "paid")
    return `Every fix on this report is unlocked. ${FIX_PACK_RERUN_SENTENCE} We then email you the before-and-after.`;
  if (status === "in_progress") return "The repair pass is in progress. Delivery notes will appear here.";
  if (status === "delivered") return "Your repair pass is done. Open the delivery and rerun links below.";
  if (status === "payment_failed") return "Payment didn’t go through. You can open checkout again from this report.";
  if (status === "refunded") return "This Fix Pack was refunded.";
  if (status === "refund_failed")
    return "Your refund didn’t go through yet. Email support@seofixkit.com and we’ll make sure it reaches you.";
  if (status === "disputed") return "This payment is disputed and under review by support.";
  if (checkoutReturned) return "Back from checkout. Payment confirmation from Dodo Payments can take a minute.";
  return "Checkout wasn’t finished, so nothing has been charged.";
}

/** @param {string} status
 * @param {boolean} checkoutReturned
 * @param {string} [serverLabel]
 * @returns {string} the Fix Pack panel's heading; a buyer just back from checkout is waiting on the payment, not unfinished
 */
export function checkoutHeading(status, checkoutReturned, serverLabel) {
  if (checkoutReturned && ["new", "checkout_created"].includes(status)) return "Confirming payment";
  return serverLabel || statusLabel(status);
}

export function statusLabel(status) {
  const labels = {
    new: "Request saved",
    checkout_created: "Checkout not finished",
    queued: "Queued",
    running: "Running",
    completed: "Completed",
    failed: "Failed",
    paid: "Payment confirmed",
    in_progress: "Repair in progress",
    delivered: "Delivered",
    payment_failed: "Payment failed",
    refunded: "Refunded",
    refund_failed: "Refund failed",
    disputed: "Disputed"
  };
  return labels[status] || labels.new;
}

export function auditJobDetail(job = {}) {
  if (job.status === "completed") return `Report saved${job.completedAt ? ` ${formatDate(job.completedAt)}` : ""}.`;
  if (job.status === "failed") return job.error || "The audit didn’t finish. Check the URL and run it again.";
  if (job.status === "running") {
    const done = Number(job.pagesDone || 0);
    const total = Number(job.maxPages || 0);
    return done > 0 && total > 0
      ? `Checked ${Math.min(done, total)} of up to ${total} ${forCount(total, "page", "pages")}${job.criticalSoFar || job.warningsSoFar ? forCount(Number(job.criticalSoFar || 0) + Number(job.warningsSoFar || 0), ", 1 issue so far", `, ${Number(job.criticalSoFar || 0) + Number(job.warningsSoFar || 0)} issues so far`) : ""}…`
      : "Loading pages in a browser…";
  }
  if (job.status === "queued" && Number(job.busyRetries) > 0)
    return `Browsers busy. Retrying every minute (attempt ${Number(job.busyRetries)}), then raw HTML after 10 minutes…`;
  return "Waiting to start…";
}

export function auditScheduleDetail(schedule = {}, formatDay = formatDate) {
  const next = schedule.nextRunAt ? formatDay(schedule.nextRunAt) : "";
  const last = schedule.lastRunAt ? formatDay(schedule.lastRunAt) : "";
  if (schedule.lastReportPath && last) return `Last checked ${last}. Next check ${next || "soon"}.`;
  if (last) return `Last checked ${last}. Next check ${next || "soon"}.`;
  return `First check ${next || "queued"}.`;
}

export function teamRoleLabel(role) {
  const labels = { admin: "Admin", editor: "Editor", viewer: "Viewer" };
  return labels[role] || "Editor";
}

export function expiryDetail(schedule = {}) {
  const expiry = schedule.expiry || {};
  const parts = [];
  if (expiry.domainExpiresAt) parts.push(`Domain renews ${String(expiry.domainExpiresAt).slice(0, 10)}`);
  if (expiry.certExpiresAt) parts.push(`SSL valid until ${String(expiry.certExpiresAt).slice(0, 10)}`);
  return parts.join(" · ");
}

export function uptimeDetail(schedule = {}, included = true) {
  if (!included)
    return "Downtime alerts come with Pro or Agency Workspace: we check the site every 15 minutes and email you if it goes down.";
  const uptime = schedule.uptime || {};
  if (uptime.status === "down") {
    const since = uptime.downSince ? ` since ${formatDate(uptime.downSince)}` : "";
    return `Not answering${since}. ${uptime.lastError || ""} We email you when it is back.`.trim();
  }
  if (uptime.status === "up") return "Up. We check it answers every 15 minutes and email you if it goes down.";
  return "We’ll check it answers every 15 minutes and email you if it goes down.";
}

export function keyPageDetail(schedule = {}, watch = {}) {
  if (!watch.included)
    return "Pro checks your key pages every day, and Agency every hour, for noindex, errors, lost titles and robots blocks.";
  const pages = schedule.keyPages || {};
  const cadence = watch.cadence || "every day";
  if (pages.lastChangeAt && pages.lastChange) {
    const more = pages.lastChangeCount > 1 ? ` and ${pages.lastChangeCount - 1} more` : "";
    return `Key pages: ${pages.lastChange}${more} (${formatDate(pages.lastChangeAt)}). We check ${cadence} and email you when one breaks.`;
  }
  if (pages.checkedAt)
    return `Key pages: ${pages.pages} watched, nothing broken. Last checked ${formatDate(pages.checkedAt)}, again ${cadence}.`;
  return `We’ll check up to 10 key pages ${cadence} for noindex, errors, lost titles and robots blocks.`;
}

/** @param {{ name?: string | null, email?: string }} member
 * @param {...(string | false | null | undefined)} details
 * @returns {string} the line under a teammate's title: the email only when the title is their name */
export const teammateDetails = (member, ...details) =>
  [member.name && member.email, ...details].filter(Boolean).join(" · ");
