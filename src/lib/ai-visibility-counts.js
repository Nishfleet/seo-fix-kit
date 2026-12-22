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
