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

export function languageDirection(code) {
  return RTL_LANGUAGES.includes(String(code || "")) ? "rtl" : "ltr";
}

export const MAX_TRANSLATED_STRINGS = 600;

const FINDING_FIELDS = ["title", "why", "fix", "acceptance"];
const PLAN_FIELDS = ["title", "fix", "acceptance"];

export function isReportLanguage(code) {
  return Object.hasOwn(REPORT_LANGUAGES, String(code || ""));
}

export function translationStrings(report = {}) {
  const strings = new Set();
  const add = (value) => {
    const text = String(value || "").trim();
    if (text && strings.size < MAX_TRANSLATED_STRINGS) strings.add(text);
  };
  for (const finding of report.findings || []) for (const field of FINDING_FIELDS) add(finding[field]);
  for (const item of report.repairPlan || []) for (const field of PLAN_FIELDS) add(item[field]);
  return [...strings];
}

function translated(item, fields, dictionary) {
  const next = { ...item };
  for (const field of fields) {
    const text = String(item[field] || "").trim();
    if (text && dictionary[text]) next[field] = dictionary[text];
  }
  return next;
}

export function translateReport(report, dictionary) {
  if (!report || !dictionary) return report;
  return {
    ...report,
    findings: (report.findings || []).map((finding) => translated(finding, FINDING_FIELDS, dictionary)),
    repairPlan: (report.repairPlan || []).map((item) => translated(item, PLAN_FIELDS, dictionary))
  };
}
