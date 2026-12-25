export const REPORT_LANGUAGES = {
  es: "Español",
  de: "Deutsch",
  fr: "Français",
  pt: "Português",
  it: "Italiano",
  nl: "Nederlands",
  ja: "日本語",
  hi: "हिन्दी",
  pl: "Polski",
  sv: "Svenska",
  tr: "Türkçe",
  id: "Bahasa Indonesia",
  ko: "한국어",
  zh: "简体中文",
  ar: "العربية",
  he: "עברית",
  fa: "فارسی",
  ur: "اردو"
};

export const RTL_LANGUAGES = Object.freeze(["ar", "he", "fa", "ur"]);

/** @param {unknown} code @returns {"rtl" | "ltr"} */
export function languageDirection(code) {
  return RTL_LANGUAGES.includes(String(code || "")) ? "rtl" : "ltr";
}

export const MAX_TRANSLATED_STRINGS = 600;

const FINDING_FIELDS = ["title", "why", "fix", "acceptance"];
const PLAN_FIELDS = ["title", "fix", "acceptance"];

/** @param {unknown} code @returns {boolean} */
export function isReportLanguage(code) {
  return Object.hasOwn(REPORT_LANGUAGES, String(code || ""));
}

/** @param {{ findings?: any[], repairPlan?: any[] }} [report] @returns {string[]} */
export function translationStrings(report = {}) {
  /** @type {Set<string>} */
  const strings = new Set();
  /** @param {unknown} value */
  const add = (value) => {
    const text = String(value || "").trim();
    if (text && strings.size < MAX_TRANSLATED_STRINGS) strings.add(text);
  };
  for (const finding of report.findings || []) for (const field of FINDING_FIELDS) add(finding[field]);
  for (const item of report.repairPlan || []) for (const field of PLAN_FIELDS) add(item[field]);
  return [...strings];
}

/** @param {any} item @param {string[]} fields @param {Record<string, string>} dictionary @returns {any} */
function translated(item, fields, dictionary) {
  const next = { ...item };
  for (const field of fields) {
    const text = String(item[field] || "").trim();
    if (text && dictionary[text]) next[field] = dictionary[text];
  }
  return next;
}

/** @param {any} report @param {Record<string, string> | null | undefined} dictionary @returns {any} */
export function translateReport(report, dictionary) {
  if (!report || !dictionary) return report;
  return {
    ...report,
    findings: (report.findings || []).map((/** @type {any} */ finding) =>
      translated(finding, FINDING_FIELDS, dictionary)
    ),
    repairPlan: (report.repairPlan || []).map((/** @type {any} */ item) => translated(item, PLAN_FIELDS, dictionary))
  };
}
