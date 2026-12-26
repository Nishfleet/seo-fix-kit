export const CALLRAIL_API = "https://api.callrail.com/v3";
export const CALLRAIL_PER_PAGE = 250;
export const CALLRAIL_CALL_FIELDS = [
  "landing_page_url",
  "source",
  "medium",
  "first_call",
  "lead_status",
  "duration",
  "start_time"
];
export const CALLRAIL_FIRST_SYNC_DAYS = 90;
export const CALLRAIL_PROOF_WINDOW_DAYS = 28;

/** @typedef {{ apiKey: string, accountId: string, companyId: string }} CallRailConfig */
/** @typedef {{ start_time?: unknown, landing_page_url?: unknown, source?: unknown, medium?: unknown, first_call?: unknown, lead_status?: unknown }} CallRailCall */
/** @typedef {{ host: string, day: string, path: string, source: "organic" | "other", calls: number, firstTime: number, qualified: number }} CallDayRow */
/** @typedef {{ day: string, path: string, source: string, calls?: unknown, firstTime?: unknown, qualified?: unknown }} StoredCallRow */

const DAY_MS = 86_400_000;
const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** @param {unknown} value @param {number} [max] */
const clean = (value, max = 300) =>
  String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);

/** @param {{ apiKey?: unknown, accountId?: unknown, companyId?: unknown } | null} [input]
 * @returns {{ error: string, config?: undefined } | { config: CallRailConfig, error?: undefined }} */
export function cleanCallRailConfig(input = {}) {
  const apiKey = clean(input?.apiKey, 200);
  const accountId = clean(input?.accountId, 64);
  const companyId = clean(input?.companyId, 64);
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(apiKey)) return { error: "Paste your CallRail API key." };
  if (accountId && !ID.test(accountId)) return { error: "Pick a CallRail account." };
  if (companyId && !ID.test(companyId)) return { error: "Pick a CallRail company, or leave it blank." };
  return { config: { apiKey, accountId, companyId } };
}

/** @param {string} apiKey */
export function callRailHeaders(apiKey) {
  return { authorization: `Token token="${apiKey}"`, accept: "application/json" };
}

/** @param {string} apiKey */
export function accountsRequest(apiKey) {
  return { url: `${CALLRAIL_API}/a.json?per_page=100`, init: { method: "GET", headers: callRailHeaders(apiKey) } };
}

/** @param {string} apiKey @param {string} accountId */
export function companiesRequest(apiKey, accountId) {
  return {
    url: `${CALLRAIL_API}/a/${encodeURIComponent(accountId)}/companies.json?per_page=250&status=active`,
    init: { method: "GET", headers: callRailHeaders(apiKey) }
  };
}

/** @param {CallRailConfig} config @param {{ startDate: string, endDate: string, page?: number }} range */
export function callsRequest(config, { startDate, endDate, page = 1 }) {
  const params = new URLSearchParams({
    start_date: startDate,
    end_date: endDate,
    fields: CALLRAIL_CALL_FIELDS.join(","),
    sort: "start_time",
    order: "asc",
    per_page: String(CALLRAIL_PER_PAGE),
    page: String(page)
  });
  if (config.companyId) params.set("company_id", config.companyId);
  return {
    url: `${CALLRAIL_API}/a/${encodeURIComponent(config.accountId)}/calls.json?${params}`,
    init: { method: "GET", headers: callRailHeaders(config.apiKey) }
  };
}

/** @param {Record<string, unknown> | null | undefined} payload @param {string} key */
export function namedList(payload, key) {
  const list = payload?.[key];
  return /** @type {({ id?: unknown, name?: unknown } | null)[]} */ (Array.isArray(list) ? list : [])
    .map((row) => ({ id: clean(row?.id, 64), name: clean(row?.name, 120) }))
    .filter((row) => ID.test(row.id));
}

/** @param {number} status @param {{ error?: unknown, errors?: unknown[] } | null | undefined} payload */
export function callRailError(status, payload) {
  if (status === 401 || status === 403) return "CallRail didn’t accept that API key.";
  if (status === 429) return "CallRail asked us to slow down. Try again in an hour.";
  const message = clean(payload?.error || payload?.errors?.[0] || "", 160);
  return message ? `CallRail: ${message}` : `CallRail answered ${status}.`;
}

