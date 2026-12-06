const crypto = require("node:crypto");
const { EVENTS } = require("./events.js");

const API = "https://seofixkit.com";
const SIGNATURE_MAX_AGE_SECONDS = 300;

const reportLink = (reportId) => (reportId ? `${API}/beta/reports/${reportId}` : "");

function siteHost(value) {
  return String(value || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split(/[/?#]/, 1)[0]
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
