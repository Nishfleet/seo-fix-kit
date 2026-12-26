import { parseCsv } from "./bing-ai-performance.js";
import { isZip, readZipEntries, xlsxSheets } from "./zip-read.js";

export const MAX_AI_EXPORT_BYTES = 5_000_000;
export const AI_SEARCH_SOURCES = ["google", "bing"];

/** @typedef {{ date?: string, month?: number, day?: number, year?: number }} DatePart */
/** @typedef {{ from: number, to: number, parts: DatePart[][] }} DateRun */
/** @typedef {{ start: string, end: string }} DateRange */
/** @typedef {{ key: string, start?: string, end?: string, hour?: number, impressions: number, clicks: number, surfaces?: Record<string, number> }} TableRow */
/** @typedef {{ dimension: string, period?: string, hasClicks?: boolean, previousPeriodSkipped?: boolean, periodUnclear?: boolean, undated?: number, ambiguousDates?: boolean, rows: TableRow[] }} ExportTable */
/** @typedef {{ key: string, impressions: number, clicks: number, surfaces?: Record<string, number>, estimated?: boolean, partial?: boolean, hours?: number[][] }} DailyRow */

/** @type {Array<[string, RegExp[]]>} */
const DIMENSIONS = [
  ["date", [/^date$/, /^day$/, /^dates?\b/, /^(hour|week|month)s?\b/]],
  ["page", [/page/, /^url$/, /^urls?\b/]],
  ["country", [/countr/]],
  ["device", [/device/]],
  ["query", [/quer/]],
  ["appearance", [/appearance/, /surface/, /feature/]]
];

/** @param {unknown} value */
const metric = (value) => {
  const text = String(value ?? "").trim();
  if (!text || text === "~" || text === "-" || text === "—") return 0;
  return Number(text.replace(/[,\s%]/g, "")) || 0;
};

/** @param {unknown} value @returns {string} */
export const isoDay = (value) => {
  const text = String(value ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const serial = Number(text);
    if (serial > 30000 && serial < 80000)
      return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000).toISOString().slice(0, 10);
  }
  const parsed = Date.parse(`${text} UTC`);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString().slice(0, 10) : "";
};

const COMPARED = /\b(previous|prior|compared?|comparison|difference|change|delta|vs\.?|same period)\b/;
const PERIOD = /\b(last|past|current|this)\s+(\d+\s+)?(days?|weeks?|months?|years?)\b/;
const NOT_A_COUNT = /\bctr\b|click-?through|\brate\b|\bposition\b/;
const MONTHS =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const NUMERIC = /^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})$/;
const TOKENS = new RegExp(
  `(\\d{1,4}([-/.])\\d{1,2}\\2\\d{1,4})|\\b(${MONTHS})\\b\\.?|\\b(\\d{1,4})(?:st|nd|rd|th)?\\b|(\\s+to\\s+|\\s*[-–—]\\s*)|(,)|(\\s+)|([^\\s,\\-–—\\d]+|.)`,
  "gi"
);
const DAY_MS = 86_400_000;
/** @param {number} value */
const pad = (value) => String(value).padStart(2, "0");
/** @param {string} day @param {number} count */
const addDays = (day, count) => new Date(Date.parse(day) + count * DAY_MS).toISOString().slice(0, 10);
/** @param {string} from @param {string} to */
const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
/** @param {number} year @param {number} month */
const lastOfMonth = (year, month) => new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
/** @param {number} year */
const fullYear = (year) => (year < 100 ? 2000 + year : year);
/** @param {number} year @param {number} month @param {number} day */
const ymd = (year, month, day) => {
  const text = `${year}-${pad(month)}-${pad(day)}`;
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 1990 && year <= 2100 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? text : "";
};

/** @param {string} text a numeric date such as 28/11/2026, 11/28/26, 28.11.2026 or 2026-11-28
 * @param {string} order dmy or mdy, for dates that don't start with the year
 * @returns {string} YYYY-MM-DD, or "" when it isn't a real date in that order
 */
function numericDay(text, order) {
  const [, a, , b, c] = text.match(NUMERIC) || [];
  if (!a) return "";
  if (a.length === 4) return ymd(+a, +b, +c);
  if (c.length === 3) return "";
  return order === "dmy" ? ymd(fullYear(+c), +b, +a) : ymd(fullYear(+c), +a, +b);
}

/** @param {string[]} texts header names or date cells
 * @returns {string[]} the day and month orders their numeric dates can be read in: a part over 12 settles it
 */