/** @param {unknown} value */
export function siteHost(value) {
  try {
    const url = new URL(/^https?:\/\//i.test(String(value)) ? String(value) : `https://${value}`);
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** @param {unknown} landingUrl @param {Iterable<unknown>} hosts */
export function matchLandingPage(landingUrl, hosts) {
  if (!landingUrl) return null;
  let url;
  try {
    url = new URL(String(landingUrl));
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const wanted = new Set([...hosts].map(siteHost).filter(Boolean));
  if (!wanted.has(host)) return null;
  const path = (url.pathname.replace(/\/+$/, "") || "/").slice(0, 300);
  return { host, path };
}

/** @param {CallRailCall} [call] @returns {"organic" | "other"} */
export function callSource(call = {}) {
  const medium = String(call.medium || "").toLowerCase();
  const source = String(call.source || "").toLowerCase();
  return medium === "organic" || /\borganic\b/.test(source) ? "organic" : "other";
}

/** @param {unknown} startTime */
const callDay = (startTime) => {
  const match = String(startTime || "").match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : "";
};

/** @param {(CallRailCall | null | undefined)[]} [calls] @param {Iterable<unknown>} [hosts] */
export function aggregateCalls(calls = [], hosts = []) {
  /** @type {Map<string, CallDayRow>} */
  const rows = new Map();
  for (const call of calls) {
    const day = callDay(call?.start_time);
    const page = matchLandingPage(call?.landing_page_url, hosts);
    if (!day || !page) continue;
    /** @description callDay returned a day, so the call is not null or undefined. */
    const found = /** @type {CallRailCall} */ (call);
    const source = callSource(found);
    const key = `${page.host}|${day}|${page.path}|${source}`;
    const row = rows.get(key) || {
      host: page.host,
      day,
      path: page.path,
      source,
      calls: 0,
      firstTime: 0,
      qualified: 0
    };
    row.calls += 1;
    if (found.first_call === true) row.firstTime += 1;
    if (found.lead_status === "good_lead") row.qualified += 1;
    rows.set(key, row);
  }
  return [...rows.values()];
}

/** @param {number} ms */
export function dayString(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** @param {string | null | undefined} lastSyncedDay @param {number} [now] */
export function syncWindow(lastSyncedDay, now = Date.now()) {
  const endDate = dayString(now);
  const firstDay = dayString(now - CALLRAIL_FIRST_SYNC_DAYS * DAY_MS);
  if (!lastSyncedDay) return { startDate: firstDay, endDate };
  const resume = dayString(Date.parse(`${lastSyncedDay}T00:00:00Z`) - DAY_MS);
  return { startDate: resume < firstDay ? firstDay : resume > endDate ? endDate : resume, endDate };
}

/** @param {{ calls?: unknown, firstTime?: unknown, qualified?: unknown }[]} rows @param {"calls" | "firstTime" | "qualified"} [key] */
const sum = (rows, key = "calls") => rows.reduce((total, row) => total + Number(row[key] || 0), 0);

/** @param {{ rows?: StoredCallRow[], fixedPaths?: string[], fixedAt?: string, now?: number }} input */
export function callsProof({ rows = [], fixedPaths = [], fixedAt = "", now = Date.now() }) {
  const today = dayString(now);
  const windowStart = dayString(now - CALLRAIL_PROOF_WINDOW_DAYS * DAY_MS);
  const recent = rows.filter((row) => row.day >= windowStart && row.day <= today);
  const organic = recent.filter((row) => row.source === "organic");
  /** @type {Map<string, { path: string, calls: number, firstTime: number, qualified: number }>} */
  const byPath = new Map();
  for (const row of organic) {
    const entry = byPath.get(row.path) || { path: row.path, calls: 0, firstTime: 0, qualified: 0 };
    entry.calls += Number(row.calls || 0);
    entry.firstTime += Number(row.firstTime || 0);
    entry.qualified += Number(row.qualified || 0);
    byPath.set(row.path, entry);
  }
  const pages = [...byPath.values()].sort((a, b) => b.calls - a.calls || a.path.localeCompare(b.path)).slice(0, 10);
  const fixMs = Date.parse(fixedAt);
  /** @type {{ path: string, days: number, before: number, after: number }[]} */
  const fixes = [];
  if (Number.isFinite(fixMs) && fixedPaths.length) {
    const fixDay = dayString(fixMs);
    const days = Math.min(CALLRAIL_PROOF_WINDOW_DAYS, Math.floor((now - Date.parse(`${fixDay}T00:00:00Z`)) / DAY_MS));
    const beforeStart = dayString(Date.parse(`${fixDay}T00:00:00Z`) - days * DAY_MS);
    const afterEnd = dayString(Date.parse(`${fixDay}T00:00:00Z`) + days * DAY_MS);
    for (const path of [...new Set(fixedPaths)].slice(0, 10)) {
      const pageRows = rows.filter((row) => row.source === "organic" && row.path === path);
      fixes.push({
        path,
        days,
        before: days ? sum(pageRows.filter((row) => row.day >= beforeStart && row.day < fixDay)) : 0,
        after: days ? sum(pageRows.filter((row) => row.day >= fixDay && row.day < afterEnd)) : 0
      });
    }
  }
  return {
    windowDays: CALLRAIL_PROOF_WINDOW_DAYS,
    totals: {
      calls: sum(recent),
      organic: sum(organic),
      firstTime: sum(organic, "firstTime"),
      qualified: sum(organic, "qualified")
    },
    pages,
    fixes
  };
}

/** @param {unknown} value @param {number} days */
const shiftDay = (value, days) => dayString(Date.parse(`${String(value).slice(0, 10)}T00:00:00Z`) + days * DAY_MS);

/** @template {{ id?: unknown, status?: string, daysAfter?: number | null, appliedAt?: unknown }} T
 * @param {T[]} [impact] @param {{ id?: unknown, pages?: unknown[] }[]} [applications] @param {StoredCallRow[]} [rows] @param {string} [host]
 * @returns {(T | (T & { calls: { before: number, after: number } }))[]} */
export function impactCalls(impact = [], applications = [], rows = [], host = "") {
  const pagesById = new Map(applications.map((item) => [item.id, item.pages || []]));
  const organic = rows.filter((row) => row.source === "organic");
  return impact.map((item) => {
    if (item.status !== "measured" || !item.daysAfter) return item;
    const paths = new Set(
      (pagesById.get(item.id) || []).map((url) => matchLandingPage(url, [host])?.path).filter(Boolean)
    );
    if (!paths.size) return item;
    const start = String(item.appliedAt).slice(0, 10);
    const daysAfter = item.daysAfter;
    /** @param {string} from @param {string} to */
    const inWindow = (from, to) =>
      sum(organic.filter((row) => paths.has(row.path) && row.day >= from && row.day <= to));
    return {
      ...item,
      calls: {
        before: inWindow(shiftDay(start, -daysAfter), shiftDay(start, -1)),
        after: inWindow(shiftDay(start, 1), shiftDay(start, daysAfter))
      }
    };
  });
}
