/** @typedef {import("./types").LocaleOptions} LocaleOptions */
/** @typedef {import("./types").PageFetcher} PageFetcher */
/** @typedef {import("./types").LocaleConnection} LocaleConnection */

export const LOCALE_SEGMENT = /^[a-z]{2}(-[a-z]{2,4})?$/i;

export function languageName(locale = "") {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(locale);
    return name && name.toLowerCase() !== locale.toLowerCase() ? `${name} (${locale})` : locale;
  } catch {
    return locale;
  }
}

/** @param {string} platform
 * @param {string} locale
 * @param {string} where */
export const translatedPageReason = (platform, locale, where) =>
  `This is the ${languageName(locale)} version of the page. ${platform} keeps translated SEO separately, so change it in ${where}. Applying it here would overwrite the main-language page.`;

/** @param {unknown} code */
const baseLanguage = (code) => String(code).toLowerCase().split(/[-_]/)[0];
/** @param {unknown} code */
const norm = (code) =>
  String(code || "")
    .toLowerCase()
    .replace("_", "-");
/** @param {string} code */
const isLanguage = (code) => languageName(code) !== code;

/** @param {string} pageUrl */
export function localeCandidate(pageUrl) {
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return "";
  }
  const parts = url.pathname.split("/").filter(Boolean);
  const lang = url.searchParams.get("lang") || "";
  const found = parts.length > 1 && LOCALE_SEGMENT.test(parts[0]) ? parts[0] : LOCALE_SEGMENT.test(lang) ? lang : "";
  return found.toLowerCase();
}

/** @param {string | undefined} code
 * @param {string[]} [locales] */
export function matchLocale(code, locales = []) {
  const want = norm(code);
  if (!want) return "";
  return (
    locales.find((item) => norm(item) === want) ||
    locales.find((item) => !want.includes("-") && baseLanguage(item) === want) ||
    locales.find((item) => !norm(item).includes("-") && baseLanguage(want) === norm(item)) ||
    ""
  );
}

/** @param {string} pageUrl
 * @param {LocaleOptions | string | null} [options] a site's locale facts, or just its default locale */
export function translatedLocale(pageUrl, options = {}) {
  const opts = typeof options === "string" || options == null ? { defaultLocale: options || "" } : options;
  const code = localeCandidate(pageUrl);
  if (!code) return null;
  const locales = Array.isArray(opts.locales) && opts.locales.length ? opts.locales.map(norm) : null;
  const defaults = [opts.defaultLocale, ...(opts.defaults || [])].map(norm).filter(Boolean);
  /** @param {string} main */
  const isMain = (main) => code === main || (!code.includes("-") && code === baseLanguage(main));
  if (locales) {
    const match = locales.find((item) => item === code || (!code.includes("-") && baseLanguage(item) === code));
    if (!match) return null;
    return defaults.some((main) => main === match || isMain(main)) ? null : code;
  }
  if (!isLanguage(code)) return null;
  return defaults.some(isMain) ? null : code;
}

/** @param {string} pageUrl
 * @param {string} platform
 * @param {string} where
 * @param {LocaleOptions | string | null} [options]
 * @returns {{ ok: false, reason: string } | null} */
export function translatedRefusal(pageUrl, platform, where, options = "") {
  const locale = translatedLocale(pageUrl, options);
  return locale ? { ok: false, reason: translatedPageReason(platform, locale, where) } : null;
}

const HTML_LANG = /<html\b[^>]*?\blang\s*=\s*["']?([a-z]{2,3}(?:[-_][a-z0-9]{2,8})*)/i;

/** @param {PageFetcher | undefined} fetchPage
 * @param {string | undefined} siteHost */
export async function homePageLanguage(fetchPage, siteHost) {
  if (!fetchPage || !siteHost) return "";
  try {
    const response = await fetchPage(`https://${siteHost}/`);
    if (!response?.ok) return "";
    return (
      String(await response.text())
        .slice(0, 50_000)
        .match(HTML_LANG)?.[1] || ""
    ).toLowerCase();
  } catch {
    return "";
  }
}

/** @type {Map<string, { at: number, value: LocaleOptions }>} */
const LOCALE_CACHE = new Map();
const LOCALE_TTL_MS = 10 * 60 * 1000;

/** @param {LocaleConnection | null | undefined} connection
 * @param {string} platform
 * @param {() => LocaleOptions | null | undefined | Promise<LocaleOptions | null | undefined>} loadLocales
 * @param {PageFetcher} [fetchPage]
 * @returns {Promise<LocaleOptions>} */
export async function siteLocales(connection, platform, loadLocales, fetchPage) {
  const key = `${platform}:${connection?.id ?? ""}`;
  const cached = LOCALE_CACHE.get(key);
  if (cached && Date.now() - cached.at < LOCALE_TTL_MS) return cached.value;
  const loaded = await Promise.resolve()
    .then(loadLocales)
    .catch(() => null);
  /** @type {LocaleOptions} */
  const options = { ...(loaded || {}) };
  if (!options.defaultLocale) options.defaultLocale = connection?.meta?.locale || "";
  if (!options.defaultLocale && !options.defaults?.length) {
    options.defaultLocale = await homePageLanguage(fetchPage, connection?.siteHost);
  }
  if ((loaded || options.defaultLocale) && connection?.id != null) {
    if (LOCALE_CACHE.size > 500) LOCALE_CACHE.clear();
    LOCALE_CACHE.set(key, { at: Date.now(), value: options });
  }
  return options;
}

/** @param {string} pageUrl
 * @param {LocaleConnection | null | undefined} connection
 * @param {string} platform
 * @param {string} where
 * @param {() => LocaleOptions | null | undefined | Promise<LocaleOptions | null | undefined>} loadLocales
 * @param {PageFetcher} [fetchPage] */
export async function translatedRefusalFor(pageUrl, connection, platform, where, loadLocales, fetchPage) {
  if (!localeCandidate(pageUrl)) return null;
  return translatedRefusal(pageUrl, platform, where, await siteLocales(connection, platform, loadLocales, fetchPage));
}