export function numericOrders(texts) {
  const found = { dmy: false, mdy: false, dotted: false };
  for (const text of texts)
    for (const [, a, separator, b] of String(text).matchAll(/\b(\d{1,2})([/.-])(\d{1,2})\2\d{2,4}\b/g)) {
      if (+a > 12) found.dmy = true;
      if (+b > 12) found.mdy = true;
      if (separator === ".") found.dotted = true;
    }
  if (found.dmy !== found.mdy) return [found.dmy ? "dmy" : "mdy"];
  return found.dotted ? ["dmy"] : ["mdy", "dmy"];
}

/** @param {string} text a lower-cased header or cell
 * @returns {DateRun[]} each run of date words (a numeric date, a month name with a day or year, or a year), split at its dash
 */
function dateRuns(text) {
  /** @type {DateRun[]} */
  const runs = [];
  /** @type {DateRun | null} */
  let run = null;
  const close = () => {
    if (!run) return;
    /** @description a run starts with one part and only gains parts, so while it has parts the last one is there */
    const lastPart = () => /** @type {DatePart[]} */ (/** @type {DateRun} */ (run).parts.at(-1));
    while (run.parts.length && !lastPart().length) run.parts.pop();
    const items = run.parts.flat();
    const dated =
      items.some((item) => item.date || item.year) ||
      (items.some((item) => item.month) && items.some((item) => item.day));
    if (dated && run.parts.length <= 2 && run.parts.every((part) => part.length)) runs.push(run);
    run = null;
  };
  for (const match of text.matchAll(TOKENS)) {
    const [whole, numeric, , month, number, dash, comma, space] = match;
    const at = match.index;
    if (numeric || month || number) {
      const item = numeric
        ? { date: numeric }
        : month
          ? { month: MONTH_NAMES.indexOf(month.slice(0, 3)) + 1 }
          : number.length === 4
            ? { year: +number }
            : number.length <= 2
              ? { day: +number }
              : null;
      if (!item) {
        close();
        continue;
      }
      run ||= { from: at, to: at, parts: [[]] };
      /** @description a run starts with one part and only gains parts here */
      const lastPart = /** @type {DatePart[]} */ (run.parts.at(-1));
      lastPart.push(item);
      run.to = at + whole.length;
    } else if (dash && run) {
      run.parts.push([]);
      run.to = at + whole.length;
    } else if (!(comma || space) || !run) close();
  }
  close();
  return runs;
}

/** @param {DatePart[]} part one side of a range
 * @returns {DatePart & { bad?: true }} its fields; two days or months fail
 */
function partFields(part) {
  /** @type {Record<string, string | number | undefined>} */
  const fields = {};
  for (const item of part) {
    /** @description each item is a DatePart with one field, read by its own key */
    const entry = /** @type {Record<string, string | number | undefined>} */ (item);
    const [key] = Object.keys(item);
    if (key in fields) return { bad: true };
    fields[key] = entry[key];
  }
  /** @description fields holds DatePart fields copied from the items */
  const known = /** @type {DatePart} */ (fields);
  return known;
}

/** @param {DateRun} run a run from dateRuns
 * @param {string} order dmy or mdy
 * @param {string} today YYYY-MM-DD, for dates written without a year
 * @returns {{ start: string, end: string } | null} the first and last day the run covers
 */
function runRange(run, order, today) {
  const sides = run.parts.map(partFields);
  if (sides.some((side) => side.bad)) return null;
  const [left, right = { ...left }] = sides;
  const leftHadYear = left.year !== undefined;
  if (sides.length === 2) {
    if (!left.date && !right.date) {
      left.month ??= right.month;
      right.month ??= left.month;
    }
    left.year ??= right.year;
    right.year ??= left.year;
  }
  const guessYear = left.year === undefined && !left.date;
  const year = guessYear ? +today.slice(0, 4) : 0;
  /** @param {DatePart} side @param {boolean} last @returns {string} */
  const bound = (side, last) => {
    if (side.date) return numericDay(side.date, order);
    const y = side.year ?? year;
    if (!side.month) return side.day || !y ? "" : last ? `${y}-12-31` : `${y}-01-01`;
    if (side.day) return ymd(y, side.month, side.day);
    return last ? lastOfMonth(y, side.month) : ymd(y, side.month, 1);
  };
  let start = bound(left, false);
  let end = bound(right, true);
  if (!start || !end) return null;
  if (start > end && sides.length === 2 && !left.date && !leftHadYear)
    start = `${+start.slice(0, 4) - 1}${start.slice(4)}`;
  if (guessYear && start > today) {
    start = `${+start.slice(0, 4) - 1}${start.slice(4)}`;
    end = `${+end.slice(0, 4) - 1}${end.slice(4)}`;
  }
  return start <= end ? { start, end } : null;
}

/** @param {string} name a lower-cased column name
 * @returns {{ rest: string, runs: DateRun[] }} the name without its dates, and the date runs taken out
 */
