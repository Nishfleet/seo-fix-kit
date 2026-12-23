export function parseUrl(value = "") {
  try {
    return new URL(String(value));
  } catch {
    return null;
  }
}

export function hostname(value = "") {
  return parseUrl(value)?.hostname.toLowerCase() || "";
}

export function bareHost(value = "") {
  return hostname(value).replace(/^www\./, "");
}

export function onSite(value = "", site = "") {
  const host = bareHost(value);
  const own = bareHost(site);
  if (!host || !own) return true;
  return host === own || host.endsWith(`.${own}`) || own.endsWith(`.${host}`);
}

export function safeOrigin(value = "") {
  return parseUrl(value)?.origin || "";
}

export function absoluteUrl(value = "", baseUrl = "") {
  try {
    return new URL(String(value), baseUrl || undefined).href;
  } catch {
    return "";
  }
}

export function withoutHash(value = "") {
  const url = parseUrl(value);
  if (!url) return String(value || "").split("#")[0];
  url.hash = "";
  return url.href;
}

export function stripHash(value = "") {
  const url = parseUrl(value);
  if (!url) return String(value || "");
  url.hash = "";
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.href;
}

export function pathLabel(value = "") {
  const url = parseUrl(value);
  if (!url) return value || "page";
  return url.pathname === "/" ? "home" : url.pathname;
}
