/** @typedef {(typeof GOOGLE_UPDATES)[number]} GoogleUpdate */
/** @typedef {(typeof GOOGLE_UPCOMING)[number]} UpcomingUpdate */
/** @typedef {{ id?: unknown, begin?: string, end?: string, external_desc?: string, affected_products?: ({ title?: string } | null)[], updates?: ({ text?: string, when?: string, created?: string } | null)[] }} GoogleIncident */
/** @typedef {{ before: number | null, after: number | null, afterDays: number }} ClickWindow */
/** @typedef {{ checkedAt?: string, performance?: { days?: number, calls?: number, through?: string } | null, grid?: { keywords?: { points?: number, top3?: number }[] } | null }} LocalSnapshot */
/** @typedef {{ key: string, label: string, unit?: string, changeUnit?: string, before: number | null, after: number | null, change: number | null }} ImpactMetric */

export const GOOGLE_RANKING_HISTORY_URL = "https://status.search.google.com/products/rGHU1u87FJnkP6W2GwMi/history";
export const GOOGLE_INCIDENTS_URL = "https://status.search.google.com/incidents.json";
const INCIDENT = "https://status.search.google.com/incidents/";

/** @param {string} name @param {string} kind @param {string} start @param {string} end @param {string} [url] */
const update = (name, kind, start, end, url = GOOGLE_RANKING_HISTORY_URL) => ({
  id: slugOf(name),
  name,
  kind,
  start,
  end,
  url
});

/** @param {unknown} name */
export function slugOf(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/** @type {{ id: string, name: string, kind: string, start: string, end: string, url: string, focus?: string }[]} */
export const GOOGLE_UPDATES = [
  update("March 2023 core update", "core", "2023-03-15", "2023-03-28"),
  update("April 2023 reviews update", "reviews", "2023-04-12", "2023-04-25"),
  update("August 2023 core update", "core", "2023-08-22", "2023-09-07"),
  update("September 2023 helpful content update", "helpful", "2023-09-14", "2023-09-28"),
  update("October 2023 spam update", "spam", "2023-10-04", "2023-10-20"),
  update("October 2023 core update", "core", "2023-10-05", "2023-10-19"),
  update("November 2023 core update", "core", "2023-11-02", "2023-11-28"),
  update("November 2023 reviews update", "reviews", "2023-11-08", "2023-12-07"),
  update("March 2024 core update", "core", "2024-03-05", "2024-04-19", `${INCIDENT}1jW2F89qC2NxJBWGiKxE`),
  update("March 2024 spam update", "spam", "2024-03-05", "2024-03-20"),
  update("June 2024 spam update", "spam", "2024-06-20", "2024-06-27"),
  update(
    "August 2024 core update",
    "core",
    "2024-08-15",
    "2024-09-03",
    "https://developers.google.com/search/blog/2024/08/august-2024-core-update"
  ),
  update("November 2024 core update", "core", "2024-11-11", "2024-12-05"),
  update("December 2024 core update", "core", "2024-12-12", "2024-12-18"),
  update("December 2024 spam update", "spam", "2024-12-19", "2024-12-26", `${INCIDENT}UUq2WSouY7PhSm8zvtD1`),
  update("March 2025 core update", "core", "2025-03-13", "2025-03-27", `${INCIDENT}zpmwuSwifjDjfrVdaZUx`),
  update("June 2025 core update", "core", "2025-06-30", "2025-07-17", `${INCIDENT}riq1AuqETW46NfBCe5NT`),
  update("August 2025 spam update", "spam", "2025-08-26", "2025-09-22", `${INCIDENT}a7Aainy6E9rZsmfq82xt`),
  update("December 2025 core update", "core", "2025-12-11", "2025-12-29", `${INCIDENT}DsirqJ1gpPRgVQeccPRv`),
  update("March 2026 spam update", "spam", "2026-03-24", "2026-03-25", `${INCIDENT}VbnSXAH4SmEcxPtx4YSD`),
  update("March 2026 core update", "core", "2026-03-27", "2026-04-08", `${INCIDENT}7eTbAa2jWdToLkraZj5y`),
  update("May 2026 core update", "core", "2026-05-21", "2026-06-02", `${INCIDENT}wdAXJk6LRRihEjpzEeWE`),
  update("June 2026 spam update", "spam", "2026-06-24", "2026-06-26", `${INCIDENT}YUX1peHev5a4fkxLDiUQ`),
  update("August 2026 spam update", "spam", "2026-08-18", "2026-08-21", `${INCIDENT}LEubPCm2octf2uMqCFKE`),
  update("September 2026 spam update", "spam", "2026-09-24", "2026-10-08", `${INCIDENT}XhUDXP7A67iHCD2kmbVu`),
  update("November 2026 core update", "core", "2026-11-10", "2026-11-24", `${INCIDENT}WLxcJyC6jMWMfryxsKMc`),
  update("December 2026 core update", "core", "2026-12-02", "2026-12-18"),
  update("December 2026 spam update", "spam", "2026-12-08", "2026-12-09", `${INCIDENT}heo3hA3QQ3rnMjqxFW5z`)
];

/** @param {string} name @param {string} kind @param {string} month @param {string} announced @param {string} focus @param {string} [url] */
const planned = (name, kind, month, announced, focus, url = GOOGLE_RANKING_HISTORY_URL) => ({
  id: slugOf(name),
  name,
  kind,
  month,
  announced,
  focus,
  url
});

/** @type {{ id: string, name: string, kind: string, month: string, announced: string, focus: string, url: string }[]}
 *   updates Google has announced but not started. They are never dated as started: the feed adds the start day once
 *   Google says it is rolling out, and the focus Google gave stays on the started update.
 */
export const GOOGLE_UPCOMING = [
  planned(
    "January 2027 core update",
    "core",
    "2027-01",
    "2026-12-16",
    "Freshness, especially on longer and more complex queries."
  )
];

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december"
];
const NAME_PATTERN = new RegExp(
  `\\b(${MONTHS.join("|")}) (20\\d\\d) (core|spam|link spam|helpful content|reviews|product reviews) update\\b`,
  "i"
);
/** @type {Record<string, string>} */
const KIND = {
  core: "core",
  spam: "spam",
  "link spam": "spam",
  "helpful content": "helpful",
  reviews: "reviews",
  "product reviews": "reviews"
};
const STARTED = /\b(released|rolling out|began|started|is live)\b/i;
const PLANNED = /\b(will|plans? to|planning to|soon|next week|in the coming|upcoming|expected to)\b/i;
/** @param {string} text */
const isStart = (text) => STARTED.test(text) && !PLANNED.test(text);
const DAY_MS = 86_400_000;
/** @param {string} day @param {number} days */
const shiftDay = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