function withoutDates(name) {
  const runs = dateRuns(name);
  let rest = name;
  for (const run of [...runs].reverse()) rest = `${rest.slice(0, run.from)} ${rest.slice(run.to)}`;
  return { rest, runs };
}

/** @param {DateRun[]} runs a column's date runs
 * @param {string} order dmy or mdy
 * @param {string} today YYYY-MM-DD
 * @returns {{ start: string, end: string } | null} the period the column covers
 */
function columnRange(runs, order, today) {
  if (!runs.length) return null;
  const read = runs.map((run) => runRange(run, order, today));
  if (read.some((range) => !range)) return null;
  /** @description the check above leaves only ranges, and runs is not empty, so the last end is there */
  const ranges = /** @type {DateRange[]} */ (read);
  return {
    start: ranges.map((range) => range.start).sort()[0],
    end: /** @type {string} */ (
      ranges
        .map((range) => range.end)
        .sort()
        .at(-1)
    )
  };
}

/** @param {{ name: string, runs: DateRun[] }[]} group columns that differ only by their period
 * @param {string[]} orders the day and month orders the header's numeric dates can be read in
 * @param {string} today YYYY-MM-DD
 * @returns {{ index: number, clear: boolean }} the position in group of the current period, and whether that was certain
 */
function currentPeriod(group, orders, today) {
  /** @type {{ verdict: number, past: boolean, even: boolean }[]} */
  let readings = [];
  for (const order of orders) {
    const read = group.map(({ runs }) => columnRange(runs, order, today));
    if (read.some((range) => !range)) continue;
    /** @description the check above leaves only ranges */
    const ranges = /** @type {DateRange[]} */ (read);
    const after = ranges.findIndex((range, index) =>
      ranges.every((other, at) => at === index || range.start > other.end)
    );
    const latest = ranges.map((range) => range.end).sort();
    const last = latest.at(-1) !== latest.at(-2) ? ranges.findIndex((range) => range.end === latest.at(-1)) : -1;
    readings.push({
      verdict: after >= 0 ? after : last,
      past: ranges.every((range) => range.end <= today),
      even: new Set(ranges.map((range) => daysBetween(range.start, range.end))).size === 1
    });
  }
  for (const key of /** @type {const} */ (["past", "even"]))
    if (readings.some((reading) => reading[key]) && !readings.every((reading) => reading[key]))
      readings = readings.filter((reading) => reading[key]);
  const verdicts = readings.map((reading) => reading.verdict);
  if (verdicts.length) {
    const clear = verdicts[0] >= 0 && verdicts.every((verdict) => verdict === verdicts[0]);
    return { index: clear ? verdicts[0] : 0, clear };
  }
  const named = group.findIndex(({ name }) => /\b(this|current)\s+(day|week|month|year)\b/.test(name));
  if (named >= 0) return { index: named, clear: true };
  const previous = group.map(({ name }) => /\blast\s+(day|week|month|year)\b/.test(name));
  if (previous.some(Boolean) && !previous.every(Boolean)) return { index: previous.indexOf(false), clear: true };
  return { index: 0, clear: false };
}

/** @param {string[]} header lower-cased column names
 * @param {RegExp} metric the metric word, such as clicks or impressions
 * @param {string} today YYYY-MM-DD
 * @returns {{ plain: number, parts: number[], skipped: boolean, unclear: boolean }} plain is a total column (no surface
 *   word), parts are the current-period columns to add up when there is none, skipped says a compared period was left
 *   out, unclear says which period is current couldn't be told
 */
function metricColumns(header, metric, today) {
  const columns = header
    .map((name, index) => ({ name, index }))
    .filter(({ name }) => metric.test(name) && !NOT_A_COUNT.test(name));
  const orders = numericOrders(header);
  /** @param {string} name */
  const bare = (name) =>
    name
      .replace(metric, "")
      .replace(PERIOD, "")
      .replace(/\b(total|all|ai|sum)\b/g, "")
      .replace(/[^a-z0-9]+/g, "");
  /** @type {Map<string, { name: string, index: number, key: string, runs: DateRun[] }[]>} */
  const groups = new Map();
  for (const column of columns.filter(({ name }) => !COMPARED.test(name))) {
    const { rest, runs } = withoutDates(column.name);
    const key = bare(rest);
    groups.set(key, [...(groups.get(key) || []), { ...column, key, runs }]);
  }
  let unclear = false;
  const current = [...groups.values()].map((group) => {
    if (group.length < 2) return group[0];
    const { index, clear } = currentPeriod(group, orders, today);
    if (!clear) unclear = true;
    return group[index];
  });
  current.sort((a, b) => a.index - b.index);
  const plain = current.find(({ key }) => !key);
  return {
    plain: plain ? plain.index : -1,
    parts: current.map(({ index }) => index),
    skipped: current.length < columns.length,
    unclear
  };
}

