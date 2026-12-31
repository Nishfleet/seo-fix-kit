import { longDate, shortDate, shortDateTime } from "./look-date.js";
import { newLookOn } from "./new-look.js";

/** @param {{ display?: string } | null} [metric] */
export function metricDisplay(metric) {
  return metric?.display || "unknown";
}

/** @param {{ savingsMs?: number, savingsBytes?: number, displayValue?: string, score?: number | null }} item */
export function performanceOpportunityLabel(item) {
  const parts = [];
  if (item.savingsMs) parts.push(`${Math.round(item.savingsMs)}ms`);
  if (item.savingsBytes) parts.push(formatBytes(item.savingsBytes));
  if (item.displayValue) parts.push(item.displayValue);
  if (item.score !== null && item.score !== undefined) parts.push(`${item.score}/100`);
  return parts.join(" · ") || "needs review";
}

/** @param {unknown} value */
export function formatBytes(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "0 B";
  if (number < 1024) return `${Math.round(number)} B`;
  if (number < 1024 * 1024) return `${Math.round(number / 1024)} KB`;
  return `${(number / (1024 * 1024)).toFixed(1)} MB`;
}

/** @param {unknown} value */
export function formatMs(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "0ms";
  if (number < 1000) return `${Math.round(number)}ms`;
  return `${(number / 1000).toFixed(1)}s`;
}

/** @param {unknown} value */
export function hostKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
}

/** @param {{ sites?: { status?: string, host?: string }[], schedules?: { targetHost?: string, targetUrl?: string }[] } | null} [accountData] */
export function webhookSiteChoices(accountData) {
  const hosts = [
    ...(accountData?.sites || []).filter((site) => site.status === "verified").map((site) => site.host),
    ...(accountData?.schedules || []).map((schedule) => schedule.targetHost || schedule.targetUrl)
  ]
    .map(hostKey)
    .filter(Boolean);
  return [...new Set(hosts)].sort();
}

/** @param {{ beforeScore?: unknown, afterScore?: unknown, beforeFindings?: unknown, afterFindings?: unknown } | null} [summary] */
export function beforeAfterText(summary) {
  if (!summary) return "";
  const beforeScore = Number(summary.beforeScore || 0);
  const afterScore = Number(summary.afterScore || 0);
  const beforeFindings = Number(summary.beforeFindings || 0);
  const afterFindings = Number(summary.afterFindings || 0);
  const scoreDelta = afterScore - beforeScore;
  const fixed = Math.max(0, beforeFindings - afterFindings);
  return `Score ${beforeScore} to ${afterScore} (${scoreDelta >= 0 ? "+" : ""}${scoreDelta}). Problems ${beforeFindings} to ${afterFindings} (${fixed} fewer).`;
}

/** @param {string | number | Date | null} [value] */
export function formatDate(value) {
  if (!value) return "";
  if (newLookOn()) return shortDateTime(value);
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export const COUNT_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** @param {unknown} value */
export function formatCount(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return "0";
  return COUNT_FORMAT.format(number);
}

/** @param {unknown} value */
export function formatPercent(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number)) return "0%";
  return `${Math.round(number * 1000) / 10}%`;
}

/** @param {unknown} value */
export function formatPosition(value) {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number <= 0) return "n/a";
  return String(Math.round(number * 10) / 10);
}

/** @param {unknown} value */
export function signedNumber(value) {
  const number = Number(value || 0);
  return number > 0 ? `+${formatCount(number)}` : formatCount(number);
}

/** @param {string | number | Date | null} [value] */
export function datetimeLocalValue(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

/** @param {unknown} value */
export function formatLoadMs(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "unknown";
  if (number < 1000) return `${Math.round(number)}ms`;
  return `${(number / 1000).toFixed(1)}s`;
}

/** @param {string} value */
export function safeHostnameLabel(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return "saved report";
  }
}

/** @param {string} value */
export function safeUrlLabel(value) {
  try {
    const url = new URL(value);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return "page";
  }
}

/** @param {string} url
 * @param {string | null} [startUrl]
 */
export function pathLabel(url, startUrl) {
  try {
    const parsed = new URL(url);
    if (startUrl && new URL(startUrl).pathname === parsed.pathname) return "home";
    return parsed.pathname || "/";
  } catch {
    return url;
  }
}

/** @param {{ id?: string, title?: string }} finding */
export function findingAnchor(finding) {
  return `finding-${String(finding.id || finding.title || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")}`;
}

const DAY_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** @param {string | number | Date | null} [value] */
export function formatShortDate(value) {
  if (!value) return "";
  const timeZone = DAY_ONLY.test(String(value)) ? "UTC" : undefined;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", timeZone }).format(new Date(value));
}

/** @param {string | number | Date | null} [value] */
export function formatDay(value) {
  if (!value) return "";
  if (newLookOn()) {
    if (DAY_ONLY.test(String(value))) return shortDate(value);
    const local = new Date(value);
    return shortDate(new Date(Date.UTC(local.getFullYear(), local.getMonth(), local.getDate())));
  }
  const timeZone = DAY_ONLY.test(String(value)) ? "UTC" : undefined;
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric", timeZone }).format(
    new Date(value)
  );
}

/** @param {string | null} [value]
 * @param {number} [now]
 */
export function dataAge(value, now = Date.now()) {
  const at = Date.parse(value || "");
  if (!Number.isFinite(at)) return "";
  const days = Math.max(0, Math.floor((now - at) / 86_400_000));
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (days < 14) return format.format(-days, "day");
  if (days < 60) return format.format(-Math.round(days / 7), "week");
  return format.format(-Math.round(days / 30), "month");
}

/** @param {string} [url] the report's page @param {string} [checkedAt]
 * @returns {string} the line under a report view's title */
export const viewMetaLine = (url, checkedAt) =>
  [url ? safeHostnameLabel(url) : "", `Checked ${checkedAt ? longDate(checkedAt) : "just now"}`]
    .filter(Boolean)
    .join(" · ");
