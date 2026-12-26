import { GOOGLE_UPDATES, updateLastDay } from "./google-updates.js";

/** @typedef {{ id: string, kind: string, day: string, text?: string, end?: string, url?: string, path?: string, focus?: string, editable?: boolean }} ChartNote */
/** @typedef {{ id?: string | null, created_at?: string | null }} AuditEventRow */
/** @typedef {{ id?: string | null, report_id?: string | null, provider?: string | null, changes_json?: string | null, applied_at?: string | null, rolled_back_at?: string | null }} FixEventRow */
/** @typedef {{ id?: string | null, pr_number?: number | string | null, pr_url?: string | null, created_at?: string | null }} PullRequestEventRow */
/** @typedef {{ id?: string | null, delivered_at?: string | null }} FixPackEventRow */

export const NOTE_TEXT_MAX = 200;
export const NOTES_PER_SITE = 200;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export const NOTE_GLYPH = { google: "G", audit: "A", fix: "F", pr: "#", fixpack: "P", note: "N" };
export const NOTE_KIND_LABEL = {
  google: "Google update",
  audit: "Audit",
  fix: "Fix applied",
  pr: "Fix pull request",
  fixpack: "Fix Pack",
  note: "Your note"
};

/** @param {unknown} value a host, URL or Search Console property */
export function siteKey(value) {
  let host = String(value || "")
    .trim()
    .toLowerCase();
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//.test(host)) host = new URL(host).hostname;
  } catch {
    return "";
  }
  host = host
    .replace(/^sc-domain:/, "")
    .replace(/[/?#].*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.$/, "")
    .replace(/^www\./, "");
  return /^[a-z0-9.-]{1,253}$/.test(host) && host.includes(".") ? host : "";
}

/** @param {unknown} value */
export function isNoteDay(value) {
  if (!DAY.test(String(value || ""))) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/** @param {{ day?: unknown, date?: unknown, text?: unknown, note?: unknown } | null | undefined} input @param {number} [now] */
export function cleanNote(input, now = Date.now()) {
  const day = String(input?.day ?? input?.date ?? "").trim();
  const text = String(input?.text ?? input?.note ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!isNoteDay(day)) return { error: "Pick a date for the note, like 2026-11-30." };
  if (day < "2000-01-01" || day > new Date(now + DAY_MS).toISOString().slice(0, 10))
    return { error: "Pick a date that isn't in the future." };
  if (!text) return { error: "Write what happened, like “Launched the new homepage”." };
  if (text.length > NOTE_TEXT_MAX) return { error: `Keep the note under ${NOTE_TEXT_MAX} characters.` };
  return { day, text };
}

/** @param {unknown} value */
const dayOf = (value) => String(value || "").slice(0, 10);

/** @param {{ id: string, name: string, start: string, end?: string, url: string, focus?: string }[]} [updates] */
export function googleNotes(updates = GOOGLE_UPDATES) {
  return updates.map((entry) => ({
    id: `google-${entry.id}`,
    kind: "google",
    day: entry.start,
    end: entry.end || "",
    text: entry.name,
    url: entry.url,
    ...(entry.focus ? { focus: entry.focus } : {})
  }));
}

/** @param {string | null | undefined} value */
function changeCount(value) {
  try {
    const changes = JSON.parse(value || "[]");
    return Array.isArray(changes) ? changes.length : 0;
  } catch {
    return 0;
  }
}

/** @param {{ audits?: AuditEventRow[], fixes?: FixEventRow[], pullRequests?: PullRequestEventRow[], fixPacks?: FixPackEventRow[] }} [rows] */
export function eventNotes({ audits = [], fixes = [], pullRequests = [], fixPacks = [] } = {}) {
  /** @type {ChartNote[]} */
  const notes = [];
  /** @type {Map<string, { count: number, id: string | null | undefined }>} */
  const auditDays = new Map();
  for (const row of audits) {
    const day = dayOf(row.created_at);
    if (DAY.test(day)) auditDays.set(day, { count: (auditDays.get(day)?.count || 0) + 1, id: row.id });
  }
  for (const [day, { count, id }] of auditDays) {
    notes.push({
      id: `audit-${day}`,
      kind: "audit",
      day,
      text: count > 1 ? `${count} audits ran` : "Audit ran",
      path: `/beta/reports/${encodeURIComponent(String(id))}`
    });
  }
  for (const row of fixes) {
    const count = changeCount(row.changes_json);
    const where = String(row.provider || "")
      .replace(/^./, (letter) => letter.toUpperCase())
      .replace(/^Wordpress$/, "WordPress");
    if (DAY.test(dayOf(row.applied_at)))
      notes.push({
        id: `fix-${row.id}`,
        kind: "fix",
        day: dayOf(row.applied_at),
        text: `${count > 1 ? `${count} fixes` : "Fix"} applied${where ? ` in ${where}` : ""}`,
        path: `/beta/reports/${encodeURIComponent(String(row.report_id))}`
      });
    if (DAY.test(dayOf(row.rolled_back_at)))
      notes.push({
        id: `undo-${row.id}`,
        kind: "fix",
        day: dayOf(row.rolled_back_at),
        text: `Fixes undone${where ? ` in ${where}` : ""}`,
        path: `/beta/reports/${encodeURIComponent(String(row.report_id))}`
      });
  }
  for (const row of pullRequests) {
    if (!DAY.test(dayOf(row.created_at))) continue;
    notes.push({
      id: `pr-${row.id}`,
      kind: "pr",
      day: dayOf(row.created_at),
      text: `Fix pull request #${row.pr_number} opened`,
      url: row.pr_url && /^https:\/\/github\.com\//.test(row.pr_url) ? row.pr_url : ""
    });
  }
  for (const row of fixPacks) {
    if (!DAY.test(dayOf(row.delivered_at))) continue;
    notes.push({ id: `fixpack-${row.id}`, kind: "fixpack", day: dayOf(row.delivered_at), text: "Fix Pack delivered" });
  }
  return notes;
}

/** @param {{ id: string, day: string, text: string }[]} [rows] @returns {ChartNote[]} */
export function userNotes(rows = []) {
  return rows.map((row) => ({ id: row.id, kind: "note", day: row.day, text: row.text, editable: true }));
}

/** @param {{ kind?: string, day?: string, end?: string } | null | undefined} note @returns {string} */
export function noteLastDay(note) {
  if (note?.end) return note.end;
  return note?.kind === "google" ? updateLastDay({ start: note.day }) : note?.day || "";
}

/** @param {ChartNote[] | null | undefined} notes @param {string | null} [from] @param {string | null} [to] */
export function notesBetween(notes, from, to) {
  return (notes || [])
    .filter((note) => DAY.test(note.day) && (!from || noteLastDay(note) >= from) && (!to || note.day <= to))
    .sort((a, b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
}

/** @param {string} day */
const dayNumber = (day) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;

/** @param {string} day @param {string} from @param {string} to */
export function dayPosition(day, from, to) {
  const start = dayNumber(from);
  const span = dayNumber(to) - start;
  if (!Number.isFinite(span) || span <= 0) return 0.5;
  return Math.min(1, Math.max(0, (dayNumber(day) - start) / span));
}

/** @param {{ month?: string }[]} [months] */
export function monthSpan(months = []) {
  const first = months[0]?.month;
  const last = months.at(-1)?.month;
  if (!first || !last) return null;
  const [year, month] = last.split("-").map(Number);
  const end = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { from: `${first}-01`, to: end };
}

/** @param {string} day @param {{ month: string }[]} [months] */
export function monthPosition(day, months = []) {
  const index = months.findIndex((row) => row.month === day.slice(0, 7));
  if (index < 0) return day < `${months[0]?.month}-01` ? 0 : 1;
  const [year, month] = months[index].month.split("-").map(Number);
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return (index + (Number(day.slice(8, 10)) - 0.5) / length) / months.length;
}

/** @param {string} day @param {{ createdAt?: string | null }[]} [points] */
export function sparkPosition(day, points = []) {
  const days = points.map((point) => String(point.createdAt || "").slice(0, 10));
  if (days.length < 2) return 0.5;
  if (day <= days[0]) return 0;
  if (day >= days[days.length - 1]) return 1;
  const index = days.findIndex((value, at) => at < days.length - 1 && day >= value && day <= days[at + 1]);
  const span = dayNumber(days[index + 1]) - dayNumber(days[index]);
  const step = span > 0 ? (dayNumber(day) - dayNumber(days[index])) / span : 0;
  return (index + step) / (days.length - 1);
}

/** @template T @param {T[]} notes @param {(note: T) => number} positionOf @param {number} [step] */
export function groupNotes(notes, positionOf, step = 0.015) {
  /** @type {{ position: number, notes: T[] }[]} */
  const groups = [];
  for (const note of notes) {
    const position = positionOf(note);
    const last = groups.at(-1);
    if (last && position - last.position < step) last.notes.push(note);
    else groups.push({ position, notes: [note] });
  }
  return groups;
}
