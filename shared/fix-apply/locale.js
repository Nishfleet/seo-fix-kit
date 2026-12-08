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

export function translatedLocale(pageUrl, defaultLocale = "") {
  let url;
  try {
    url = new URL(pageUrl);
  } catch {
    return null;
  }
  const parts = url.pathname.split("/").filter(Boolean);
  const lang = url.searchParams.get("lang") || "";
  const found = parts.length > 1 && LOCALE_SEGMENT.test(parts[0]) ? parts[0] : LOCALE_SEGMENT.test(lang) ? lang : "";
  if (!found) return null;
  const code = found.toLowerCase();
  const main = String(defaultLocale || "")
    .toLowerCase()
    .replace("_", "-");
  if (main && (code === main || (!code.includes("-") && code === baseLanguage(main)))) return null;
  return code;
}

export function translatedRefusal(pageUrl, platform, where, defaultLocale = "") {
  const locale = translatedLocale(pageUrl, defaultLocale);
  return locale ? { ok: false, reason: translatedPageReason(platform, locale, where) } : null;
}
