import { cleanText } from "./text.js";

const LIMIT = 50;

/** @type {Record<string, string>} */
const CRITICAL_REASONS = {
  noindex: "now says noindex",
  robots: "is now blocked by robots.txt",
  canonicalised: "now points its canonical at another URL",
  status: "now returns an error",
  redirect: "now redirects"
};

/** @param {any} [page] @returns {string} */
const pageKey = (page = {}) => {
  const raw = page.url || page.finalUrl || "";
  try {
    const url = new URL(raw);
    url.hash = "";
    return `${url.host.replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "") || "/"}${url.search}`;
  } catch {
    return String(raw);
  }
};

/** @param {any} [page] */
const facts = (page = {}) => {
  const rendered = page.rendered || {};
  const raw = page.static || {};
  /** @param {string} key */
  const pick = (key) => (rendered[key] !== undefined && rendered[key] !== null ? rendered[key] : raw[key]);
  return {
    status: Number(page.status ?? rendered.status ?? 0),
    title: cleanText(pick("title") || "", 200),
    description: cleanText(pick("description") || "", 300),
    h1: cleanText((pick("h1s") || [])[0] || "", 200),
    canonical: String(pick("canonical") || ""),
    schemaTypes: [
      ...new Set((pick("schemaTypes") || []).filter((/** @type {unknown} */ type) => type && type !== "invalid-json"))
    ],
    reasons: new Map(
      (page.indexability?.reasons || []).map((/** @type {any} */ reason) => [reason.code, reason.label || reason.code])
    )
  };
};

/** @param {any} [page] @returns {string} */
const label = (page = {}) => {
  try {
    const url = new URL(page.finalUrl || page.url);
    return `${url.pathname}${url.search}` || "/";
  } catch {
    return String(page.url || "");
  }
};

/** @param {any} [currentReport] @param {any} [previousReport] */
export function buildPageChanges(currentReport = {}, previousReport = null) {
  const empty = { status: "first_run", compared: 0, critical: [], changes: [], recovered: [] };
  if (!previousReport || !Array.isArray(previousReport.pages)) return empty;
  const before = new Map(previousReport.pages.map((/** @type {any} */ page) => [pageKey(page), page]));
  const critical = [];
  const changes = [];
  const recovered = [];
  let compared = 0;
  for (const page of currentReport.pages || []) {
    const old = before.get(pageKey(page));
    if (!old || page.isHtml === false || old.isHtml === false) continue;
    compared += 1;
    const now = facts(page);
    const then = facts(old);
    const base = { pageUrl: page.finalUrl || page.url, pageLabel: label(page) };
    for (const [code, reason] of now.reasons) {
      if (then.reasons.has(code) || !CRITICAL_REASONS[code]) continue;
      critical.push({
        ...base,
        kind: code,
        title: `${base.pageLabel} ${CRITICAL_REASONS[code]}`,
        before: code === "status" ? `HTTP ${then.status || "?"}` : "indexable",
        after: code === "status" ? `HTTP ${now.status || "no response"}` : cleanText(reason, 240)
      });
    }
    if (then.reasons.size && !now.reasons.size)
      recovered.push({ ...base, kind: "indexable", title: `${base.pageLabel} can be indexed again` });
    if (then.title && !now.title)
      critical.push({
        ...base,
        kind: "title_removed",
        title: `${base.pageLabel} lost its title`,
        before: then.title,
        after: ""
      });
    for (const [kind, field, name] of /** @type {Array<[string, "title" | "description" | "h1", string]>} */ ([
      ["title_changed", "title", "Title"],
      ["description_changed", "description", "Meta description"],
      ["h1_changed", "h1", "H1"]
    ])) {
      if (kind === "title_changed" && !now.title) continue;
      if (then[field] !== now[field])
        changes.push({
          ...base,
          kind,
          title: `${name} changed on ${base.pageLabel}`,
          before: then[field],
          after: now[field]
        });
    }
    if (then.canonical && now.canonical && then.canonical !== now.canonical && !now.reasons.has("canonicalised"))
      changes.push({
        ...base,
        kind: "canonical_changed",
        title: `Canonical changed on ${base.pageLabel}`,
        before: then.canonical,
        after: now.canonical
      });
    const lost = then.schemaTypes.filter((type) => !now.schemaTypes.includes(type));
    if (lost.length)
      changes.push({
        ...base,
        kind: "schema_removed",
        title: `Structured data removed from ${base.pageLabel}`,
        before: then.schemaTypes.join(", "),
        after: now.schemaTypes.join(", ")
      });
  }
  return {
    status: "ready",
    compared,
    critical: critical.slice(0, LIMIT),
    changes: changes.slice(0, LIMIT),
    recovered: recovered.slice(0, LIMIT),
    criticalCount: critical.length,
    changesCount: changes.length
  };
}
