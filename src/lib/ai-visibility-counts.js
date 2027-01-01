import { forCount } from "../../shared/for-count.js";
/** @param {any} cell */
export function cellCounts(cell) {
  if (!cell || cell.error) return null;
  const answers = Number.isFinite(cell.answers) && cell.answers > 0 ? cell.answers : 1;
  const named = Number.isFinite(cell.named) ? Math.min(cell.named, answers) : cell.mentioned ? answers : 0;
  return { answers, named };
}

/** @param {any} cell
 * @returns {"none" | "error" | "named" | "some" | "missing"}
 */
export function dotState(cell) {
  if (!cell) return "none";
  if (cell.error) return "error";
  const counts = cellCounts(cell);
  if (!counts?.named) return "missing";
  return counts.named >= counts.answers ? "named" : "some";
}

/** @param {any} row */
export function rowMissed(row) {
  return Object.values(row?.providers || {}).some((cell) => {
    const counts = cellCounts(cell);
    return counts ? counts.named < counts.answers : false;
  });
}

/** @param {any} summary */
export function answerCounts(summary) {
  let answers = 0;
  let named = 0;
  let noAnswer = 0;
  for (const row of summary?.prompts || [])
    for (const cell of Object.values(row.providers || {})) {
      if (cell?.error) noAnswer += 1;
      const counts = cellCounts(cell);
      if (!counts) continue;
      answers += counts.answers;
      named += counts.named;
    }
  const missing = Number.isFinite(summary?.errors) ? summary.errors : noAnswer;
  return { answers, named, noAnswer: missing, rate: answers ? Math.round((named * 100) / answers) : 0 };
}

/** @param {any} summary
 * @returns {{ silent: string[], silentCells: number }}
 */
export function silentEngines(summary) {
  const seen = new Map();
  for (const row of summary?.prompts || [])
    for (const [key, cell] of Object.entries(row.providers || {})) {
      if (!cell) continue;
      const entry = seen.get(key) || { cells: 0, errors: 0 };
      entry.cells += 1;
      if (cell.error) entry.errors += 1;
      seen.set(key, entry);
    }
  const silent = [...seen.entries()].filter(([, entry]) => entry.cells > 0 && entry.errors === entry.cells);
  return { silent: silent.map(([key]) => key), silentCells: silent.reduce((sum, [, entry]) => sum + entry.cells, 0) };
}

/** @param {{ planned?: number, asked?: number, reason?: string, limit?: string, resumesAt?: string } | null | undefined} trimmed
 * @param {(iso: string) => string} dayText
 * @returns {string} why the last check asked fewer questions than planned, or "" when it asked them all */
export function trimmedRunText(trimmed, dayText) {
  if (!trimmed || trimmed.reason !== "allowance" || !(trimmed.planned > trimmed.asked)) return "";
  const ran = forCount(
    trimmed.planned,
    `${trimmed.asked} of 1 question ran this time`,
    `${trimmed.asked} of ${trimmed.planned} questions ran this time`
  );
  if (trimmed.limit === "month")
    return `${ran}, because this month's data allowance is nearly used. The rest run when it resets on ${dayText(trimmed.resumesAt)}.`;
  return `${ran}, because today's paid data limit for your account is nearly used. The rest run after it resets at midnight UTC.`;
}