const TIME = /\b(\d{1,2})(?::(\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(am|pm)?\b/i;
const HAS_TIME = /\d{1,2}:\d{2}|\b\d{1,2}\s*(am|pm)\b/i;
const PACIFIC = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit"
});

/** @param {number} at a time
 * @returns {number} Pacific time's offset from UTC at that time, in hours (-8 or -7)
 */
function pacificOffset(at) {
  const parts = Object.fromEntries(PACIFIC.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
  return Math.round((Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24) - at) / 3_600_000);
}

/** @param {string} day YYYY-MM-DD
 * @returns {number} how many hours that day has in Pacific time, the time zone of Search Console's daily totals: 23 on
 *   the spring-forward day, 25 on the fall-back day, otherwise 24. A part-day is whole once it holds that many hours
 *   (at most 24, as a repeated hour shares its label).
 */
export function pacificDayHours(day) {
  const start = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(start)) return 24;
  return Math.min(24, 24 - (pacificOffset(start + DAY_MS) - pacificOffset(start)));
}

/** @param {string} raw an hourly cell such as "2026-12-08 14:00", "12/8/2026 2:00 PM" or "2026-12-08T22:00:00-08:00"
 * @param {string} order dmy or mdy
 * @param {string} today YYYY-MM-DD
 * @returns {{ day: string, hour: number } | null} the hour, in Pacific time when the cell gives its offset
 */
function hourCell(raw, order, today) {
  const text = raw.trim().toLowerCase();
  if (/t\d{2}:\d{2}(:\d{2}(\.\d+)?)?(z|[+-]\d{2}:?\d{2})$/.test(text)) {
    const at = Date.parse(raw.trim());
    if (!Number.isFinite(at)) return null;
    const parts = Object.fromEntries(PACIFIC.formatToParts(new Date(at)).map(({ type, value }) => [type, value]));
    return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: +parts.hour };
  }
  const datePart = text.replace(/t(?=\d{2}:)/, " ");
  const at = datePart.search(HAS_TIME);
  const time = at >= 0 && datePart.slice(at).match(TIME);
  if (!time) return null;
  let hour = +time[1];
  if (time[3]) hour = (hour % 12) + (time[3] === "pm" ? 12 : 0);
  const date = datePart.slice(0, at).replace(/[,\s]+$/, "");
  const [run] = dateRuns(date);
  const range = run && runRange(run, order, today);
  return range && range.start === range.end && hour < 24 ? { day: range.start, hour } : null;
}

/** @param {string} raw a date cell: a day, a range such as "Nov 30 – Dec 6, 2026", a month, a year or an ISO week
 * @param {string} order dmy or mdy
 * @param {string} today YYYY-MM-DD
 * @returns {{ start: string, end: string } | null} the days it covers
 */
function dateCell(raw, order, today) {
  const text = raw
    .trim()
    .toLowerCase()
    .replace(/^(week|month)\s+(of|starting|beginning)\s+/, "");
  if (/^\d{5}(\.\d+)?$/.test(text)) {
    const day = isoDay(text);
    return day ? { start: day, end: day } : null;
  }
  const week = text.match(/^(\d{4})-?w(\d{1,2})$/);
  if (week) {
    const jan4 = Date.UTC(+week[1], 0, 4);
    const monday = jan4 - (((new Date(jan4).getUTCDay() + 6) % 7) - (+week[2] - 1) * 7) * DAY_MS;
    const start = new Date(monday).toISOString().slice(0, 10);
    return { start, end: addDays(start, 6) };
  }
  const month = text.match(/^(\d{4})[-/.](\d{1,2})$|^(\d{1,2})[-/.](\d{4})$/);
  if (month) {
    const [year, number] = month[1] ? [+month[1], +month[2]] : [+month[4], +month[3]];
    const start = ymd(year, number, 1);
    return start ? { start, end: lastOfMonth(year, number) } : null;
  }
  if (/^\d{4}-\d{2}-\d{2}[t ]/.test(text)) return { start: text.slice(0, 10), end: text.slice(0, 10) };
  const runs = dateRuns(text);
  return runs.length === 1 ? runRange(runs[0], order, today) : null;
}

/** @param {number} value a period's count
 * @param {number} parts how many days share it
 * @returns {number[]} whole numbers that add up to value, as evenly as possible
 */
const spread = (value, parts) => {
  const whole = Math.round(value);
  const base = Math.floor(whole / parts);
  return Array.from({ length: parts }, (_, index) => base + (index < whole - base * parts ? 1 : 0));
};

/** @param {string[]} starts the sorted first days of a Date column's rows
 * @returns {{ unit: string, looksWeekly: boolean }} week or month only when at least 3 rows fall exactly a week or a
 *   calendar month apart with none missing; otherwise day, and looksWeekly when the gaps are whole weeks
 */
