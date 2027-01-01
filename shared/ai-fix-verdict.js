import { noteLastDay } from "./chart-notes.js";
import { forCount } from "./for-count.js";

/** @typedef {{ provider?: unknown, prompt?: unknown, mentioned?: unknown, cited?: unknown, error?: unknown, createdAt?: unknown }} VerdictSample */
/** @typedef {{ id?: string, kind?: string, day?: string, end?: string, text?: string }} VerdictNote */
/** @typedef {"no_baseline" | "too_early" | "moved_up" | "moved_down" | "no_clear_change"} VerdictStatus */
/** @typedef {ReturnType<typeof metric>} VerdictMetric */
/** @typedef {{ day: string, windowDays: number, status: VerdictStatus, answers: { before: number, after: number, pairs: number }, named: VerdictMetric, cited: VerdictMetric, confounders: { kind?: string, day?: string, text?: string }[], checkBackInDays?: number, earlyDays?: number }} FixVerdict */

export const VERDICT_WINDOW_DAYS = Object.freeze({ min: 7, default: 28, max: 90 });
export const VERDICT_EARLY_DAYS = 21;
export const VERDICT_MIN_ANSWERS = 12;
export const VERDICT_KINDS = Object.freeze(["fix", "pr", "fixpack", "note"]);

const DAY_MS = 86_400_000;
const Z = 1.96;
/** @param {unknown} day */
const dayNumber = (day) => Math.floor(Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) / DAY_MS);
/** @param {number} value */
const round1 = (value) => Math.round(value * 1000) / 10;

/** @param {number} hits @param {number} total @param {number} [z] */
export function wilson(hits, total, z = Z) {
  if (!(total > 0)) return { rate: 0, low: 0, high: 1 };
  const p = hits / total;
  const z2 = z * z;
  const centre = (p + z2 / (2 * total)) / (1 + z2 / total);
  const spread = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / (1 + z2 / total);
  return { rate: p, low: Math.max(0, centre - spread), high: Math.min(1, centre + spread) };
}

/** @param {number} beforeHits @param {number} beforeTotal @param {number} afterHits @param {number} afterTotal */
export function differenceInterval(beforeHits, beforeTotal, afterHits, afterTotal) {
  const before = wilson(beforeHits, beforeTotal);
  const after = wilson(afterHits, afterTotal);
  const change = after.rate - before.rate;
  return {
    change,
    low: change - Math.sqrt((after.rate - after.low) ** 2 + (before.high - before.rate) ** 2),
    high: change + Math.sqrt((after.high - after.rate) ** 2 + (before.rate - before.low) ** 2)
  };
}

/** @param {unknown} value */
export function cleanWindow(value) {
  const days = Math.floor(Number(value)) || VERDICT_WINDOW_DAYS.default;
  return Math.min(VERDICT_WINDOW_DAYS.max, Math.max(VERDICT_WINDOW_DAYS.min, days));
}

/** @param {VerdictSample[]} beforeRows @param {VerdictSample[]} afterRows @param {"mentioned" | "cited"} field */
function metric(beforeRows, afterRows, field) {
  const beforeHits = beforeRows.filter((row) => row[field]).length;
  const afterHits = afterRows.filter((row) => row[field]).length;
  const diff = differenceInterval(beforeHits, beforeRows.length, afterHits, afterRows.length);
  const direction = diff.low > 0 ? "up" : diff.high < 0 ? "down" : "flat";
  return {
    before: round1(beforeRows.length ? beforeHits / beforeRows.length : 0),
    after: round1(afterRows.length ? afterHits / afterRows.length : 0),
    change: round1(diff.change),
    interval: [round1(diff.low), round1(diff.high)],
    direction
  };
}

/** @param {{ samples?: VerdictSample[], day: string, eventId?: string, windowDays?: unknown, today?: string, notes?: VerdictNote[] }} input
 * @returns {FixVerdict} */
