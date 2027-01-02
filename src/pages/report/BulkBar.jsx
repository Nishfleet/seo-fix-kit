import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { BULK_LIMIT } from "../../../shared/bulk-limits.js";
import { cleanDueOn, dueOnBounds } from "../../../shared/team-access.js";
import { TRACKERS } from "../../../shared/trackers.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { MenuButton } from "../../components/MenuButton.jsx";
import { bulkReach, bulkReachNote, bulkResultMessage } from "../../lib/bulk-reach.js";
import { useMediaQuery } from "../../lib/media-query.js";
import { usePublishedHeight } from "../../lib/use-published-height.js";
import { bulkUpdateIssues, generateAiFixDrafts, loadTrackers, pushIssuesToTracker } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { useNewLook } from "../../lib/new-look.js";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const PHONE_LAYOUT = "(max-width: 720px)";
const NARROW_BESIDE_SIDEBAR = "(min-width: 901px) and (max-width: 1059px)";
const NO_DATES = "None of the picked problems has a due date.";

/** @param {string} reportId @param {string[]} ids @param {Record<string, string | null>} change
 * @returns {Promise<{ changed: number, skipped: number, ignored: string[] }>} the counts over every request, and the
 *   problems an Ignore newly ignored */
async function bulkInParts(reportId, ids, change) {
  const total = { changed: 0, skipped: 0, ignored: [] };
  for (let start = 0; start < ids.length; start += BULK_LIMIT) {
    const payload = await bulkUpdateIssues(reportId, { issueIds: ids.slice(start, start + BULK_LIMIT), ...change });
    total.changed += Number(payload.changed || 0);
    total.skipped += Number(payload.skipped || 0);
    total.ignored.push(...(payload.ignored || []));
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
  const [dueError, setDueError] = useState("");
  const [failure, setFailure] = useState("");
  const [toolsOpen, setToolsOpen] = useState(false);
  const phone = useMediaQuery(PHONE_LAYOUT);
  const newLook = useNewLook();
  const narrow = useMediaQuery(NARROW_BESIDE_SIDEBAR);
  const folds = phone || (newLook && narrow);
  const dueRef = useRef(/** @type {HTMLInputElement | null} */ (null));
  const barRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  usePublishedHeight(barRef, "--bulk-bar-h");
  const toggleRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const unfolded = folds && toolsOpen;
  useEffect(() => {
    if (!unfolded) return undefined;
    const close = () => {
      setToolsOpen(false);
      toggleRef.current?.focus({ preventScroll: true });
    };
    const inside = (target) => Boolean(barRef.current?.contains(/** @type {Node | null} */ (target)));
    const onKey = (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (event.target !== document.body && !inside(event.target)) return;
      event.preventDefault();
      close();
    };
    const onClick = (event) => {
      if (inside(event.target)) return;
      const focus = document.activeElement;
      if (!focus || focus === document.body || inside(focus)) close();
      else setToolsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick, true);
    };
  }, [unfolded]);
  const noteId = useId();
  const dueErrorId = useId();
  const noDatesId = useId();
  const dueRange = dueOnBounds();
  const trackers = useQuery({ queryKey: ["trackers"], queryFn: loadTrackers, staleTime: 60_000 });
  const connected = /** @type {{ trackers?: { provider: string }[] }} */ (trackers.data)?.trackers || [];
  const reach = bulkReach(issues, selected);
  const ids = reach.all;
  const teamCount = reach.team.length;
  const draftCount = reach.draftable.length;
  const reachNote = bulkReachNote(reach);
  const teamNote = teamCount < ids.length ? noteId : undefined;
  const pageUrls = [
    ...new Set(issues.filter((issue) => selected.has(issue.issueId) && issue.pageUrl).map((issue) => issue.pageUrl))
  ].slice(0, 40);
  const fewer = (count) => count < ids.length;

  /** @param {string} key @param {() => Promise<any>} work @param {string | ((payload: any) => string)} message
   * @param {(payload: any) => (() => Promise<void>) | null} [undoFor] */
  async function run(key, work, message, undoFor = () => null) {
    setBusy(key);
    setFailure("");
    try {
      const payload = await work();
      await onDone(typeof message === "function" ? message(payload) : message, "success", undoFor(payload));
    } catch (error) {
      setFailure(error.message || "That didn’t work. Try again.");
    } finally {
      setBusy("");
    }
  }

  /** @param {Parameters<typeof bulkResultMessage>[0]} action @param {Record<string, string | null>} [extra]
   * @param {string[]} [targets] @param {(payload: any) => (() => Promise<void>) | null} [undoFor] */
  const bulk = (action, extra = {}, targets = reach.team, undoFor = undefined) =>
    run(
      action,
      () => bulkInParts(reportId, targets, { action, ...extra }),
      (payload) => bulkResultMessage(action, payload),
      undoFor
    );

  /** @param {string} message what Undo did, with {count} for how many it put back
   * @param {() => Promise<number>} restore puts the problems back and says how many */
  const undoing = (message, restore) => async () => {
    try {
      const restored = await restore();
      await onDone(message.replace("{count}", plural(restored, "problem")), "success");
    } catch (error) {
      await onDone(error.message || "That didn’t go back. Try again.", "error");
    }
  };

  /** @param {import("react").FormEvent<HTMLFormElement>} event */
  function setDue(event) {
    event.preventDefault();
    const due = dueDraft ? cleanDueOn(dueDraft) : { ok: false, error: "Pick a due date first." };
    if (!due.ok) {
      setDueError(due.error);
      dueRef.current?.focus();
      return;
    }
    setDueError("");
    bulk("due", { dueOn: due.dueOn });
  }

  function changeStatus(status) {
    const before = issues
      .filter((issue) => selected.has(issue.issueId))
      .map((issue) => ({ issueId: issue.issueId, status: issue.queueStatus || issue.status }));
    const groups = statusesToRestore(before, status);
    const undo = undoing("Put back the status on {count}.", async () => {
      let restored = 0;
      for (const [previous, groupIds] of groups) {
        restored += (await bulkInParts(reportId, groupIds, { action: "status", status: previous })).changed;
      }
      return restored;
    });
    bulk("status", { status }, ids, () => (groups.size ? undo : null));
  }

  function clearDue() {
    const dated = new Set(reach.dated);
    const groups = datesToRestore(issues.filter((issue) => dated.has(issue.issueId)));
    const undo = undoing("Put back the due date on {count}.", async () => {
      let restored = 0;
      for (const [dueOn, groupIds] of groups) {
        restored += (await bulkInParts(reportId, groupIds, { action: "due", dueOn })).changed;
      }
      return restored;
    });
    run(
      "clearDue",
      () => bulkInParts(reportId, reach.dated, { action: "due", dueOn: null }),
      (payload) => bulkResultMessage("clearDue", payload),
      () => (groups.size ? undo : null)
    );
  }

  function ignore() {
    const team = new Set(reach.team);
    const groups = statusesToRestore(
      issues
        .filter((issue) => team.has(issue.issueId))
        .map((issue) => ({ issueId: issue.issueId, status: issue.queueStatus || issue.status })),
      "ignored"
    );
    bulk("ignore", {}, reach.team, (payload) =>
      payload.ignored.length || groups.size
        ? undoing("Put back {count}. Future reports list them again.", async () => {
            const unignored = payload.ignored.length
              ? (await bulkInParts(reportId, payload.ignored, { action: "unignore" })).changed
              : 0;
            let reopened = 0;
            for (const [previous, groupIds] of groups) {
              reopened += (await bulkInParts(reportId, groupIds, { action: "status", status: previous })).changed;
            }
            return Math.max(unignored, reopened);
          })
        : null
    );
  }

  const clearDueLabel =
    busy === "clearDue"
      ? "Clearing…"
      : fewer(reach.dated.length) && reach.dated.length
        ? `Clear ${plural(reach.dated.length, "due date")}`
        : "Clear due";
  const draftLabel =
    busy === "draft"
      ? "Drafting…"
      : fewer(draftCount) && draftCount
        ? `Draft ${draftCount === 1 ? "1 fix" : `${draftCount} fixes`}`
        : "Draft fixes";
  const ignoreLabel = fewer(teamCount) && teamCount ? `Ignore ${plural(teamCount, "problem")}` : "Ignore";
  const draft = () => bulk("draft", {}, reach.draftable);
  const writeAi = () =>
    run(
      "ai",
      () => generateAiFixDrafts(reportId, pageUrls),
      (payload) =>
        `AI wrote ${plural(Number(payload.written || 0), "draft")}. Review them under AI-written fixes, further down this board.`
    );
  /** @param {string} provider */
  const sendTo = (provider) => {
    const name = TRACKERS[provider]?.label || provider;
    run(
      "tracker",
      () => pushIssuesToTracker(reportId, provider, ids),
      (payload) =>
        `Sent ${plural((payload.created || []).length, "problem")} to ${name}.${
          payload.skipped ? " Problems already sent were skipped." : ""
        }`
    );
  };
  const noDates = !reach.dated.length;
  const moreItems = [
    {
      key: "clearDue",
      label: clearDueLabel,
      onSelect: clearDue,
      disabled: Boolean(busy) || noDates,
      hint: noDates ? NO_DATES : undefined
    },
    {
      key: "draft",
      label: draftLabel,
      onSelect: draft,
      disabled: Boolean(busy) || !draftCount,
      describedBy: draftCount ? undefined : noteId
    },
    ...(pageUrls.length > 0
      ? [
          {
            key: "ai",
            label: busy === "ai" ? "Writing…" : "Write AI fixes",
            onSelect: writeAi,
            disabled: Boolean(busy)
          }
        ]
      : []),
    ...connected.map((tracker) => ({
      key: `tracker-${tracker.provider}`,
      label: `Send to ${TRACKERS[tracker.provider]?.label || tracker.provider}`,
      onSelect: () => sendTo(tracker.provider),
      disabled: Boolean(busy)
    })),
    {
      key: "ignore",
      label: ignoreLabel,
      confirm: `Ignore ${plural(teamCount, "problem")}`,
      onSelect: ignore,
      disabled: Boolean(busy) || !teamCount,
      describedBy: teamNote
    }
  ];

  const clearButton = (
    <button ref={handOnFocus} className="text-button bulk-bar-clear" onClick={onClear} type="button">
      Clear
    </button>
  );

  return (
    <div
      aria-label={`${plural(ids.length, "problem")} selected`}
      className="bulk-bar"
      data-open={toolsOpen || !folds ? "" : undefined}
      ref={barRef}
      role="toolbar"
    >
      <div className="bulk-bar-row">
        <strong className="bulk-bar-count">
          {ids.length}
          <span className="bulk-bar-count-word"> selected</span>
        </strong>
        {folds && (
          <button
            aria-expanded={toolsOpen}
            className="app-button-secondary bulk-bar-toggle"
            onClick={() => setToolsOpen((open) => !open)}
            ref={toggleRef}
            type="button"
          >
            {toolsOpen ? "Hide actions" : "Actions"}
          </button>
        )}
        {phone && clearButton}
        <label className="bulk-bar-field">
          <span>Assign</span>
          <select
            aria-describedby={teamNote}
            onChange={(event) =>
              bulk("assign", { assigneeEmail: event.target.value === "none" ? "" : event.target.value })
            }
            value=""
            {...busyControl(Boolean(busy) || !teamCount)}
          >
            <option disabled value="">
              {fewer(teamCount) ? `Assign ${teamCount} to…` : "Assign to…"}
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
          <select onChange={(event) => changeStatus(event.target.value)} value="" {...busyControl(Boolean(busy))}>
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
              aria-describedby={[dueError ? dueErrorId : "", teamNote || ""].filter(Boolean).join(" ") || undefined}
              aria-invalid={dueError ? true : undefined}
              aria-label="Due date"
              max={dueRange.max}
              min={dueRange.min}
              onChange={(event) => {
                setDueDraft(event.target.value);
                if (dueError) setDueError("");
              }}
              ref={dueRef}
              type="date"
              value={dueDraft}
              {...busyControl(Boolean(busy) || !teamCount)}
            />
          </label>
          <BusyButton
            aria-describedby={teamNote}
            className="app-button-secondary"
            disabled={Boolean(busy) || !teamCount}
            type="submit"
          >
            {busy === "due" ? "Setting…" : fewer(teamCount) ? `Set due on ${teamCount}` : "Set due"}
          </BusyButton>
          {phone && (
            <BusyButton
              aria-describedby={noDates ? noDatesId : undefined}
              className="app-button-secondary"
              disabled={Boolean(busy) || noDates}
              onClick={clearDue}
              type="button"
            >
              {clearDueLabel}
            </BusyButton>
          )}
        </form>
        {phone && connected.length > 0 && (
          <label className="bulk-bar-field">
            <span>Send to</span>
            <select onChange={(event) => sendTo(event.target.value)} value="" {...busyControl(Boolean(busy))}>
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
          {phone ? (
            <>
              <BusyButton
                aria-describedby={draftCount ? undefined : noteId}
                className="app-button-secondary"
                disabled={Boolean(busy) || !draftCount}
                onClick={draft}
                type="button"
              >
                {draftLabel}
              </BusyButton>
              {pageUrls.length > 0 && (
                <BusyButton className="app-button-secondary" disabled={Boolean(busy)} onClick={writeAi} type="button">
                  {busy === "ai" ? "Writing…" : "Write AI fixes"}
                </BusyButton>
              )}
              <ConfirmButton
                className="app-button-secondary"
                confirmLabel={`Ignore ${plural(teamCount, "problem")}`}
                describedBy={teamNote}
                disabled={Boolean(busy) || !teamCount}
                label={ignoreLabel}
                onConfirm={ignore}
              />
            </>
          ) : (
            <MenuButton items={moreItems} label="More actions" />
          )}
          {!phone && clearButton}
        </div>
      </div>
      {(dueError || reachNote || failure || (phone && noDates)) && (
        <div className="bulk-bar-messages">
          {phone && noDates && (
            <p className="bulk-bar-note" id={noDatesId}>
              {NO_DATES}
            </p>
          )}
          {dueError && (
            <p className="connect-field-error bulk-bar-error" id={dueErrorId}>
              {dueError}
            </p>
          )}
          {(reachNote || failure) && (
            <p className="bulk-bar-note" id={noteId}>
              {failure && (
                <span className="connect-field-error" role="status">
                  {`${failure} `}
                </span>
              )}
              {reachNote}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