const KIND_ORDER = ["core", "helpful", "reviews", "spam"];
/** @param {string} kind */
const kindRank = (kind) => {
  const index = KIND_ORDER.indexOf(kind);
  return index < 0 ? KIND_ORDER.length : index;
};

/** @param {{ start?: string, end?: string } | null | undefined} entry @param {number} [openDays] */
export function updateLastDay(entry, openDays = 21) {
  return entry?.end || (entry?.start ? shiftDay(entry.start, openDays) : "");
}

/** @param {GoogleUpdate[] | null | undefined} updates @param {string} fromDay @param {string} toDay @param {{ afterDays?: number, openDays?: number }} [options] */
export function updatesDuring(updates, fromDay, toDay, { afterDays = 7, openDays = 21 } = {}) {
  if (!fromDay || !toDay) return [];
  return (Array.isArray(updates) ? updates : [])
    .filter(
      (entry) => entry?.start && entry.start <= toDay && shiftDay(updateLastDay(entry, openDays), afterDays) >= fromDay
    )
    .sort(
      (a, b) =>
        b.start.localeCompare(a.start) ||
        kindRank(a.kind) - kindRank(b.kind) ||
        String(a.id || "").localeCompare(String(b.id || ""))
    );
}

/** @param {GoogleUpdate[] | null | undefined} updates @param {string} fromDay @param {string} toDay @param {{ afterDays?: number, openDays?: number }} [options] */
export function updateDuring(updates, fromDay, toDay, options) {
  return updatesDuring(updates, fromDay, toDay, options)[0] || null;
}

