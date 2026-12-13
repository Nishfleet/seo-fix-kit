const MAX_URL_LENGTH = 2000;

export function checkedPageUrl(value) {
  const raw = String(value || "").trim();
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

export function checkHandoffHref(value) {
  const url = checkedPageUrl(value);
  return url ? `/beta?url=${encodeURIComponent(url)}` : "/beta";
}

export function handoffPageUrl(search, stored) {
  return checkedPageUrl(new URLSearchParams(String(search || "")).get("url")) || checkedPageUrl(stored);
}

const BETA_PATH = /^\/beta(\/[A-Za-z0-9._/-]*)?$/;

function safeBetaPath(value) {
  const path = String(value || "");
  if (path.length > 200 || !BETA_PATH.test(path) || path.includes("..") || path.includes("//")) return "/beta";
  return path;
}

export function betaReturnPath(pathname, checkedUrl = "") {
  const url = checkedPageUrl(checkedUrl);
  const path = safeBetaPath(pathname);
  return url ? `${path}?url=${encodeURIComponent(url)}` : path;
}

export function safeBetaReturnPath(value) {
  const raw = String(value || "").trim();
  const mark = raw.indexOf("?");
  const path = safeBetaPath(mark < 0 ? raw : raw.slice(0, mark));
  if (mark < 0) return path;
  const params = new URLSearchParams(raw.slice(mark + 1));
  if ([...params.keys()].some((key) => key !== "url") || params.getAll("url").length !== 1) return path;
  return betaReturnPath(path, params.get("url"));
}
