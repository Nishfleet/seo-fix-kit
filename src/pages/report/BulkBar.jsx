import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { BULK_LIMIT } from "../../../shared/bulk-limits.js";
import { cleanDueOn, dueOnBounds } from "../../../shared/team-access.js";
import { TRACKERS } from "../../../shared/trackers.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { bulkUpdateIssues, generateAiFixDrafts, loadTrackers, pushIssuesToTracker } from "../../lib/requests.js";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function resultMessage(action, payload) {
  const changed = Number(payload.changed || 0);
  const skipped = Number(payload.skipped || 0);
  const done = {
    assign: `Assigned ${plural(changed, "problem")}.`,
    status: `Updated ${plural(changed, "problem")}.`,
    due: `Set the due date on ${plural(changed, "problem")}.`,
    clearDue: `Cleared the due date on ${plural(changed, "problem")}.`,
    ignore: `Ignored ${plural(changed, "problem")}. They drop out of future reports.`,
    draft: `Drafted ${plural(changed, "change")} for review.`
  }[action];
  return skipped ? `${done} ${plural(skipped, "item")} didn’t apply.` : done;
}

/** @param {string} reportId @param {string[]} ids @param {Record<string, string | null>} change */
async function bulkInParts(reportId, ids, change) {
  const total = { changed: 0, skipped: 0 };
  for (let start = 0; start < ids.length; start += BULK_LIMIT) {
    const payload = await bulkUpdateIssues(reportId, { issueIds: ids.slice(start, start + BULK_LIMIT), ...change });
    total.changed += Number(payload.changed || 0);
    total.skipped += Number(payload.skipped || 0);
  }
  return total;
}

const RESTORABLE = new Set(["open", "in_progress", "ignored"]);

/** @param {{ issueId: string, status: string }[]} before @param {string} status
 * @returns {Map<string, string[]>} the problems to put back, by the status each had before */
function statusesToRestore(before, status) {
  const groups = new Map();
  for (const item of before) {
    if (item.status === status || !RESTORABLE.has(item.status)) continue;
    groups.set(item.status, [...(groups.get(item.status) || []), item.issueId]);
  }
  return groups;
}

/** @param {{ issueId: string, dueOn?: string }[]} before
 * @returns {Map<string, string[]>} the problems to give a date back to, by the date each had before */
function datesToRestore(before) {
  const groups = new Map();
  for (const item of before) {
    if (!item.dueOn || !cleanDueOn(item.dueOn).ok) continue;
    groups.set(item.dueOn, [...(groups.get(item.dueOn) || []), item.issueId]);
  }
  return groups;
}

