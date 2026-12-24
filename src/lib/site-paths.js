import { hostKey } from "./format.js";

export function sitePath(host) {
  return `/beta/sites/${encodeURIComponent(hostKey(host))}`;
}

export function siteHostFromPath(pathname = "") {
  const match = pathname.match(/^\/beta\/sites\/([^/]+)\/?$/);
  if (!match) return "";
  try {
    return hostKey(decodeURIComponent(match[1]));
  } catch {
    return "";
  }
}

/** @param {string} [search] the query string of a /beta address @returns {boolean} true when the visitor chose to create an account */
export function wantsNewAccount(search = "") {
  return new URLSearchParams(search).get("signup") === "1";
}
