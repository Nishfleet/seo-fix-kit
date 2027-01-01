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

/** @param {unknown} value */
export const pathAndQuery = (value) => {
  try {
    const url = new URL(String(value));
    return `${url.pathname}${url.search}`;
  } catch {
    return String(value || "");
  }
};

/** @param {string | URL | null | undefined} url */
export const pathAndQueryOrRoot = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};

/** @param {string | null | undefined} value */
export const pathOnly = (value) => {
  try {
    return new URL(String(value)).pathname || "/";
  } catch {
    return String(value || "");
  }
};

/** @param {string} [value] */
export const shortPath = (value = "") => {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`.slice(0, 80) || "/";
  } catch {
    return String(value).slice(0, 80);
  }
};

/** @param {string} host @returns {boolean} false when a label starts or ends with a hyphen, which no registered name can */
export const hasValidHostLabels = (host) =>
  !host.split(".").some((label) => label.startsWith("-") || label.endsWith("-"));

/** @param {unknown} host */
export const stripWww = (host) =>
  String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
