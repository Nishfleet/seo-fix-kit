const crypto = require("node:crypto");

const API = "https://seofixkit.com";
const SIGNATURE_MAX_AGE_SECONDS = 300;

const EVENTS = [
  ["Audit Finished", "audit.completed", "An audit finished, with the score and problem counts."],
  ["Audit Failed", "audit.failed", "An audit couldn't finish."],
  [
    "Page Broke Since Last Audit",
    "page.critical_change",
    "A page turned noindex, got blocked, errors, redirects or lost its title."
  ],
  [
    "Search Clicks Dropped",
    "traffic.dropped",
    "Google search clicks fell well below the usual level for those weekdays."
  ],
  ["Ranking Dropped", "rank.dropped", "A tracked keyword lost positions."],
  ["AI Citation Lost", "ai_visibility.citation_lost", "An AI assistant stopped citing your site for a prompt."],
  ["Fix Drafted", "repair_action.drafted", "A fix was drafted."],
  ["Fix Approved", "repair_action.approved", "A fix was approved."],
  ["Fix Applied", "repair_action.applied", "A fix was applied to the site."],
  ["Fix Confirmed", "repair_action.fixed", "A rerun confirmed a fix."],
  ["Fixed Problem Came Back", "repair_action.regressed", "A rerun found a problem you had fixed."],
  ["Client Approved a Fix", "repair_action.client_approved", "A client approved a fix in the portal."],
  ["Client Rejected a Fix", "repair_action.client_rejected", "A client rejected a fix in the portal."],
  ["New Lead", "lead.created", "Someone used your audit form."],
  ["Crawlers Went Silent", "crawlers.silent", "Search or AI crawlers stopped visiting."],
  ["Connection Broke", "connection.broken", "A connected account stopped working."],
  ["Domain or Certificate Expiring", "site.expiring", "A domain or TLS certificate expires soon."],
  ["Large Crawl Created", "large_crawl.created", "A large crawl started."],
  ["Large Crawl Ready", "large_crawl.ready_to_merge", "A large crawl is ready to merge."],
  ["Mentioned in a Comment", "comment.mentioned", "A teammate mentioned you in a comment."]
].map(([name, value, description]) => ({ name, value, description }));

const reportLink = (reportId) => (reportId ? `${API}/beta/reports/${reportId}` : "");

function siteHost(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
}

function withReportLink(payload = {}) {
  const data = payload.data || {};
  const reportId = data.report?.id || data.report_id || data.audit?.report_id || payload.report_id || "";
  return { ...payload, report_link: reportLink(reportId) };
}

function verifySignature(secret, header, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret) return true;
  const parts = Object.fromEntries(
    String(header || "")
      .split(",")
      .map((part) => part.trim().split("="))
      .filter((pair) => pair.length === 2)
  );
  const timestamp = Number(parts.t);
  if (!parts.v1 || !Number.isFinite(timestamp)) return false;
  if (Math.abs(nowSeconds - timestamp) > SIGNATURE_MAX_AGE_SECONDS) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${parts.t}.${rawBody}`).digest("hex");
  const given = Buffer.from(String(parts.v1));
  const wanted = Buffer.from(expected);
  return given.length === wanted.length && crypto.timingSafeEqual(given, wanted);
}

module.exports = { API, EVENTS, reportLink, siteHost, verifySignature, withReportLink };
