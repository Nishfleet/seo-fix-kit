import { issuePatternKey } from "./fix-patterns.js";

const SHOWN_PROBLEMS = 50;
const SHOWN_PAGES = 10;

/** @description Problems in a list of delta issues, one per check across pages, most pages first. Apart from
 * shared/report-delta.js so the report screen can use it without the rule registry.
 * @param {Array<{ title: string, severity: string, pageUrl: string, pageLabel: string }>} issues */
export function groupByProblem(issues = []) {
  const groups = new Map();
  for (const issue of issues) {
    const key = issuePatternKey(issue.title);
    let group = groups.get(key);
    if (!group) {
      group = {
        title: key,
        severity: issue.severity,
        pages: 0,
        shownPages: []
      };
      groups.set(key, group);
    }
    group.pages += 1;
    if (group.shownPages.length < SHOWN_PAGES) group.shownPages.push(issue.pageLabel || issue.pageUrl || "");
  }
  return [...groups.values()].sort((a, b) => b.pages - a.pages).slice(0, SHOWN_PROBLEMS);
}
