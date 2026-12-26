const DAY_MS = 86_400_000;
const LAG_DAYS = 3;
const WEEK = 7;
const CAUSE_LOOKBACK_DAYS = 21;
const MIN_CHANGE = 0.1;

/** @param {string} day @param {number} days */
const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
/** @param {{ clicks: number }[]} rows */
const sum = (rows) => rows.reduce((total, row) => total + (Number(row.clicks) || 0), 0);
/** @param {number} value */
const percent = (value) => `${value > 0 ? "+" : ""}${Math.round(value * 100)}%`;

/** @description True when a week-on-week change is too small to read anything into: under 10%, or inside about two
 * standard deviations of count noise (Poisson), so small sites aren't told a random wobble meant something.
 * @param {number} before @param {number} after */
export function withinNoise(before, after) {
  if (!before && !after) return true;
  const change = Math.abs(after - before);
  return change < 2 * Math.sqrt(before + after) || (before > 0 && change / before < MIN_CHANGE);
}

const CAUSE_KINDS = new Set(["fix", "pr", "fixpack", "note", "google"]);

/** @param {{ kind: string, day: string, text?: string }} note */
const causeText = (note) => `${note.text || note.kind} (${note.day})`;

/** @description A short "what moved and what probably caused it" for the last full week of Google clicks, tied to
 * fixes, pull requests, Fix Packs, the owner's own notes and Google updates in the three weeks before. Says plainly
 * when the change is noise or when nothing on record explains it.
 * @param {{ days?: Array<{ day: string, clicks: number }>, notes?: Array<{ kind: string, day: string, text?: string }>, today: string }} input
 * @returns {string[]} empty when there isn't two weeks of Search Console data */
export function whatMoved({ days = [], notes = [], today }) {
  const end = addDays(today, -LAG_DAYS);
  const start = addDays(end, -(WEEK - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(WEEK - 1));
  const thisWeek = days.filter((row) => row.day >= start && row.day <= end);
  const lastWeek = days.filter((row) => row.day >= prevStart && row.day <= prevEnd);
  if (thisWeek.length < WEEK - 1 || lastWeek.length < WEEK - 1) return [];
  const before = sum(lastWeek);
  const after = sum(thisWeek);
  const change = before ? (after - before) / before : null;
  const lines = [
    `Google clicks: ${before} the week before, ${after} in the week to ${end}${change === null ? "" : ` (${percent(change)})`}.`
  ];
  if (withinNoise(before, after)) {
    lines.push("That is within normal week-to-week swings, so we can't tell that anything moved it.");
    return lines;
  }
  const from = addDays(start, -CAUSE_LOOKBACK_DAYS);
  const causes = notes
    .filter((note) => CAUSE_KINDS.has(note.kind) && note.day >= from && note.day <= end)
    .sort((a, b) => b.day.localeCompare(a.day));
  const ours = causes.filter((note) => note.kind !== "google");
  const google = causes.filter((note) => note.kind === "google");
  if (ours.length) lines.push(`Probably linked to: ${ours.slice(0, 3).map(causeText).join("; ")}.`);
  if (google.length)
    lines.push(
      `${ours.length ? "Also overlapping" : "Possibly"}: Google's ${google.slice(0, 2).map(causeText).join("; ")}.`
    );
  if (!causes.length)
    lines.push("We can't tell what caused it: no fix, site change, note or Google update in the three weeks before.");
  return lines;
}
