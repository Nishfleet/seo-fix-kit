import { normalizeUrl, publicAuditUrlStatus } from "../../shared/audit-basics.js";
import { hasValidHostLabels } from "../../shared/url.js";
import {
  accessTokenSchema,
  cleanText,
  emailSchema,
  httpUrlSchema,
  inviteCodeSchema,
  isoDateSchema,
  parsedOrEmpty,
  reportIdSchema,
  uuidSchema
} from "./validation.js";
import { hostname as safeHostname } from "../../shared/url.js";

/** @param {unknown} value */
const normalizeDnsTxt = (value) =>
  String(value || "")
    .replace(/\\"/g, '"')
    .replaceAll('" "', "")
    .replaceAll('"', "")
    .trim();

/** @param {unknown} value */
const normalizeDnsHost = (value) => cleanReportDomain(String(value || "").replace(/\.$/, ""));

/** @param {unknown} input @returns {string} */
function cleanReportDomain(input) {
  let value = String(input || "")
    .trim()
    .toLowerCase();
  if (!value) return "";
  value = value
    .replace(/^https?:\/\//, "")
    .split("/")[0]
    .split("?")[0]
    .split("#")[0]
    .replace(/\.$/, "");
  value = value.split(":")[0];
  if (value.length < 4 || value.length > 253) return "";
  if (!value.includes(".")) return "";
  if (/[^a-z0-9.-]/.test(value)) return "";
  if (value.includes("..") || value.startsWith(".") || value.endsWith(".")) return "";
  if (value === "localhost" || value.endsWith(".localhost")) return "";
  if (/^\d+\.\d+\.\d+\.\d+$/.test(value)) return "";
  if (value.endsWith(".internal") || value.endsWith(".invalid")) return "";
  return value;
}

/** @param {string} [host] @param {{ SEOFIXKIT_APP_HOSTS?: string }} [env] */
function workerAppHost(host = "", env = {}) {
  const clean = cleanReportDomain(host);
  if (!clean) return true;
  const appHosts = new Set([
    "seofixkit.com",
    "www.seofixkit.com",
    ...String(env.SEOFIXKIT_APP_HOSTS || "")
      .split(",")
      .map((value) => cleanReportDomain(value))
      .filter(Boolean)
  ]);
  return appHosts.has(clean) || clean.endsWith(".seofixkit.com") || clean.endsWith(".workers.dev");
}

/** @param {unknown} input
 * @returns {{ host: string, error: string }}
 */
function claimHostCheck(input) {
  const raw = String(input || "").trim();
  if (!raw) return { host: "", error: "Enter the domain you want to verify, like example.com." };
  try {
    const url = new URL(normalizeUrl(raw));
    const check = publicAuditUrlStatus(url.href);
    if (!check.ok) return { host: "", error: check.error || "Enter a valid public website URL." };
    if (!hasValidHostLabels(url.hostname)) return { host: "", error: "Enter a valid public website URL." };
    return { host: url.hostname.toLowerCase().replace(/\.$/, ""), error: "" };
  } catch {
    return { host: "", error: "Enter a valid public website URL." };
  }
}

/** @param {unknown} input */
const claimHostFromInput = (input) => claimHostCheck(input).host;

/** @param {unknown} input */
const normalizeEmail = (input) => parsedOrEmpty(emailSchema, String(input || ""));

/** @param {unknown} input */
const cleanInviteCode = (input) => parsedOrEmpty(inviteCodeSchema, String(input || ""));

/** @param {unknown} input */
const cleanAccessToken = (input) => parsedOrEmpty(accessTokenSchema, String(input || ""));

/** @param {unknown} input */
function cleanAccessMode(input) {
  const mode = String(input || "")
    .trim()
    .toLowerCase();
  return ["invite", "self-serve", "founder-override", "support", "api"].includes(mode) ? mode : "invite";
}

/** @param {number} length */
const randomHex = (length) =>
  [...crypto.getRandomValues(new Uint8Array(length))].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** @param {unknown} value */
function clampScheduleInterval(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 7) return 7;
  if (parsed <= 14) return 14;
  return 30;
}

/** @param {unknown} value */
function scheduleCadenceLabel(value) {
  const days = clampScheduleInterval(value);
  if (days === 7) return "Weekly";
  if (days === 14) return "Every 2 weeks";
  return "Monthly";
}

/** @param {unknown} input @param {number} maxLength */
function cleanUrlText(input, maxLength) {
  const url = parsedOrEmpty(httpUrlSchema, cleanText(input, maxLength));
  return url ? new URL(url).href.slice(0, maxLength) : "";
}

/** @param {unknown} input */
function cleanIsoDateText(input) {
  const value = cleanText(input, 80);
  return value ? parsedOrEmpty(isoDateSchema, value) : "";
}

/** @param {unknown} input */
const isSafeUuid = (input) => uuidSchema.safeParse(String(input || "")).success;

/** @param {unknown} value a JSON string; anything else gives the fallback @param {any} fallback @returns {any} */
function parseJson(value, fallback) {
  try {
    return JSON.parse(/** @type {string} */ (value || ""));
  } catch {
    return fallback;
  }
}

/** @param {Date} now */
function hourWindow(now) {
  const resetAt = new Date(now);
  resetAt.setUTCMinutes(0, 0, 0);
  resetAt.setUTCHours(resetAt.getUTCHours() + 1);
  return { key: now.toISOString().slice(0, 13), resetAt };
}

/** @param {Date} now */
function dayWindow(now) {
  const resetAt = new Date(now);
  resetAt.setUTCHours(0, 0, 0, 0);
  resetAt.setUTCDate(resetAt.getUTCDate() + 1);
  return { key: now.toISOString().slice(0, 10), resetAt };
}

/** @param {number} seconds */
const isoSecondsFromNow = (seconds) => new Date(Date.now() + seconds * 1000).toISOString();

/** @param {number} days */
const isoDaysFromNow = (days) => isoSecondsFromNow(days * 24 * 60 * 60);

/** @param {string | number | Date} value @param {unknown} days */
function isoDaysFromDate(value, days) {
  const start = new Date(value);
  const base = Number.isNaN(start.getTime()) ? Date.now() : start.getTime();
  return new Date(base + Number(days || 0) * 24 * 60 * 60 * 1000).toISOString();
}

/** @param {unknown} value */
const isSafeReportId = (value) => reportIdSchema.safeParse(value).success;

const DELETED_ACCOUNT_PREFIX = "deleted-account:";

/** @param {unknown} value */
const isDeletedAccountEmail = (value) => String(value || "").startsWith(DELETED_ACCOUNT_PREFIX);

export {
  DELETED_ACCOUNT_PREFIX,
  claimHostCheck,
  claimHostFromInput,
  clampScheduleInterval,
  cleanAccessMode,
  cleanAccessToken,
  cleanInviteCode,
  cleanIsoDateText,
  cleanReportDomain,
  cleanText,
  cleanUrlText,
  dayWindow,
  hourWindow,
  isDeletedAccountEmail,
  isSafeReportId,
  isSafeUuid,
  isoDaysFromDate,
  isoDaysFromNow,
  isoSecondsFromNow,
  normalizeDnsHost,
  normalizeDnsTxt,
  normalizeEmail,
  parseJson,
  randomHex,
  safeHostname,
  scheduleCadenceLabel,
  workerAppHost
};