function guessUnit(starts) {
  const gaps = starts.slice(1).map((day, index) => daysBetween(starts[index], day));
  if (starts.length >= 3 && gaps.every((gap) => gap === 7)) return { unit: "week", looksWeekly: false };
  const months = starts.map((day) => +day.slice(0, 4) * 12 + +day.slice(5, 7));
  if (
    starts.length >= 3 &&
    starts.every((day) => day.endsWith("-01")) &&
    months.slice(1).every((month, index) => month - months[index] === 1)
  )
    return { unit: "month", looksWeekly: false };
  const weekly =
    gaps.length > 0 &&
    (gaps.every((gap) => gap % 7 === 0) || (gaps.length > 1 && gaps.slice(1).every((gap) => gap === 7)));
  return { unit: "day", looksWeekly: weekly };
}

/** @typedef {{ start: string, end: string, hour?: number, impressions: number, clicks: number,
 *   surfaces?: Record<string, number> }} DateRow */

/** @param {{ period: string, rows: DateRow[] }} table the date table
 * @param {string} today the last day a weekly or monthly total may be spread to
 * @returns {{ unit: string, looksWeekly: boolean, days: DailyRow[], periods: { from: string, to: string, impressions: number,
 *   clicks: number }[] }} one row per day. Hours are added
 *   up, and a day without all 24 hours is partial. A week, month or range is spread evenly over the days it covers,
 *   up to the next row and today, and marked estimated. A part-day lists its hours as [hour, impressions, clicks], and
 *   periods lists each spread total with its first and last day, so stored exact days can be taken out of it.
 */
function dailyRows(table, today) {
  /** @typedef {Omit<DailyRow, "hours"> & { hours: Map<number, [number, number]> }} DayEntry */
  /** @type {Map<string, DayEntry>} */
  const byDay = new Map();
  /** @param {string} key @param {{ impressions: number, clicks: number, surfaces?: Record<string, number> }} values @param {{ hour?: number, estimated?: boolean }} flags */
  const add = (key, values, flags) => {
    /** @type {DayEntry} */
    const entry = byDay.get(key) || { key, impressions: 0, clicks: 0, hours: new Map() };
    entry.impressions += values.impressions;
    entry.clicks += values.clicks;
    if (values.surfaces) {
      entry.surfaces ||= {};
      for (const [name, count] of Object.entries(values.surfaces))
        entry.surfaces[name] = (entry.surfaces[name] || 0) + count;
    }
    if (flags.hour !== undefined) {
      const seen = entry.hours.get(flags.hour) || [0, 0];
      entry.hours.set(flags.hour, [seen[0] + values.impressions, seen[1] + values.clicks]);
    }
    if (flags.estimated) entry.estimated = true;
    byDay.set(key, entry);
  };
  const hourly = table.rows.some((row) => row.hour !== undefined);
  const rows = table.rows.filter((row) => (row.hour !== undefined) === hourly);
  const starts = [...new Set(rows.map((row) => row.start))].sort();
  const guessed = !hourly && !table.period && rows.every((row) => row.start === row.end) ? guessUnit(starts) : null;
  const unit = hourly ? "hour" : table.period || guessed?.unit || "day";
  /** @type {{ from: string, to: string, impressions: number, clicks: number }[]} */
  const periods = [];
  for (const row of rows) {
    if (hourly) {
      add(row.start, row, { hour: row.hour });
      continue;
    }
    const next = starts.find((day) => day > row.start);
    let end = row.end;
    if (row.start === row.end && (unit === "week" || unit === "month")) {
      end = unit === "week" ? addDays(row.start, 6) : lastOfMonth(+row.start.slice(0, 4), +row.start.slice(5, 7));
      if (next && next <= end) end = addDays(next, -1);
    }
    if (end > today && row.start <= today) end = today;
    const length = daysBetween(row.start, end) + 1;
    if (length > 1) periods.push({ from: row.start, to: end, impressions: row.impressions, clicks: row.clicks });
    const impressions = spread(row.impressions, length);
    const clicks = spread(row.clicks, length);
    const surfaces =
      row.surfaces &&
      Object.entries(row.surfaces).map(
        ([name, count]) => /** @type {[string, number[]]} */ ([name, spread(count, length)])
      );
    for (let index = 0; index < length; index += 1)
      add(
        addDays(row.start, index),
        {
          impressions: impressions[index],
          clicks: clicks[index],
          surfaces: surfaces && Object.fromEntries(surfaces.map(([name, counts]) => [name, counts[index]]))
        },
        { estimated: length > 1 }
      );
  }
  const days = [...byDay.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ hours, ...row }) =>
      hourly && hours.size < pacificDayHours(row.key)
        ? { ...row, partial: true, hours: [...hours].sort((a, b) => a[0] - b[0]).map(([hour, [i, c]]) => [hour, i, c]) }
        : row
    );
  return { unit, looksWeekly: Boolean(guessed?.looksWeekly), days, periods };
}

