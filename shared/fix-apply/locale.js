export const LOCALE_SEGMENT = /^[a-z]{2}(-[a-z]{2,4})?$/i;

export function languageName(locale = "") {
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(locale);
    return name && name.toLowerCase() !== locale.toLowerCase() ? `${name} (${locale})` : locale;
  } catch {
    return locale;
  }
}

export const translatedPageReason = (platform, locale, where) =>
  `This is the ${languageName(locale)} version of the page. ${platform} keeps translated SEO separately, so change it in ${where}. Applying it here would overwrite the main-language page.`;

const baseLanguage = (code) => String(code).toLowerCase().split(/[-_]/)[0];
const norm = (code) =>
  String(code || "")
    .toLowerCase()
    .replace("_", "-");
const isLanguage = (code) => languageName(code) !== code;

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

export function translatedLocale(pageUrl, options = {}) {
  const opts = typeof options === "string" || options == null ? { defaultLocale: options || "" } : options;
  const code = localeCandidate(pageUrl);
  if (!code) return null;
  const locales = Array.isArray(opts.locales) && opts.locales.length ? opts.locales.map(norm) : null;
  const defaults = [opts.defaultLocale, ...(opts.defaults || [])].map(norm).filter(Boolean);
  const isMain = (main) => code === main || (!code.includes("-") && code === baseLanguage(main));
  if (locales) {
    const match = locales.find((item) => item === code || (!code.includes("-") && baseLanguage(item) === code));
    if (!match) return null;
    const mains = defaults.length ? defaults : [locales.find((item) => baseLanguage(item) === "en") || locales[0]];
    return mains.some((main) => main === match || isMain(main)) ? null : code;
  }
  if (!isLanguage(code)) return null;
  return (defaults.length ? defaults : ["en"]).some(isMain) ? null : code;
}

export function translatedRefusal(pageUrl, platform, where, options = "") {
  const locale = translatedLocale(pageUrl, options);
  return locale ? { ok: false, reason: translatedPageReason(platform, locale, where) } : null;
}

const LOCALE_CACHE = new Map();
const LOCALE_TTL_MS = 10 * 60 * 1000;
export async function translatedRefusalFor(pageUrl, connection, platform, where, loadLocales) {
  if (!localeCandidate(pageUrl)) return null;
  const key = `${platform}:${connection?.id ?? ""}`;
  const cached = LOCALE_CACHE.get(key);
  let loaded = cached && Date.now() - cached.at < LOCALE_TTL_MS ? cached.value : null;
  if (!loaded) {
    loaded = await Promise.resolve()
      .then(loadLocales)
      .catch(() => null);
    if (loaded && connection?.id != null) {
      if (LOCALE_CACHE.size > 500) LOCALE_CACHE.clear();
      LOCALE_CACHE.set(key, { at: Date.now(), value: loaded });
    }
  }
  const options = { ...(loaded || {}) };
  if (!options.defaultLocale) options.defaultLocale = connection?.meta?.locale || "";
  return translatedRefusal(pageUrl, platform, where, options);
}