export const SEARCH_CONSOLE_URL = "https://search.google.com/search-console";
/** @type {string} Google's own page on sending feedback about an announced ranking update, and the UK appeal link. */
export const GOOGLE_RANKING_FEEDBACK_URL = "https://developers.google.com/search/docs/ranking/submit-feedback";

/** @param {string} [name] */
export function updateFeedbackTag(name) {
  const words = String(name || "")
    .split(/\s+/)
    .filter(Boolean);
  const year = words.find((word) => /^20\d\d$/.test(word));
  const rest = words.filter((word) => word !== year && word.toLowerCase() !== "update");
  if (!year || rest.length < 2) return "";
  return `#${rest.map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase()).join("")}Update${year}`;
}

/** @param {{ name?: string } | null} [entry] */
export function updateFeedbackLine(entry) {
  const tag = updateFeedbackTag(entry?.name);
  return tag
    ? `Tell Google about this update: in Search Console (${SEARCH_CONSOLE_URL}), press Submit feedback and include ${tag}. Google reads this feedback together; it does not change one site's ranking. Google's guide: ${GOOGLE_RANKING_FEEDBACK_URL}`
    : "";
}

/** @param {GoogleUpdate | null} [entry] */
export function updateSummary(entry) {
  return entry
    ? { name: entry.name, kind: entry.kind || "", start: entry.start, end: entry.end || "", url: entry.url }
    : null;
}

/** @param {unknown} value */
export function pacificDay(value) {
  const time = Date.parse(String(value || ""));
  if (!Number.isFinite(time)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(time));
}

const STATED_START = new RegExp(
  `\\b(?:began|started|start(?:ed)? rolling out|rolling out|released|went live)\\b[^.]*?\\b(?:on |since )?(?:(${MONTHS.join("|")}) (\\d{1,2})|(\\d{1,2}) (${MONTHS.join("|")}))\\b`,
  "i"
);

/** @param {unknown[]} texts @param {string} year @param {string} namedMonth */
function statedStart(texts, year, namedMonth) {
  for (const text of texts) {
    const match = String(text || "").match(STATED_START);
    if (!match) continue;
    const month = MONTHS.indexOf(String(match[1] || match[4]).toLowerCase()) + 1;
    const day = Number(match[2] || match[3]);
    if (!month || day < 1 || day > 31) continue;
    const at = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    if (at.slice(0, 7) <= namedMonth) return at;
  }
  return "";
}

/** @param {GoogleIncident} incident */
function incidentName(incident) {
  const texts = [incident?.external_desc, ...(incident?.updates || []).map((entry) => entry?.text)];
  for (const text of texts) {
    const match = String(text || "").match(NAME_PATTERN);
    if (match) {
      const month = match[1][0].toUpperCase() + match[1].slice(1).toLowerCase();
      return { name: `${month} ${match[2]} ${match[3].toLowerCase()} update`, kind: KIND[match[3].toLowerCase()] };
    }
  }
  return null;
}

/** @param {GoogleIncident} incident */
function isRanking(incident) {
  const products = Array.isArray(incident?.affected_products) ? incident.affected_products : [];
  return !products.length || products.some((product) => /ranking/i.test(String(product?.title || "")));
}

/** @param {{ stated: string, releases: unknown[], namedMonth: string, begin: string }} facts */
function isAnnouncement({ stated, releases, namedMonth, begin }) {
  return !stated && !releases.length && namedMonth > begin.slice(0, 7);
}

/** @param {unknown} incidents Google's Search Status Dashboard incidents
 * @returns {{ id: string, name: string, kind: string, month: string, announced: string, focus: string, url: string }[]}
 *   ranking updates Google has announced but not yet started, such as "We plan to release the January 2027 core
 *   update"
 */