/** @param {string[]} dates the date column's cells
 * @param {string} period hour, week, month or "" from the column name
 * @param {string} today YYYY-MM-DD
 * @returns {string} dmy, mdy, or ambiguous when both orders give different, equally plausible days. A part over 12
 *   settles it; otherwise the order whose days are in the past wins, then for hours (a 24-hour export is always
 *   recent) the one that ends nearer today, then for a Month column the one whose days are
 *   month starts, then the one whose days follow each other (a day, a week or a calendar month apart). When one reading
 *   is consecutive days and the other consecutive months, a Month column takes the months and a plain Date or Day
 *   column is ambiguous (Jan 1-12 and Jan-Dec month starts look the same). Then the shorter span.
 */
function cellOrder(dates, period, today) {
  const orders = numericOrders(dates);
  if (orders.length === 1) return orders[0];
  /** @param {string} order @returns {string[] | null} */
  const read = (order) => {
    /** @type {Set<string>} */
    const days = new Set();
    for (const raw of dates) {
      if (!raw) continue;
      const hour = (period === "hour" || HAS_TIME.test(raw)) && hourCell(raw, order, today);
      const range = !hour && period !== "hour" && dateCell(raw, order, today);
      const day = hour ? hour.day : range ? range.start : "";
      if (!day || day > today) return null;
      days.add(day);
    }
    return [...days].sort();
  };
  /** @description the filter keeps only the readings that found days */
  const fits = /** @type {{ order: string, days: string[] }[]} */ (
    orders.map((order) => ({ order, days: read(order) })).filter(({ days }) => days?.length)
  );
  if (fits.length < 2) return fits[0]?.order || orders[0];
  const [a, b] = fits;
  if (a.days.join() === b.days.join()) return a.order;
  /** @param {{ days: string[] }} fit */
  const monthStarts = ({ days }) => days.every((day) => day.endsWith("-01"));
  /** @param {{ days: string[] }} fit */
  const monthly = (fit) =>
    monthStarts(fit) &&
    fit.days.slice(1).every((day, at) => {
      const [y1, m1] = fit.days[at].split("-").map(Number);
      const [y2, m2] = day.split("-").map(Number);
      return y2 * 12 + m2 - (y1 * 12 + m1) === 1;
    });
  if (period === "month" && monthStarts(a) !== monthStarts(b)) return monthStarts(a) ? a.order : b.order;
  /** @description every fit has at least one day, so its last day is there @param {{ days: string[] }} fit */
  const lastDay = (fit) => /** @type {string} */ (fit.days.at(-1));
  /** @param {{ days: string[] }} fit */
  const steady = (fit) =>
    fit.days.length > 1 &&
    (monthly(fit) || fit.days.slice(1).every((day, at) => [1, 7].includes(daysBetween(fit.days[at], day))));
  if (period === "hour" || dates.some((raw) => HAS_TIME.test(raw)))
    if (a.days.at(-1) !== b.days.at(-1)) return lastDay(a) > lastDay(b) ? a.order : b.order;
  if (steady(a) !== steady(b)) return steady(a) ? a.order : b.order;
  if (steady(a) && monthly(a) !== monthly(b)) {
    if (period === "month") return monthly(a) ? a.order : b.order;
    if (period === "") return "ambiguous";
  }
  /** @param {{ days: string[] }} fit */
  const span = (fit) => daysBetween(fit.days[0], lastDay(fit));
  if (span(a) !== span(b)) return span(a) < span(b) ? a.order : b.order;
  return "ambiguous";
}

