import { unquoted } from "../quoted-value.js";

const MAX_URL_LENGTH = 2000;

/** @param {unknown} value */
export function checkedPageUrl(value) {
  const raw = unquoted(value || "");
  if (!raw || raw.length > MAX_URL_LENGTH) return "";
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return "";
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return "";
  if (!parsed.hostname.includes(".")) return "";
  return parsed.href;
}

/** @param {unknown} value */
export function checkHandoffHref(value) {
  const url = checkedPageUrl(value);
  return url ? `/beta?url=${encodeURIComponent(url)}` : "/beta";
}

/** @param {unknown} search @param {unknown} stored */
export function handoffPageUrl(search, stored) {
  return checkedPageUrl(new URLSearchParams(String(search || "")).get("url")) || checkedPageUrl(stored);
}

const BETA_PATH = /^\/beta(\/[A-Za-z0-9._/-]*)?$/;

/** @param {unknown} value */
function safeBetaPath(value) {
  const path = String(value || "");
  if (path.length > 200 || !BETA_PATH.test(path) || path.includes("..") || path.includes("//")) return "/beta";
  return path;
}

const CHOSEN_PLANS = new Set(["proof_monitoring", "agency_workspace"]);
const CHOSEN_INTERVALS = new Set(["month", "year"]);

/** @param {unknown} search */
export function chosenPlan(search) {
  const params = new URLSearchParams(String(search || ""));
  const plans = params.getAll("plan");
  if (plans.length !== 1 || !CHOSEN_PLANS.has(plans[0])) return null;
  const intervals = params.getAll("interval");
  return {
    plan: plans[0],
    interval: intervals.length === 1 && CHOSEN_INTERVALS.has(intervals[0]) ? intervals[0] : "month"
  };
}

/** @param {unknown} pathname @param {unknown} [checkedUrl] @param {unknown} [search] */
export function betaReturnPath(pathname, checkedUrl = "", search = "") {
  const url = checkedPageUrl(checkedUrl);
  const path = safeBetaPath(pathname);
  const chosen = chosenPlan(search);
  const query = [
    url ? `url=${encodeURIComponent(url)}` : "",
    chosen ? `plan=${chosen.plan}&interval=${chosen.interval}` : ""
  ].filter(Boolean);
  return query.length ? `${path}?${query.join("&")}` : path;
}

const RETURN_KEYS = ["url", "plan", "interval"];

/** @param {unknown} value */
export function safeBetaReturnPath(value) {
  const raw = String(value || "").trim();
  const mark = raw.indexOf("?");
  const path = safeBetaPath(mark < 0 ? raw : raw.slice(0, mark));
  if (mark < 0) return path;
  const params = new URLSearchParams(raw.slice(mark + 1));
  const keys = [...params.keys()];
  if (!keys.length || keys.some((key) => !RETURN_KEYS.includes(key))) return path;
  if (RETURN_KEYS.some((key) => params.getAll(key).length > 1)) return path;
  return betaReturnPath(path, params.get("url") || "", raw.slice(mark));
}
