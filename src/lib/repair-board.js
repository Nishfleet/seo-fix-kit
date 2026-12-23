import { issuePatternKey } from "../../shared/fix-patterns.js";
import { sortByDueOn } from "../../shared/team-access.js";

const siteHost = (url) => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
};

export function sameSiteIssues(issues = [], reportUrl = "") {
  const host = siteHost(reportUrl);
  if (!host) return issues;
  return issues.filter((issue) => {
    const own = siteHost(issue.pageUrl || "");
    return !own || own === host;
  });
}

export function reportProblemCounts(findings = []) {
  const open = (Array.isArray(findings) ? findings : []).filter((finding) => finding && finding.severity !== "good");
  return { problems: new Set(open.map((finding) => issuePatternKey(finding.title))).size, pageFixes: open.length };
}

export function mergeRepairQueueWithCollaboration(queueItems = [], collaborationIssues = []) {
  const collaborationByIssue = new Map(collaborationIssues.map((issue) => [issue.issueId, issue]));
  return queueItems.map((item) => {
    const collaboration = collaborationByIssue.get(item.issueId) || {};
    return {
      ...item,
      assigneeEmail: collaboration.assigneeEmail || "",
      dueOn: collaboration.dueOn || "",
      note: collaboration.note || "",
      collaborationStatus: collaboration.status || "",
      collaborationUpdatedAt: collaboration.updatedAt || "",
      collaborationUpdatedByEmail: collaboration.updatedByEmail || "",
      proposedChange: item.latestAction?.proposedChange || ""
    };
  });
}

export function repairBoardCounts(issues = []) {
  return issues.reduce(
    (counts, issue) => {
      counts.total += 1;
      if (issue.status === "drafted") counts.drafted += 1;
      if (issue.status === "approved") counts.approved += 1;
      if (issue.status === "fixed") counts.fixed += 1;
      return counts;
    },
    { total: 0, drafted: 0, approved: 0, fixed: 0 }
  );
}

export function collaborationStatusForQueueStatus(status) {
  if (status === "fixed") return "fixed";
  if (status === "ignored") return "ignored";
  if (["drafted", "approved", "applied", "in_progress"].includes(status)) return "in_progress";
  return "open";
}

export function manualRepairQueueStatus(status) {
  return ["open", "in_progress", "ignored"].includes(status) ? status : "";
}

export function actionTypeForMode(mode) {
  const types = { cms_draft: "cms_draft", fix_pack: "fix_pack_handoff", github_pr: "github_pr_draft" };
  return types[mode] || "draft_fix";
}

export function boardIssues(issues = [], { status = "active", assignee = "", me = "" } = {}) {
  const byStatus =
    status === "all"
      ? issues
      : status === "active"
        ? issues.filter((issue) => !["fixed", "ignored"].includes(issue.status))
        : issues.filter((issue) => issue.status === status);
  if (!assignee) return byStatus;
  const who = (issue) => String(issue.assigneeEmail || "").toLowerCase();
  if (assignee === "unassigned") return byStatus.filter((issue) => !who(issue));
  const target = assignee === "me" ? String(me || "").toLowerCase() : assignee;
  return target ? byStatus.filter((issue) => who(issue) === target) : [];
}

export function myFixes(issues = [], email = "") {
  if (!email) return [];
  return sortByDueOn(
    issues.filter((issue) => issue.assigneeEmail === email && !["fixed", "ignored"].includes(issue.status))
  );
}

export const localDay = (date = new Date()) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

export function dueText(dueOn, today = localDay()) {
  if (!dueOn) return "";
  if (dueOn === today) return "Due today";
  const label = new Date(`${dueOn}T00:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return dueOn < today ? `Overdue · ${label}` : `Due ${label}`;
}
