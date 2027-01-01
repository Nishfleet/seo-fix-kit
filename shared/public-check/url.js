import { unquoted } from "../quoted-value.js";

export const URL_EMPTY_MESSAGE = "Enter the address of a public page, like example.com/about.";

export const INVALID_URL_MESSAGE = "Enter a valid public website URL.";

const INVALID_URL = INVALID_URL_MESSAGE;

export const PRIVATE_URL_MESSAGE = "Private and local addresses can’t be checked. Enter a public website address.";

const PRIVATE_HOST =
  /^(localhost|.+\.(localhost|local|internal|home\.arpa))$|^(0|10|127)\.|^169\.254\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|^\[(::1?|f[cd]|fe[89ab])/;

export const PUBLIC_URL_MAX_LENGTH = 2048;

export const HOST_NAME_TOO_LONG_MESSAGE =
  "That website name is too long. Each part between the dots can have up to 63 characters, and the whole name up to 253.";

export function hostNameError(host = "") {
  const name = String(host || "").replace(/\.$/, "");
  return name.length > 253 || name.split(".").some((label) => label.length > 63) ? HOST_NAME_TOO_LONG_MESSAGE : "";
}

export const urlTooLongMessage = (max = PUBLIC_URL_MAX_LENGTH) =>
  `That address is too long. Use a URL of ${max.toLocaleString("en-US")} characters or fewer.`;

/** @param {unknown} value */
export function publicUrlError(value) {
  const trimmed = unquoted(value || "");
  if (!trimmed) return URL_EMPTY_MESSAGE;
  if (trimmed.length > PUBLIC_URL_MAX_LENGTH) return urlTooLongMessage();
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return INVALID_URL;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return INVALID_URL;
  const host = parsed.hostname.toLowerCase();
  if (PRIVATE_HOST.test(host)) return PRIVATE_URL_MESSAGE;
  if (hostNameError(host)) return HOST_NAME_TOO_LONG_MESSAGE;
  if (!/^(\[.*\]|[a-z0-9._-]+)$/.test(host) || (!host.includes(".") && !host.includes(":"))) return INVALID_URL;
  return "";
}