export default function BulkBar({ reportId, selected, issues, members, onDone, onClear }) {
  const [busy, setBusy] = useState("");
  const [dueDraft, setDueDraft] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const dueRange = dueOnBounds();
  const trackers = useQuery({ queryKey: ["trackers"], queryFn: loadTrackers, staleTime: 60_000 });
  const connected = /** @type {{ trackers?: { provider: string }[] }} */ (trackers.data)?.trackers || [];
  const ids = [...selected];
  const pageUrls = [
    ...new Set(issues.filter((issue) => selected.has(issue.issueId) && issue.pageUrl).map((issue) => issue.pageUrl))
  ].slice(0, 40);

  async function run(key, work, message, undo = null) {
    setBusy(key);
    try {
      const payload = await work();
      await onDone(typeof message === "function" ? message(payload) : message, "success", undo);
    } catch (error) {
      await onDone(error.message || "That didn’t work. Try again.", "error");
    } finally {
      setBusy("");
    }
  }

  const bulk = (action, extra = {}) =>
    run(
      action,
      () => bulkInParts(reportId, ids, { action, ...extra }),
      (payload) => resultMessage(action, payload)
    );

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function setDue(event) {
    event.preventDefault();
    const due = dueDraft ? cleanDueOn(dueDraft) : { ok: false, error: "Pick a due date first." };
    if (!due.ok) {
      onDone(due.error, "error");
      return;
    }
    bulk("due", { dueOn: due.dueOn });
  }

  function changeStatus(status) {
    const before = issues
      .filter((issue) => selected.has(issue.issueId))
      .map((issue) => ({ issueId: issue.issueId, status: issue.queueStatus || issue.status }));
    const groups = statusesToRestore(before, status);
    const undo = async () => {
      try {
        let restored = 0;
        for (const [previous, groupIds] of groups) {
          restored += (await bulkInParts(reportId, groupIds, { action: "status", status: previous })).changed;
        }
        await onDone(`Put back the status on ${plural(restored, "problem")}.`, "success");
      } catch (error) {
        await onDone(error.message || "The status didn’t go back. Try again.", "error");
      }
    };
    run(
      "status",
      () => bulkInParts(reportId, ids, { action: "status", status }),
      (payload) => resultMessage("status", payload),
      groups.size ? undo : null
    );
  }

  function clearDue() {
    const groups = datesToRestore(issues.filter((issue) => selected.has(issue.issueId)));
    const undo = async () => {
      try {
        let restored = 0;
        for (const [dueOn, groupIds] of groups) {
          restored += (await bulkInParts(reportId, groupIds, { action: "due", dueOn })).changed;
        }
        await onDone(`Put back the due date on ${plural(restored, "problem")}.`, "success");
      } catch (error) {
        await onDone(error.message || "The due dates didn’t go back. Try again.", "error");
      }
    };
    run(
      "clearDue",
      () => bulkInParts(reportId, ids, { action: "due", dueOn: null }),
      (payload) => resultMessage("clearDue", payload),
      groups.size ? undo : null
    );
  }

  return (
    <div
      aria-label={`${plural(ids.length, "problem")} selected`}
      className="bulk-bar"
      data-open={toolsOpen ? "" : undefined}
      role="toolbar"
    >
      <strong className="bulk-bar-count">{ids.length} selected</strong>
      <button
        aria-expanded={toolsOpen}
        className="app-button-secondary bulk-bar-toggle"
        onClick={() => setToolsOpen((open) => !open)}
        type="button"
      >
        {toolsOpen ? "Hide actions" : "Actions"}
      </button>
      <label className="bulk-bar-field">
        <span>Assign</span>
        <select
          disabled={Boolean(busy)}
          onChange={(event) =>
            bulk("assign", { assigneeEmail: event.target.value === "none" ? "" : event.target.value })
          }
          value=""
        >
          <option disabled value="">
            Assign to…
          </option>
          <option value="none">Nobody</option>
          {members.map((member) => (
            <option key={member.id || member.email} value={member.email}>
              {member.name || member.email}
            </option>
          ))}
        </select>
      </label>
      <label className="bulk-bar-field">
        <span>Status</span>
        <select disabled={Boolean(busy)} onChange={(event) => changeStatus(event.target.value)} value="">
          <option disabled value="">
            Set status…
          </option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="ignored">Ignored</option>
        </select>
      </label>
      <form className="bulk-bar-due" noValidate onSubmit={setDue}>
        <label className="bulk-bar-field">
          <span>Due</span>
          <input
            aria-label="Due date"
            disabled={Boolean(busy)}
            max={dueRange.max}
            min={dueRange.min}
            onChange={(event) => setDueDraft(event.target.value)}
            type="date"
            value={dueDraft}
          />
        </label>
        <button className="app-button-secondary" disabled={Boolean(busy)} type="submit">
          {busy === "due" ? "Setting…" : "Set due"}
        </button>
        <button className="app-button-secondary" disabled={Boolean(busy)} onClick={clearDue} type="button">
          {busy === "clearDue" ? "Clearing…" : "Clear due date"}
        </button>
      </form>
      {connected.length > 0 && (
        <label className="bulk-bar-field">
          <span>Send to</span>
          <select
            disabled={Boolean(busy)}
            onChange={(event) => {
              const provider = event.target.value;
              const name = TRACKERS[provider]?.label || provider;
              run(
                "tracker",
                () => pushIssuesToTracker(reportId, provider, ids),
                (payload) =>
                  `Sent ${plural((payload.created || []).length, "problem")} to ${name}.${
                    payload.skipped ? " Problems already sent were skipped." : ""
                  }`
              );
            }}
            value=""
          >
            <option disabled value="">
              Send to…
            </option>
            {connected.map((tracker) => (
              <option key={tracker.provider} value={tracker.provider}>
                {TRACKERS[tracker.provider]?.label || tracker.provider}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="bulk-bar-actions">
        <button className="app-button-secondary" disabled={Boolean(busy)} onClick={() => bulk("draft")} type="button">
          {busy === "draft" ? "Drafting…" : "Draft changes"}
        </button>
        {pageUrls.length > 0 && (
          <button
            className="app-button-secondary"
            disabled={Boolean(busy)}
            onClick={() =>
              run(
                "ai",
                () => generateAiFixDrafts(reportId, pageUrls),
                (payload) =>
                  `AI wrote ${plural(Number(payload.written || 0), "draft")}. Review them in the AI fixes tab.`
              )
            }
            type="button"
          >
            {busy === "ai" ? "Writing…" : "Write AI fixes"}
          </button>
        )}
        <ConfirmButton
          className="app-button-secondary"
          confirmLabel={`Ignore ${plural(ids.length, "problem")}`}
          disabled={Boolean(busy)}
          label="Ignore"
          onConfirm={() => bulk("ignore")}
        />
        <button className="text-button" onClick={onClear} type="button">
          Clear
        </button>
      </div>
    </div>
  );
}