/** @param {unknown[][]} rows @param {string} today @returns {ExportTable | null} */
function readTable(rows, today) {
  const headerAt = rows.findIndex((cells) => cells.some((cell) => /impression|click/i.test(String(cell))));
  if (headerAt < 0) return null;
  const header = rows[headerAt].map((name) => String(name).trim().toLowerCase());
  const impressions = metricColumns(header, /impressions?/, today);
  const clicks = metricColumns(header, /clicks?/, today);
  const clicksAt = clicks.plain >= 0 ? clicks.plain : (clicks.parts[0] ?? -1);
  const dimension = DIMENSIONS.map(
    ([key, patterns]) =>
      /** @type {[string, number]} */ ([
        key,
        header.findIndex(
          (name) => !/impression|click|ctr|position/.test(name) && patterns.some((pattern) => pattern.test(name))
        )
      ])
  ).find(([, index]) => index >= 0);
  if (!dimension || (!impressions.parts.length && clicksAt < 0)) return null;
  const surfaceColumns = [impressions, clicks].flatMap(({ plain, parts }) => {
    const split = parts.filter((index) => index !== plain);
    return split.length > 1 ? split : [];
  });
  const surfaces = surfaceColumns.map(
    (index) => /** @type {[number, string]} */ ([index, String(rows[headerAt][index]).trim()])
  );
  const body = rows.slice(headerAt + 1);
  const isDate = dimension[0] === "date";
  const period = isDate ? header[dimension[1]].match(/^(hour|week|month)/)?.[1] || "" : "";
  const dates = body.map((cells) => String(cells[dimension[1]] ?? "").trim());
  const order = isDate ? cellOrder(dates, period, today) : "mdy";
  if (order === "ambiguous") return { dimension: "date", ambiguousDates: true, rows: [] };
  /** @type {TableRow[]} */
  const out = [];
  let undated = 0;
  body.forEach((cells, at) => {
    const raw = dates[at];
    if (!raw) return;
    /** @type {{ key: string, start?: string, end?: string, hour?: number }} */
    let place = { key: raw };
    if (isDate) {
      const hour = (period === "hour" || HAS_TIME.test(raw)) && hourCell(raw, order, today);
      const range = !hour && period !== "hour" && dateCell(raw, order, today);
      if (!hour && !range) {
        undated += 1;
        return;
      }
      /** @description without an hour, the check above leaves a range */
      const known = /** @type {DateRange} */ (range);
      place = hour
        ? { key: hour.day, start: hour.day, end: hour.day, hour: hour.hour }
        : { key: known.start, ...known };
    }
    /** @param {{ plain: number, parts: number[] }} columns */
    const total = ({ plain, parts }) =>
      plain >= 0 ? metric(cells[plain]) : parts.reduce((sum, index) => sum + metric(cells[index]), 0);
    /** @type {TableRow} */
    const row = { ...place, impressions: total(impressions), clicks: total(clicks) };
    if (surfaces.length > 1)
      row.surfaces = Object.fromEntries(surfaces.map(([index, name]) => [name, metric(cells[index])]));
    out.push(row);
  });
  return {
    dimension: dimension[0],
    period,
    hasClicks: clicksAt >= 0,
    previousPeriodSkipped: impressions.skipped || clicks.skipped,
    periodUnclear: impressions.unclear || clicks.unclear,
    undated,
    rows: out
  };
}

/** @param {string | Uint8Array} input @returns {Promise<unknown[][][]>} */
async function tablesFrom(input) {
  const bytes = typeof input === "string" ? null : input;
  if (bytes && isZip(bytes)) {
    const entries = await readZipEntries(bytes);
    if (entries.has("xl/workbook.xml")) return (await xlsxSheets(bytes)).map((sheet) => sheet.rows);
    const decoder = new TextDecoder();
    return [...entries.entries()]
      .filter(([name]) => /\.(csv|tsv|txt)$/i.test(name))
      .map(([, data]) => parseCsv(decoder.decode(data)));
  }
  return [parseCsv(typeof input === "string" ? input : new TextDecoder().decode(input))];
}

/** @template {{ impressions: number, clicks: number }} T @param {T[]} rows @param {number} [limit] */
const top = (rows, limit = 25) =>
  [...rows].sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks).slice(0, limit);

/** @param {string | Uint8Array} input the export file
 * @param {{ today?: string }} [options] today caps how far a weekly or monthly total is spread
 */
