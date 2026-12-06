const REGIONS = ["Africa", "America", "Antarctica", "Asia", "Atlantic", "Australia", "Europe", "Indian", "Pacific"];

export const DATE_LOCALES = [
  "en-US",
  "en-GB",
  "en-AU",
  "en-CA",
  "en-IN",
  "es-ES",
  "es-MX",
  "de-DE",
  "fr-FR",
  "fr-CA",
  "pt-BR",
  "pt-PT",
  "it-IT",
  "nl-NL",
  "ja-JP",
  "hi-IN",
  "pl-PL",
  "sv-SE",
  "tr-TR",
  "id-ID",
  "ko-KR",
  "zh-CN",
  "ar-SA"
];

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function browserLocale() {
  const tag = typeof navigator === "undefined" ? "en-US" : navigator.language || "en-US";
  try {
    return Intl.getCanonicalLocales(tag)[0] || "en-US";
  } catch {
    return "en-US";
  }
}

function offsetLabel(zone) {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "shortOffset" })
      .formatToParts(new Date())
      .find((item) => item.type === "timeZoneName");
    return part?.value || "";
  } catch {
    return "";
  }
}

function cityName(zone) {
  return zone.split("/").slice(1).join(" – ").replace(/_/g, " ") || zone;
}

export function timeZoneGroups(extra = []) {
  const all =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [browserTimeZone(), "UTC"];
  const zones = [...new Set([...all, ...extra.filter(Boolean)])].filter((zone) => zone !== "UTC");
  return REGIONS.map((region) => ({
    region,
    zones: zones
      .filter((zone) => zone.startsWith(`${region}/`))
      .map((zone) => ({ value: zone, label: `${cityName(zone)} (${offsetLabel(zone)})` }))
      .sort((a, b) => a.label.localeCompare(b.label))
  })).filter((group) => group.zones.length);
}

export function localeName(tag) {
  try {
    const name = new Intl.DisplayNames([tag], { type: "language" }).of(tag);
    return name ? name.charAt(0).toLocaleUpperCase(tag) + name.slice(1) : tag;
  } catch {
    return tag;
  }
}

export function sampleDate(locale, timeZone) {
  const tag = locale || "en-US";
  const zone = timeZone || "UTC";
  try {
    const now = new Date();
    const date = new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(now);
    const label = new Intl.DateTimeFormat(tag, { timeZone: zone, timeZoneName: "short" })
      .formatToParts(now)
      .find((item) => item.type === "timeZoneName")?.value;
    return label ? `${date} ${label}` : date;
  } catch {
    return "";
  }
}
