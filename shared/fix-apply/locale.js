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
