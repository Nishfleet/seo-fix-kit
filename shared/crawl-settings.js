export const CRAWL_PATTERN_LIMIT = 20;
export const CRAWL_URL_LIST_LIMIT = 500;
const PATTERN_CHARS = 200;
const CREDENTIAL_CHARS = 200;

/** @type {Record<string, { label: string, value: string, robotsAgent: string }>} */
export const CRAWL_USER_AGENTS = {
  seofixkit: { label: "SEO Fix Kit (default)", value: "", robotsAgent: "SEOFixKit" },
  "googlebot-smartphone": {
    label: "Googlebot smartphone",
    robotsAgent: "Googlebot",
    value:
      "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.204 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
  },
  "googlebot-desktop": {
    label: "Googlebot desktop",
    robotsAgent: "Googlebot",
    value:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Googlebot/2.1; +http://www.google.com/bot.html) Chrome/131.0.6778.204 Safari/537.36"
  },
  bingbot: {
    label: "Bingbot",
    robotsAgent: "bingbot",
    value:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/131.0.0.0 Safari/537.36"
  },
  chrome: {
    label: "Chrome on a laptop",
    robotsAgent: "*",
    value:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  }
};

/** @typedef {{ include: string[], exclude: string[], stripParams: string, paramNames: string[], userAgent: string, urlList: string[], followLinks: boolean }} CrawlSettings */
/** @typedef {{ username: string, password: string, origin: string }} CrawlAuth */
/** @type {Readonly<CrawlSettings>} */
export const EMPTY_CRAWL_SETTINGS = Object.freeze({
  include: [],
  exclude: [],
  stripParams: "none",
  paramNames: [],
  userAgent: "seofixkit",
  urlList: [],
  followLinks: true
});

/** @param {unknown} input @returns {string[]} */
const lines = (input) =>
  (Array.isArray(input) ? input : String(input ?? "").split(/[\r\n,]+/))
    .map((item) => String(item ?? "").trim())
    .filter(Boolean);

/** @param {string} value @param {string} origin */
function sameOriginUrl(value, origin) {
  try {
    const url = new URL(value, origin);
    /** @param {string} host */
    const bare = (host) => host.toLowerCase().replace(/^www\./, "");
    if (!/^https?:$/.test(url.protocol) || bare(url.host) !== bare(new URL(origin).host)) return "";
    url.hash = "";
    return url.href;
  } catch {
    return "";
  }
}

/** @param {string} value */
function hostOf(value) {
  try {
    return new URL(value).host;
  } catch {
    return "";
  }
}