export function parseUpcomingGoogleUpdates(incidents) {
  const found = new Map();
  /** @description The dashboard's parsed JSON: every field read below is optional-chained or coerced with String. */
  const list = /** @type {GoogleIncident[]} */ (Array.isArray(incidents) ? incidents : []);
  for (const incident of list) {
    if (!isRanking(incident)) continue;
    const named = incidentName(incident);
    if (!named) continue;
    const begin = pacificDay(incident.begin);
    const [, month, year] = named.name.match(/^(\w+) (\d{4})/) || [];
    const namedMonth = `${year}-${String(MONTHS.indexOf(String(month || "").toLowerCase()) + 1).padStart(2, "0")}`;
    const releases = (incident.updates || []).filter((entry) => isStart(String(entry?.text || "")));
    const stated = statedStart(
      releases.map((entry) => entry?.text),
      year,
      namedMonth
    );
    if (!begin || !isAnnouncement({ stated, releases, namedMonth, begin })) continue;
    const id = String(incident.id || "").replace(/[^A-Za-z0-9]/g, "");
    found.set(
      slugOf(named.name),
      planned(named.name, named.kind, namedMonth, begin, "", id ? `${INCIDENT}${id}` : GOOGLE_RANKING_HISTORY_URL)
    );
  }
  return [...found.values()];
}

/** @param {Array<{ id: string }>} started updates that have started, as loadGoogleUpdates gives them
 * @param {UpcomingUpdate[]} [fresh] announcements read from the dashboard feed
 * @param {string} [today] YYYY-MM-DD; an announcement for a month that has fully passed without a start is dropped
 * @returns {UpcomingUpdate[]} announced updates that have not started, soonest first, with Google's stated focus kept
 */
export function upcomingGoogleUpdates(started, fresh = [], today = new Date().toISOString().slice(0, 10)) {
  const begun = new Set((Array.isArray(started) ? started : []).map((entry) => entry?.id));
  const byId = new Map(GOOGLE_UPCOMING.map((entry) => [entry.id, entry]));
  for (const entry of Array.isArray(fresh) ? fresh : []) {
    const known = byId.get(entry.id);
    byId.set(entry.id, known ? { ...entry, ...known, url: entry.url || known.url } : entry);
  }
  return [...byId.values()]
    .filter((entry) => !begun.has(entry.id) && shiftDay(`${entry.month}-01`, 62).slice(0, 7) >= today.slice(0, 7))
    .sort((a, b) => a.month.localeCompare(b.month) || a.id.localeCompare(b.id));
}

/** @template {{ id: string, focus?: string }} T
 * @param {T[]} updates started updates
 * @returns {T[]} the same updates, each carrying the focus Google gave when it announced it
 */
export function withStatedFocus(updates) {
  const focus = new Map(GOOGLE_UPCOMING.map((entry) => [entry.id, entry.focus]));
  return (Array.isArray(updates) ? updates : []).map((entry) =>
    focus.get(entry.id) && !entry.focus ? { ...entry, focus: focus.get(entry.id) } : entry
  );
}

/** @param {unknown} incidents */
export function parseGoogleIncidents(incidents) {
  const found = new Map();
  /** @description The dashboard's parsed JSON: every field read below is optional-chained or coerced with String. */
  const list = /** @type {GoogleIncident[]} */ (Array.isArray(incidents) ? incidents : []);
  for (const incident of list) {
    if (!isRanking(incident)) continue;
    const named = incidentName(incident);
    if (!named) continue;
    const releases = (incident.updates || [])
      .filter((entry) => isStart(String(entry?.text || "")))
      .map((entry) => pacificDay(entry?.when || entry?.created))
      .filter(Boolean)
      .sort();
    const begin = pacificDay(incident.begin);
    const [, month, year] = named.name.match(/^(\w+) (\d{4})/) || [];
    const namedMonth = `${year}-${String(MONTHS.indexOf(String(month || "").toLowerCase()) + 1).padStart(2, "0")}`;
    const stated = statedStart(
      (incident.updates || []).map((entry) => entry?.text).filter((text) => isStart(String(text || ""))),
      year,
      namedMonth
    );
    const start = stated || releases[0] || begin;
    if (!start || isAnnouncement({ stated, releases, namedMonth, begin })) continue;
    const end = pacificDay(incident.end);
    const id = String(incident.id || "").replace(/[^A-Za-z0-9]/g, "");
    found.set(slugOf(named.name), {
      id: slugOf(named.name),
      name: named.name,
      kind: named.kind,
      start,
      end: end && end >= start ? end : "",
      url: id ? `${INCIDENT}${id}` : GOOGLE_RANKING_HISTORY_URL
    });
  }
  return [...found.values()];
}

