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
      teamProblem: collaborationByIssue.has(item.issueId),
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
      if (issue.status in counts) counts[issue.status] += 1;
      return counts;
    },
    { total: 0, in_progress: 0, drafted: 0, approved: 0, applied: 0, fixed: 0 }
  );
}

const PROPOSAL_DECIDES = new Set(["open", "drafted"]);

/** @param {string} queueStatus the repair queue's own status for a problem
 * @param {string} [approval] the proposed fix's approval for the same problem
 * @returns {string} the one status the board shows: recorded work or a hand-set status wins, and an approval or a
 *   dismissal speaks only for a problem nothing has happened to yet */
export function problemStatus(queueStatus = "open", approval = "") {
  const status = queueStatus || "open";
  if (!PROPOSAL_DECIDES.has(status)) return status;
  if (approval === "approved") return "approved";
  if (approval === "dismissed") return "ignored";
  return status;
}

const titleKey = (title) =>
  String(title || "")
    .trim()
    .toLowerCase();

/** @param {any[]} proposals
 * @returns {(issue: { issueId?: string, title?: string }) => any} the proposed fix for a queue row, matched on the
 *   problem's id, or on its title where the proposal came from the repair plan under its own id */
export function proposalLookup(proposals = []) {
  const byId = new Map();
  const byTitle = new Map();
  for (const proposal of proposals || []) {
    if (proposal.issueId && !byId.has(proposal.issueId)) byId.set(proposal.issueId, proposal);
    const key = titleKey(proposal.issueTitle);
    if (key && !byTitle.has(key)) byTitle.set(key, proposal);
  }
  return (issue) => byId.get(issue.issueId) || byTitle.get(titleKey(issue.title));
}

/** @param {any[]} issues queue rows
 * @param {any[]} proposals proposed fixes for the same report
 * @returns {any[]} the rows with `status` as the one status the board shows and `queueStatus` as the queue's own */
export function withProblemStatus(issues = [], proposals = []) {
  if (!proposals?.length) return issues;
  const proposalOf = proposalLookup(proposals);
  return issues.map((issue) => {
    const status = problemStatus(issue.status, proposalOf(issue)?.approvalStatus);
    return status === issue.status ? issue : { ...issue, status, queueStatus: issue.status };
  });
}

/** @param {any[]} proposals
 * @param {any[]} issues queue rows, with or without their problem status
 * @returns {Map<string, string>} each proposal's id and the status of its problem, the same one its queue row shows */
export function proposalStatuses(proposals = [], issues = []) {
  const rows = withProblemStatus(issues, proposals);
  const byId = new Map(rows.map((issue) => [issue.issueId, issue]));
  const byTitle = new Map(rows.map((issue) => [titleKey(issue.title), issue]));
  return new Map(
    (proposals || []).map((proposal) => {
      const row = byId.get(proposal.issueId) || byTitle.get(titleKey(proposal.issueTitle));
      return [proposal.id, row ? row.status : problemStatus("open", proposal.approvalStatus)];
    })
  );
}

/** @param {string} status the problem's status
 * @returns {{ approve: boolean, dismiss: boolean }} which decisions still mean something for a proposed fix */
export function proposalChoices(status = "open") {
  return {
    approve: !["approved", "applied", "fixed"].includes(status),
    dismiss: !["ignored", "applied", "fixed"].includes(status)
  };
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

/** @param {{ all: boolean, hosts: string[] }} value @returns {string[]} the sites to send, none meaning every site */
export const hostsPayload = (value) => (value.all ? [] : value.hosts);