/** @param {string} value */
function originOf(value) {
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

/** @param {any} input @param {string} [targetUrl] */
export function parseCrawlSettings(input = {}, targetUrl = "") {
  if (!input || typeof input !== "object") return { ok: true, settings: { ...EMPTY_CRAWL_SETTINGS }, auth: null };
  const origin = originOf(targetUrl);
  if (!origin) return { ok: false, error: "Add the site address before the crawl settings." };
  const include = lines(input.include);
  const exclude = lines(input.exclude);
  for (const [name, list] of /** @type {Array<[string, string[]]>} */ ([
    ["include", include],
    ["exclude", exclude]
  ])) {
    if (list.length > CRAWL_PATTERN_LIMIT)
      return { ok: false, error: `Use at most ${CRAWL_PATTERN_LIMIT} ${name} patterns.` };
    const long = list.find((item) => item.length > PATTERN_CHARS);
    if (long) return { ok: false, error: `This ${name} pattern is longer than ${PATTERN_CHARS} characters: ${long}` };
  }
  const stripParams = ["all", "listed"].includes(input.stripParams) ? input.stripParams : "none";
  const paramNames = stripParams === "listed" ? lines(input.paramNames).slice(0, CRAWL_PATTERN_LIMIT) : [];
  const userAgent = Object.hasOwn(CRAWL_USER_AGENTS, input.userAgent) ? input.userAgent : "seofixkit";
  const rawList = lines(input.urlList);
  if (rawList.length > CRAWL_URL_LIST_LIMIT) return { ok: false, error: `Paste at most ${CRAWL_URL_LIST_LIMIT} URLs.` };
  /** @type {string[]} */
  const urlList = [];
  for (const item of rawList) {
    const url = sameOriginUrl(item, origin);
    if (!url) return { ok: false, error: `Every URL in the list must be on ${origin}. This one isn't: ${item}` };
    if (!urlList.includes(url)) urlList.push(url);
  }
  const followLinks = urlList.length ? input.followLinks === true : input.followLinks !== false;
  const username = String(input.auth?.username ?? input.username ?? "").slice(0, CREDENTIAL_CHARS);
  const password = String(input.auth?.password ?? input.password ?? "").slice(0, CREDENTIAL_CHARS);
  if (username.includes(":")) return { ok: false, error: "The staging username can't contain a colon." };
  const auth = username || password ? { username, password, origin } : null;
  return { ok: true, settings: { include, exclude, stripParams, paramNames, userAgent, urlList, followLinks }, auth };
}

/** @param {Partial<CrawlSettings>} [settings] */
export function crawlSettingsKey(settings = EMPTY_CRAWL_SETTINGS) {
  const value = { ...EMPTY_CRAWL_SETTINGS, ...settings };
  return JSON.stringify({
    include: value.include,
    exclude: value.exclude,
    stripParams: value.stripParams,
    paramNames: value.paramNames,
    userAgent: value.userAgent,
    urlList: value.urlList,
    followLinks: value.followLinks
  });
}

/** @param {Partial<CrawlSettings>} [settings] */
export function crawlSettingsActive(settings = EMPTY_CRAWL_SETTINGS) {
  return crawlSettingsKey(settings) !== crawlSettingsKey(EMPTY_CRAWL_SETTINGS);
}

/** @param {string} text */
const escapeRegex = (text) => text.replace(/[.+?^${}()|[\]\\]/g, "\\$&");

/** @param {unknown} pattern @returns {(path: string) => boolean} */
export function patternMatcher(pattern) {
  const value = String(pattern);
  if (!value.includes("*")) return (path) => path.includes(value);
  const regex = new RegExp(`^${value.split("*").map(escapeRegex).join(".*")}$`, "i");
  return (path) => regex.test(path);
}

/** @param {Partial<CrawlSettings>} [settings] @param {string} [startUrl] */
export function crawlScope(settings = EMPTY_CRAWL_SETTINGS, startUrl = "") {
  const value = { ...EMPTY_CRAWL_SETTINGS, ...settings };
  const include = value.include.map(patternMatcher);
  const exclude = value.exclude.map(patternMatcher);
  const params = new Set(value.paramNames.map((name) => name.toLowerCase()));
  const startPath = pathOf(startUrl);
  /** @param {string} href */
  const clean = (href) => {
    if (value.stripParams === "none") return href;
    try {
      const url = new URL(href);
      if (value.stripParams === "all") url.search = "";
      else
        for (const key of [...url.searchParams.keys()]) if (params.has(key.toLowerCase())) url.searchParams.delete(key);
      return url.href;
    } catch {
      return href;
    }
  };
  /** @param {string} href */
  const allows = (href) => {
    const path = pathOf(href);
    if (path === startPath) return true;
    if (exclude.some((match) => match(path))) return false;
    return !include.length || include.some((match) => match(path));
  };
  return { clean, allows, followLinks: value.followLinks, seeds: value.urlList };
}

/** @param {string} href */
function pathOf(href) {
  try {
    const url = new URL(href);
    return `${url.pathname}${url.search}`;
  } catch {
    return String(href || "");
  }
}

/** @param {Partial<CrawlSettings> | null} [settings] @param {CrawlAuth | null} [auth] */
export function requestProfile(settings = EMPTY_CRAWL_SETTINGS, auth = null) {
  const userAgent = CRAWL_USER_AGENTS[String(settings?.userAgent)]?.value || "";
  if (!userAgent && !auth) return null;
  return { userAgent, auth: auth ? { ...auth } : null };
}

const isOurAgent = (value = "") => !value || /^SEOFixKit\//.test(value);

/** @typedef {NonNullable<ReturnType<typeof requestProfile>>} RequestProfile */

/** @typedef {(input: string | URL | Request, init?: RequestInit) => Promise<Response> | Response} RequestFetcher */

/** @description Wraps a fetcher so its requests carry the profile's user agent and, on the audited origin, its sign-in. The wrapper returns whatever the fetcher returns. @template {Promise<Response> | Response} R @param {(input: string | URL | Request, init?: RequestInit) => R} fetchImpl @param {RequestProfile | null} profile @returns {(input: string | URL | Request, init?: RequestInit) => R} */
export function profiledFetch(fetchImpl, profile) {
  if (!profile) return fetchImpl;
  const authorization = profile.auth ? `Basic ${btoa(`${profile.auth.username}:${profile.auth.password}`)}` : "";
  return (input, init = {}) => {
    const request = /** @type {{ url?: string, headers?: HeadersInit }} */ (input);
    const url = typeof input === "string" ? input : request?.url || String(input);
    const headers = new Headers(init.headers || (typeof input === "object" ? request.headers : undefined));
    if (profile.userAgent && isOurAgent(headers.get("user-agent") || "")) headers.set("user-agent", profile.userAgent);
    const sameOrigin = Boolean(profile.auth && hostOf(url) === hostOf(profile.auth.origin));
    if (authorization && sameOrigin) headers.set("authorization", authorization);
    return fetchImpl(input, { ...init, headers });
  };
}

/** @template {unknown[]} A
 * @template {import("./audit/types").AuditBrowser} B
 * @param {(...args: A) => Promise<B>} launchBrowser
 * @param {RequestProfile | null} profile
 * @returns {(...args: A) => Promise<B>}
 */
export function profiledBrowser(launchBrowser, profile) {
  if (!profile) return launchBrowser;
  return async (...args) => {
    const browser = await launchBrowser(...args);
    return new Proxy(browser, {
      get(target, property, receiver) {
        if (property !== "newPage") {
          const value = Reflect.get(target, property, receiver);
          return typeof value === "function" ? value.bind(target) : value;
        }
        return async () => {
          const page = await target.newPage(profile);
          if (profile.userAgent) await page.setUserAgent?.(profile.userAgent);
          if (profile.auth)
            await page.authenticate?.({ username: profile.auth.username, password: profile.auth.password });
          return page;
        };
      }
    });
  };
}

/** @param {Partial<CrawlSettings>} [settings] @param {boolean} [hasAuth] */
export function crawlSettingsSummary(settings = EMPTY_CRAWL_SETTINGS, hasAuth = false) {
  const value = { ...EMPTY_CRAWL_SETTINGS, ...settings };
  /** @type {string[]} */
  const parts = [];
  if (value.urlList.length)
    parts.push(
      `${value.urlList.length} listed URL${value.urlList.length === 1 ? "" : "s"}${value.followLinks ? " plus their links" : " only"}`
    );
  if (value.include.length) parts.push(`only ${value.include.join(", ")}`);
  if (value.exclude.length) parts.push(`skipping ${value.exclude.join(", ")}`);
  if (value.stripParams === "all") parts.push("URL parameters ignored");
  if (value.stripParams === "listed" && value.paramNames.length)
    parts.push(`ignoring ?${value.paramNames.join(", ?")}`);
  if (value.userAgent !== "seofixkit") parts.push(`as ${CRAWL_USER_AGENTS[value.userAgent].label}`);
  if (hasAuth) parts.push("signed in to a password-protected site");
  return parts;
}