/** @param {GoogleUpdate[]} [base] @param {GoogleUpdate[]} [fresh] */
export function mergeGoogleUpdates(base = GOOGLE_UPDATES, fresh = []) {
  const byId = new Map(base.map((entry) => [entry.id, entry]));
  for (const entry of fresh) {
    const known = byId.get(entry.id);
    byId.set(
      entry.id,
      known
        ? {
            ...known,
            end: entry.end || known.end,
            url: known.url === GOOGLE_RANKING_HISTORY_URL && entry.url ? entry.url : known.url
          }
        : entry
    );
  }
  return [...byId.values()].sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
}

export const UPDATE_SETTLE_DAYS = 7;
export const UPDATE_IMPACT_DAYS = 28;
export const UPDATE_IMPACT_LOOKBACK_DAYS = 120;
const MIN_AFTER_DAYS = 7;
/** @param {unknown} value */
const dayOf = (value) => String(value || "").slice(0, 10);
/** @param {number} total @param {number} days */
const perDay = (total, days) => (days > 0 ? Math.round((total / days) * 10) / 10 : null);
/** @param {number | null | undefined} before @param {number | null | undefined} after */
const changeOf = (before, after) =>
  before === null || after === null || before === undefined || after === undefined
    ? null
    : before > 0
      ? Math.round(((after - before) / before) * 100)
      : after > 0
        ? null
        : 0;

/** @param {{ start: string, end?: string }} entry a dated ranking update
 * @param {string} today day to judge from, YYYY-MM-DD
 * @returns {{ state: string, judgeAfter: string, before: { from: string, to: string }, after: { from: string, to: string } }} its windows */
export function updateWindows(entry, today) {
  const judgeAfter = entry.end ? shiftDay(entry.end, UPDATE_SETTLE_DAYS) : "";
  const state = !entry.end || entry.end >= today ? "rolling" : judgeAfter > today ? "settling" : "ready";
  const afterTo = judgeAfter ? shiftDay(judgeAfter, UPDATE_IMPACT_DAYS - 1) : "";
  return {
    state,
    judgeAfter,
    before: { from: shiftDay(entry.start, -UPDATE_IMPACT_DAYS), to: shiftDay(entry.start, -1) },
    after: { from: judgeAfter, to: afterTo && afterTo < today ? afterTo : today }
  };
}

/** @param {GoogleUpdate[] | null | undefined} updates ranking updates
 * @param {string} today YYYY-MM-DD
 * @returns {GoogleUpdate[]} the updates that started in the lookback window, newest first */
export function recentUpdates(updates, today) {
  const since = shiftDay(today, -UPDATE_IMPACT_LOOKBACK_DAYS);
  return (Array.isArray(updates) ? updates : [])
    .filter((entry) => entry?.start && entry.start >= since && entry.start <= today)
    .sort((a, b) => b.start.localeCompare(a.start) || kindRank(a.kind) - kindRank(b.kind));
}

/** @param {GoogleUpdate[] | null | undefined} updates ranking updates
 * @param {{ day: string, clicks: number }[] | null} [history] Search Console clicks by day
 * @param {string} [today] last day Search Console has data for
 * @returns {Record<string, ClickWindow>} average daily clicks either side of each settled update */
export function updateClickWindows(updates, history = [], today) {
  const byDay = new Map((history || []).map((row) => [dayOf(row.day), Number(row.clicks) || 0]));
  /** @param {string} from @param {string} to */
  const total = (from, to) => {
    let sum = 0;
    let days = 0;
    for (let day = from; day <= to; day = shiftDay(day, 1)) {
      if (!byDay.has(day)) continue;
      sum += Number(byDay.get(day));
      days += 1;
    }
    return { sum, days };
  };
  /** @description Every caller passes today. It follows the defaulted history, so the signature marks it optional; a missing one still throws in shiftDay. */
  const lastDay = /** @type {string} */ (today);
  /** @type {Record<string, ClickWindow>} */
  const out = {};
  for (const entry of recentUpdates(updates, lastDay)) {
    const windows = updateWindows(entry, lastDay);
    if (windows.state !== "ready") continue;
    const before = total(windows.before.from, windows.before.to);
    const after = total(windows.after.from, windows.after.to);
    if (before.days < MIN_AFTER_DAYS || after.days < MIN_AFTER_DAYS) continue;
    out[entry.id || slugOf(entry.name)] = {
      before: perDay(before.sum, before.days),
      after: perDay(after.sum, after.days),
      afterDays: after.days
    };
  }
  return out;
}

