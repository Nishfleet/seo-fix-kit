import { cleanQueueStatus } from "./repair-queue.js";
import { cleanText } from "./text.js";

export function selectFixPackRepair(items, body) {
  const activeItems = items.filter((item) => item.id && !["fixed", "ignored"].includes(cleanQueueStatus(item.status)));
  const requestedIssueId = cleanText(
    body.issueId || body.issue_id || body.selectedRepair?.issueId || body.selected_repair?.issue_id || "",
    160
  );
  const requestedQueueItemId = cleanText(
    body.queueItemId ||
      body.queue_item_id ||
      body.selectedRepair?.queueItemId ||
      body.selected_repair?.queue_item_id ||
      "",
    160
  );
  let selected = activeItems[0];
  if (requestedQueueItemId || requestedIssueId) {
    selected = activeItems.find(
      (item) =>
        (!requestedQueueItemId || item.id === requestedQueueItemId) &&
        (!requestedIssueId || item.issueId === requestedIssueId)
    );
    if (!selected) return { selectedRepair: null, conflict: true };
  }
  if (!selected) return { selectedRepair: null, conflict: false };
  return {
    selectedRepair: {
      queueItemId: selected.id,
      issueId: selected.issueId || "",
      title: cleanText(selected.title || "Proof-backed repair", 180),
      severity: selected.severity || "notice",
      status: selected.status || "open",
      actionMode: selected.actionMode || "self_serve",
      proof: cleanText(selected.proof || "", 500),
      acceptance: cleanText(selected.acceptance || "", 500),
      priority: Number(selected.priority || 0)
    },
    conflict: false
  };
}
