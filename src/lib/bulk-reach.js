const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;

const OUTSIDE_REPORT = "plan steps or an older check, not problems in this report";

/** @param {{ issueId: string, teamProblem?: boolean, latestAction?: unknown, dueOn?: string }[]} issues the board's rows
 * @param {Set<string>} selected the ids of the rows picked
 * @returns {{ all: string[], team: string[], dated: string[], draftable: string[] }} the picked rows each bulk action
 *   works on: a status reaches them all; assigning, due dates and Ignore reach the report's own problems; clearing a
 *   due date reaches those with a date; a draft reaches rows with no draft yet
 */
export function bulkReach(issues, selected) {
  const picked = issues.filter((issue) => selected.has(issue.issueId));
  const team = picked.filter((issue) => issue.teamProblem);
  return {
    all: picked.map((issue) => issue.issueId),
    team: team.map((issue) => issue.issueId),
    dated: team.filter((issue) => issue.dueOn).map((issue) => issue.issueId),
    draftable: picked.filter((issue) => !issue.latestAction).map((issue) => issue.issueId)
  };
}

/** @param {{ all: string[], team: string[], draftable: string[] }} reach
 * @returns {string} why some bulk actions reach fewer rows than are picked, for the bar, or "" when they reach all
 */
export function bulkReachNote(reach) {
  const left = reach.all.length - reach.team.length;
  const notes = [];
  if (left) notes.push(`Assign, Due and Ignore skip ${plural(left, "fix", "fixes")}: ${OUTSIDE_REPORT}.`);
  if (!reach.draftable.length) notes.push(reach.all.length === 1 ? "It has a draft." : "They all have drafts.");
  return notes.join(" ");
}

const SKIP_REASONS = {
  assign: OUTSIDE_REPORT,
  due: OUTSIDE_REPORT,
  clearDue: OUTSIDE_REPORT,
  ignore: OUTSIDE_REPORT,
  unignore: "they weren’t ignored",
  status: "no longer on this report",
  draft: "already drafted"
};

/** @param {"assign" | "status" | "due" | "clearDue" | "ignore" | "unignore" | "draft"} action
 * @param {{ changed?: number, skipped?: number }} payload the server's counts
 * @returns {string} what the action did and, when some rows didn't take it, why
 */
export function bulkResultMessage(action, payload) {
  const changed = Number(payload.changed || 0);
  const skipped = Number(payload.skipped || 0);
  const done = {
    assign: `Assigned ${plural(changed, "problem")}.`,
    status: `Updated ${plural(changed, "problem")}.`,
    due: `Set the due date on ${plural(changed, "problem")}.`,
    clearDue: `Cleared the due date on ${plural(changed, "problem")}.`,
    ignore: `Ignored ${plural(changed, "problem")}. They drop out of future reports.`,
    unignore: `Put back ${plural(changed, "problem")}. Future reports list them again.`,
    draft: `Drafted ${plural(changed, "change")} for review.`
  }[action];
  return skipped ? `${done} ${plural(skipped, "fix", "fixes")} skipped: ${SKIP_REASONS[action]}.` : done;
}