export function fixVerdict({
  samples = [],
  day,
  eventId = "",
  windowDays = VERDICT_WINDOW_DAYS.default,
  today,
  notes = []
}) {
  const event = dayNumber(day);
  const window = cleanWindow(windowDays);
  const now = dayNumber(today || new Date().toISOString());
  const usable = samples.filter((row) => !row.error && row.prompt && row.provider);
  const before = usable.filter((row) => {
    const at = dayNumber(row.createdAt);
    return at < event && at >= event - window;
  });
  const after = usable.filter((row) => {
    const at = dayNumber(row.createdAt);
    return at > event && at <= event + window;
  });
  /** @param {VerdictSample} row */
  const key = (row) => `${row.provider}\u0000${String(row.prompt).toLowerCase()}`;
  const afterKeys = new Set(after.map(key));
  const beforeKeys = new Set(before.map(key));
  const matchedBefore = before.filter((row) => afterKeys.has(key(row)));
  const matchedAfter = after.filter((row) => beforeKeys.has(key(row)));
  const named = metric(matchedBefore, matchedAfter, "mentioned");
  const cited = metric(matchedBefore, matchedAfter, "cited");
  const confounders = notes
    .filter((note) => note.id !== eventId && note.kind !== "audit")
    .filter((note) => dayNumber(noteLastDay(note)) >= event - window && dayNumber(note.day) <= event + window)
    .map((note) => ({ kind: note.kind, day: note.day, text: note.text }))
    .slice(0, 10);
  const daysLeft = Math.max(0, event + Math.min(window, 14) - now);
  const daysSeen = Math.max(0, Math.min(now, event + window) - event);
  /** @type {VerdictStatus} */
  let status;
  if (before.length < VERDICT_MIN_ANSWERS) status = "no_baseline";
  else if (matchedAfter.length < VERDICT_MIN_ANSWERS) status = "too_early";
  else if (matchedBefore.length < VERDICT_MIN_ANSWERS) status = "no_baseline";
  else if (cited.direction === "up" || (cited.direction === "flat" && named.direction === "up")) status = "moved_up";
  else if (cited.direction === "down" || (cited.direction === "flat" && named.direction === "down"))
    status = "moved_down";
  else status = "no_clear_change";
  return {
    day: String(day).slice(0, 10),
    windowDays: window,
    status,
    answers: {
      before: matchedBefore.length,
      after: matchedAfter.length,
      pairs: [...afterKeys].filter((k) => beforeKeys.has(k)).length
    },
    named,
    cited,
    confounders,
    ...(status === "too_early" ? { checkBackInDays: daysLeft || 7 } : {}),
    ...((status === "moved_up" || status === "moved_down") && daysSeen < VERDICT_EARLY_DAYS
      ? { earlyDays: daysSeen }
      : {})
  };
}

/** @param {FixVerdict} verdict @param {string} [host] */
export function verdictSentence(verdict, host = "the site") {
  /** @param {VerdictMetric} m */
  const range = (m) =>
    `${m.change > 0 ? "+" : ""}${m.change} ${forCount(Math.abs(m.change), "point", "points")} (95% range ${m.interval[0]} to ${m.interval[1]})`;
  const base = {
    no_baseline: `Not enough AI answers before ${verdict.day} to compare. Track the questions for a few weeks before the next change.`,
    too_early: `Too early to tell: ${verdict.answers.after} matched ${forCount(verdict.answers.after, "answer", "answers")} since ${verdict.day}. Check back in about ${verdict.checkBackInDays} ${forCount(verdict.checkBackInDays, "day", "days")}.`,
    moved_up: `AI answers moved toward ${host} after ${verdict.day}: cited ${range(verdict.cited)}, named ${range(verdict.named)}.`,
    moved_down: `AI answers moved away from ${host} after ${verdict.day}: cited ${range(verdict.cited)}, named ${range(verdict.named)}.`,
    no_clear_change: `No change bigger than chance after ${verdict.day}: cited ${range(verdict.cited)}, named ${range(verdict.named)}.`
  }[verdict.status];
  const other = verdict.confounders.length
    ? ` Other changes in the window: ${verdict.confounders.map((note) => `${note.text} (${note.day})`).join("; ")}.`
    : "";
  const early =
    verdict.earlyDays !== undefined
      ? ` Early read: ${verdict.earlyDays} ${forCount(verdict.earlyDays, "day", "days")} since the change. Changes this young often fade, so treat it as a sign until ${VERDICT_EARLY_DAYS} days have passed.`
      : "";
  return base + early + (verdict.status === "no_baseline" || verdict.status === "too_early" ? "" : other);
}
