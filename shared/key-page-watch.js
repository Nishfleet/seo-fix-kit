export const KEY_PAGE_LIMIT = 10;
export const KEY_PAGE_CADENCE = {
  agency: { label: "every hour", minutes: 55 },
  pro: { label: "every day", minutes: 23 * 60 + 45 }
};

/** @param {string} [value] @returns {string} */
const comparable = (value = "") => {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
};

/** @typedef {{ url?: string, isHtml?: boolean } | null | undefined} ReportPageLink */
/** @typedef {{ title?: string, description?: string, h1s?: string[], canonical?: string, robots?: string, schemaTypes?: string[] }} KeyPageFacts */
/** @typedef {{ url?: string, finalUrl?: string, status?: unknown, redirected?: unknown, isHtml?: boolean,
 *   headers?: Record<string, string | undefined>, static?: KeyPageFacts,
 *   indexability?: { reasons?: { code?: string, label?: string }[] } }} KeyPage */

/** @param {string} [targetUrl] @param {ReportPageLink[]} [reportPages] @param {number} [limit] @returns {string[]} */
export function keyPageUrls(targetUrl = "", reportPages = [], limit = KEY_PAGE_LIMIT) {
  const hostOf = (/** @type {string} */ value) => {
    try {
      return new URL(value).host.replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  const host = hostOf(targetUrl);
  if (!host) return [];
  const seen = new Set();
  const urls = [];
  for (const candidate of [targetUrl, ...reportPages.map((page) => (page?.isHtml === false ? "" : page?.url || ""))]) {
    const key = comparable(candidate).replace(/^(https?:\/\/)www\./, "$1");
    if (!key || seen.has(key)) continue;
    if (hostOf(candidate) !== host) continue;
    seen.add(key);
    urls.push(candidate);
    if (urls.length >= limit) break;
  }
  return urls;
}

/** @param {KeyPage} [page] */
export function keyPageSnapshot(page = {}) {
  /** @type {KeyPageFacts} */
  const facts = page.static || {};
  return {
    url: page.url,
    finalUrl: page.finalUrl || page.url,
    status: Number(page.status || 0),
    redirected: Boolean(page.redirected),
    isHtml: page.isHtml !== false,
    headers: page.headers?.["x-robots-tag"] ? { "x-robots-tag": page.headers["x-robots-tag"] } : {},
    static: {
      title: facts.title || "",
      description: facts.description || "",
      h1s: (facts.h1s || []).slice(0, 1),
      canonical: facts.canonical || "",
      robots: facts.robots || "",
      schemaTypes: [...new Set(facts.schemaTypes || [])].slice(0, 20)
    },
    indexability: { reasons: (page.indexability?.reasons || []).map(({ code, label }) => ({ code, label })) }
  };
}

/** @param {{ status?: string, revoked_at?: string | null, offer_key?: string }[] | null} [entitlements]
 * @returns {"agency" | "pro" | null} */
export function keyPageWatchPlan(entitlements = []) {
  const active = new Set(
    (entitlements || []).filter((row) => row?.status === "active" && !row.revoked_at).map((row) => row.offer_key)
  );
  if (active.has("agency_workspace")) return "agency";
  if (active.has("proof_monitoring")) return "pro";
  return null;
}

/** @typedef {{ pages?: unknown[] } | null} KeyPageSnapshotSet */
/** @typedef {{ critical?: { title?: string }[], criticalCount?: unknown } | null} KeyPageChange */

/** @param {Record<string, unknown>} [schedule] the audit_schedules row; its key_pages_* text columns are read
 * @param {(text: string) => unknown} [parse]
 * @description The two JSON columns are only written by the key page check from its own snapshot and change
 * objects, so the parsed values are cast to those shapes; every field is still read optionally. */
export function keyPageWatchSummary(schedule = {}, parse = JSON.parse) {
  const read = (/** @type {unknown} */ value) => {
    try {
      return value ? parse(String(value)) : null;
    } catch {
      return null;
    }
  };
  const snapshot = /** @type {KeyPageSnapshotSet} */ (read(schedule.key_pages_json));
  const change = /** @type {KeyPageChange} */ (read(schedule.key_pages_change_json));
  return {
    pages: snapshot?.pages?.length || 0,
    checkedAt: String(schedule.key_pages_checked_at || ""),
    lastChangeAt: String(schedule.key_pages_change_at || ""),
    lastChange: change?.critical?.[0]?.title || "",
    lastChangeCount: Number(change?.criticalCount || 0)
  };
}