export async function analyzeGscAiPerformance(input, { today = new Date().toISOString().slice(0, 10) } = {}) {
  let tables;
  try {
    tables = await tablesFrom(input);
  } catch {
    return { status: "unreadable" };
  }
  /** @type {Record<string, ExportTable>} */
  const found = {};
  for (const rows of tables) {
    const table = readTable(rows, today);
    if (table && !found[table.dimension]) found[table.dimension] = table;
  }
  if (!Object.keys(found).length) return { status: "unrecognized" };
  if (found.date && !found.date.rows.length && found.date.undated) return { status: "undated" };
  if (found.date?.ambiguousDates) return { status: "ambiguous_dates" };
  const {
    unit,
    looksWeekly,
    days: daily,
    periods
  } = found.date
    ? dailyRows(
        /** @description every row of a date table has a start and end, and the table a period */
        /** @type {{ period: string, rows: DateRow[] }} */ (found.date),
        today
      )
    : { unit: "day", looksWeekly: false, days: [], periods: [] };
  const estimated = daily.filter((row) => row.estimated).length;
  const partial = daily.filter((row) => row.partial).length;
  /** @param {ExportTable} table */
  const totalFrom = (table) => table.rows.reduce((sum, row) => sum + row.impressions, 0);
  const anchor = found.date || found.country || found.device || found.page || Object.values(found)[0];
  const impressions = totalFrom(anchor);
  const clicks = anchor.rows.reduce((sum, row) => sum + row.clicks, 0);
  if (!impressions && !clicks) return { status: "empty" };
  return {
    status: "ready",
    source: "google",
    impressions,
    clicks,
    hasClicks: Object.values(found).some((table) => table.hasClicks),
    ...(Object.values(found).some((table) => table.previousPeriodSkipped) ? { previousPeriodSkipped: true } : {}),
    ...(Object.values(found).some((table) => table.periodUnclear) ? { periodUnclear: true } : {}),
    ...(estimated
      ? { spreadFrom: unit === "week" || unit === "month" ? unit : "range", estimatedDays: estimated }
      : {}),
    ...(partial ? { partialDays: partial } : {}),
    ...(looksWeekly ? { looksWeekly: true } : {}),
    range: daily.length ? { start: daily[0].key, end: /** @type {DailyRow} */ (daily.at(-1)).key } : null,
    daily: daily.map((row) => ({
      day: row.key,
      impressions: row.impressions,
      clicks: row.clicks,
      ...(row.surfaces ? { surfaces: row.surfaces } : {}),
      ...(row.estimated ? { estimated: true } : {}),
      ...(row.partial ? { partial: true, hours: row.hours } : {})
    })),
    ...(periods.length ? { periods } : {}),
    pages: top(found.page?.rows || []),
    countries: top(found.country?.rows || [], 15),
    devices: top(found.device?.rows || [], 5),
    queries: top(found.query?.rows || []),
    appearances: top(found.appearance?.rows || [], 10)
  };
}

/** @param {{ day?: unknown, impressions?: unknown, clicks?: unknown, citations?: unknown }[]} [days] */
export function monthlyTotals(days = []) {
  /** @type {Map<string, { month: string, impressions: number, clicks: number, citations: number }>} */
  const months = new Map();
  for (const row of days) {
    const month = String(row.day).slice(0, 7);
    const entry = months.get(month) || { month, impressions: 0, clicks: 0, citations: 0 };
    entry.impressions += Number(row.impressions) || 0;
    entry.clicks += Number(row.clicks) || 0;
    entry.citations += Number(row.citations) || 0;
    months.set(month, entry);
  }
  return [...months.values()].sort((a, b) => a.month.localeCompare(b.month));
}

/** @param {number} part @param {number} whole */
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/** @param {{ day?: unknown, impressions?: unknown, clicks?: unknown, partial?: boolean }[]} [aiDays]
 * @param {{ day?: unknown, impressions?: unknown, clicks?: unknown }[]} [searchDays] */
export function aiSearchShare(aiDays = [], searchDays = []) {
  const totals = new Map(searchDays.map((row) => [row.day, row]));
  /** @type {Map<string, { month: string, aiImpressions: number, aiClicks: number, impressions: number, clicks: number }>} */
  const months = new Map();
  let ai = { impressions: 0, clicks: 0 };
  let all = { impressions: 0, clicks: 0 };
  let days = 0;
  let partDays = 0;
  for (const row of aiDays) {
    const total = totals.get(row.day);
    if (!total) continue;
    if (row.partial) {
      partDays += 1;
      continue;
    }
    days += 1;
    const aiImpressions = Number(row.impressions) || 0;
    const aiClicks = Number(row.clicks) || 0;
    const allImpressions = Number(total.impressions) || 0;
    const allClicks = Number(total.clicks) || 0;
    ai = { impressions: ai.impressions + aiImpressions, clicks: ai.clicks + aiClicks };
    all = { impressions: all.impressions + allImpressions, clicks: all.clicks + allClicks };
    const month = String(row.day).slice(0, 7);
    const entry = months.get(month) || { month, aiImpressions: 0, aiClicks: 0, impressions: 0, clicks: 0 };
    entry.aiImpressions += aiImpressions;
    entry.aiClicks += aiClicks;
    entry.impressions += allImpressions;
    entry.clicks += allClicks;
    months.set(month, entry);
  }
  if (!days) return null;
  return {
    days,
    ...(partDays ? { partDaysLeftOut: partDays } : {}),
    impressionShare: pct(ai.impressions, all.impressions),
    clickShare: pct(ai.clicks, all.clicks),
    aiCtr: pct(ai.clicks, ai.impressions),
    searchCtr: pct(all.clicks, all.impressions),
    monthly: [...months.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((entry) => ({
        month: entry.month,
        impressionShare: pct(entry.aiImpressions, entry.impressions),
        clickShare: pct(entry.aiClicks, entry.clicks),
        aiCtr: pct(entry.aiClicks, entry.aiImpressions),
        searchCtr: pct(entry.clicks, entry.impressions)
      }))
  };
}
