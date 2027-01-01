import { unquoted } from "./quoted-value.js";
import { isPrivateHostname } from "./url-safety.js";
import { INVALID_URL_MESSAGE, PRIVATE_URL_MESSAGE } from "./public-check/url.js";

export const VERSION = "0.9.0";

/** @description Turns what a user typed into a full http or https address without a fragment, adding https:// when no scheme is given. Throws on other schemes and on embedded credentials.
 * @param {unknown} input
 * @returns {string}
 */
export function normalizeUrl(input) {
  const trimmed = unquoted(input || "");
  const explicitScheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(trimmed);
  if (explicitScheme && !/^https?$/i.test(explicitScheme[1])) {
    throw new Error(`Unsupported URL scheme "${explicitScheme[1]}".`);
  }
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(withProtocol);
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are not supported.");
  }
  url.hash = "";
  return url.href;
}

/** @description Whether an address may be audited: a valid public http or https URL on a host that is not private.
 * @param {string | URL} value
 * @returns {{ ok: boolean; error?: string; [field: string]: unknown }}
 */
export function publicAuditUrlStatus(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, error: "Enter a valid public website URL." };
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return { ok: false, error: "Only public http and https URLs can be audited." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    isPrivateHostname(host)
  ) {
    return { ok: false, error: PRIVATE_URL_MESSAGE };
  }

  if (!host.includes(".") && !host.includes(":")) {
    return { ok: false, error: "Enter a valid public website URL." };
  }

  return { ok: true };
}

/** @description What is wrong with an address typed for an audit, in the words the audit API answers with, or "" when it can be audited. The audit form checks it before starting a run and POST /api/audit refuses with it.
 * @param {unknown} input
 * @returns {string}
 */
export function auditAddressError(input) {
  let url;
  try {
    url = normalizeUrl(input);
  } catch {
    return INVALID_URL_MESSAGE;
  }
  const status = publicAuditUrlStatus(url);
  return status.ok ? "" : status.error || INVALID_URL_MESSAGE;
}