/** @param {LocalSnapshot["grid"]} grid */
const gridShare = (grid) => {
  const keywords = grid?.keywords || [];
  const points = keywords.reduce((sum, row) => sum + (Number(row.points) || 0), 0);
  const top3 = keywords.reduce((sum, row) => sum + (Number(row.top3) || 0), 0);
  return points ? Math.round((top3 / points) * 100) : null;
};

/** @param {{ updates?: GoogleUpdate[], today?: string, clicks?: Record<string, ClickWindow> | null, snapshots?: LocalSnapshot[] | null }} input ranking updates, Search Console click windows and stored local snapshots
 * @returns {{ id: string, name: string, kind: string, start: string, end: string, url: string, state: string, judgeAfter: string, metrics: ImpactMetric[] }[]} one card per recent update: still rolling, settling until a day, or before and after numbers */
export function updateImpact({ updates = [], today = "", clicks = null, snapshots = [] } = {}) {
  if (!today) return [];
  const stored = (snapshots || [])
    .map((row) => ({ ...row, day: dayOf(row.checkedAt) }))
    .filter((row) => row.day)
    .sort((a, b) => a.day.localeCompare(b.day));
  const hasLocal = stored.some((row) => row.performance || row.grid);
  if (!clicks && !hasLocal) return [];
  return recentUpdates(updates, today)
    .slice(0, 4)
    .map((entry) => {
      const windows = updateWindows(entry, today);
      const card = {
        id: entry.id || slugOf(entry.name),
        name: entry.name,
        kind: entry.kind || "",
        start: entry.start,
        end: entry.end || "",
        url: entry.url || "",
        state: windows.state,
        judgeAfter: windows.judgeAfter,
        /** @type {ImpactMetric[]} */
        metrics: []
      };
      if (windows.state !== "ready") return card;
      const click = clicks?.[card.id];
      if (click)
        card.metrics.push({
          key: "clicks",
          label: "Search clicks a day",
          before: click.before,
          after: click.after,
          change: changeOf(click.before, click.after)
        });
      /** @param {LocalSnapshot & { day: string }} row */
      const callsOf = (row) =>
        row.performance && Number(row.performance.days) > 0
          ? perDay(Number(row.performance.calls) || 0, Number(row.performance.days))
          : null;
      /** @param {LocalSnapshot & { day: string }} row */
      const throughOf = (row) => dayOf(row.performance?.through) || row.day;
      const callsBefore = stored.filter((row) => callsOf(row) !== null && throughOf(row) < entry.start).at(-1);
      const callsAfter = stored.find(
        (row) =>
          callsOf(row) !== null && shiftDay(throughOf(row), -(Number(row.performance?.days) - 1)) >= windows.judgeAfter
      );
      if (callsBefore && callsAfter)
        card.metrics.push({
          key: "calls",
          label: "Profile calls a day",
          before: callsOf(callsBefore),
          after: callsOf(callsAfter),
          change: changeOf(callsOf(callsBefore), callsOf(callsAfter))
        });
      const gridBefore = stored.filter((row) => gridShare(row.grid) !== null && row.day < entry.start).at(-1);
      const gridAfter = stored.find((row) => gridShare(row.grid) !== null && row.day >= windows.judgeAfter);
      if (gridBefore && gridAfter) {
        const before = gridShare(gridBefore.grid);
        const after = gridShare(gridAfter.grid);
        card.metrics.push({
          key: "grid",
          label: "Map grid points in the top 3",
          unit: "%",
          changeUnit: "points",
          before,
          after,
          change: Number(after) - Number(before)
        });
      }
      return card;
    });
}
