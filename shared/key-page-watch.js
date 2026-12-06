export const KEY_PAGE_LIMIT = 10;
export const KEY_PAGE_CADENCE = {
  agency: { label: "every hour", minutes: 55 },
  pro: { label: "every day", minutes: 23 * 60 + 45 }
};

const comparable = (value = "") => {
  try {
    const url = new URL(value);
    url.hash = "";
    return url.href.replace(/\/$/, "");
  } catch {
    return "";
  }
};

export function keyPageUrls(targetUrl = "", reportPages = [], limit = KEY_PAGE_LIMIT) {
  const hostOf = (value) => {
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
    const key = comparable(candidate);
    if (!key || seen.has(key)) continue;
    if (hostOf(candidate) !== host) continue;
    seen.add(key);
    urls.push(candidate);
    if (urls.length >= limit) break;
  }
  return urls;
}

export function keyPageSnapshot(page = {}) {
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

export function keyPageWatchPlan(entitlements = []) {
  const active = new Set(
    (entitlements || []).filter((row) => row?.status === "active" && !row.revoked_at).map((row) => row.offer_key)
  );
  if (active.has("agency_workspace")) return "agency";
  if (active.has("proof_monitoring")) return "pro";
  return null;
}

export function keyPageWatchSummary(schedule = {}, parse = JSON.parse) {
  const read = (value) => {
    try {
      return value ? parse(value) : null;
    } catch {
      return null;
    }
  };
  const snapshot = read(schedule.key_pages_json);
  const change = read(schedule.key_pages_change_json);
  return {
    pages: snapshot?.pages?.length || 0,
    checkedAt: schedule.key_pages_checked_at || "",
    lastChangeAt: schedule.key_pages_change_at || "",
    lastChange: change?.critical?.[0]?.title || "",
    lastChangeCount: Number(change?.criticalCount || 0)
  };
}
