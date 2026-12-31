import { useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { useActionResult } from "../../lib/use-action-result.js";
import {
  repairActionImplementationPackAvailable,
  repairActionImplementationPackUrl,
  repairActionProofReceiptAvailable,
  repairActionProofReceiptUrl
} from "../../repair-action-requests.js";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { Metric } from "../../components/Metric.jsx";
import { StatusLabel } from "../../components/look/Look.jsx";
import { EmptyState } from "../../components/AppStates.jsx";
import { RowStatus } from "./RowStatus.jsx";
import { formatCount, formatDate, safeUrlLabel } from "../../lib/format.js";
import {
  repairStatusLabel,
  repairApprovalLabel,
  repairExecutionLabel,
  repairActionModeLabel,
  teamRoleLabel,
  teammateDetails
} from "../../lib/labels.js";
import {
  mergeRepairQueueWithCollaboration,
  repairBoardCounts,
  collaborationStatusForQueueStatus,
  manualRepairQueueStatus,
  actionTypeForMode,
  boardIssues,
  dueText,
  localDay,
  reportProblemCounts,
  sameSiteIssues,
  withProblemStatus
} from "../../lib/repair-board.js";
import { useNewLook } from "../../lib/new-look.js";
import { rememberReportShape, rememberedReportShape } from "../../lib/report-shape.js";
import { queryKeys } from "../../lib/queries.js";
import { useUrlFilters } from "../../lib/use-url-filters.js";
import { useFocusRequest, useFocusResult } from "../../lib/use-focus-result.js";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { SavedViews } from "./SavedViews.jsx";
import {
  loadReportCollaboration,
  saveReportCollaboration,
  saveRepairQueue,
  createRepairAction,
  updateRepairAction,
  createTeamMember,
  updateTeamMember,
  revokeTeamMember
} from "../../lib/requests.js";
import { rememberBoardShape, rememberedBoardShape, useRepairBoard } from "./repair-board-data.js";
import { TableExport } from "../../components/TableExport.jsx";
import { preloadableLazy } from "../../lib/preloadable-lazy.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { focusIfLost, focusRevealed, handOnFocus } from "../../lib/focus-revealed.js";

const NO_ITEMS = [];
const { Component: BulkBar, preload: preloadBulkBar } = preloadableLazy(() => import("./BulkBar.jsx"));
const IssueComments = lazy(() => import("./IssueComments.jsx"));
const NEW_MEMBER = { email: "", name: "", role: "editor", all: true, hosts: [] };
const BOARD_PAGE = 12;

/** @param {string} email @returns {string} what is wrong with an invite's email, or "" when it will do */
const inviteEmailError = (email) =>
  !email.trim()
    ? "Email is required."
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
      ? ""
      : "Enter a full email address, like name@example.com.";

const fixes = (count) => `${formatCount(count)} ${count === 1 ? "page fix" : "page fixes"}`;

/** @param {string} listKey */
function useShownRows(listKey) {
  const fresh = { key: listKey, count: BOARD_PAGE, focus: -1 };
  const [more, setMore] = useState(fresh);
  if (more.key !== listKey) setMore(fresh);
  const current = more.key === listKey ? more : fresh;
  const firstNew = useRef(/** @type {HTMLElement | null} */ (null));
  useFocusRequest(current.focus >= 0 && current, () => firstNew.current?.focus());
  const showMore = () => setMore({ key: listKey, count: current.count + BOARD_PAGE, focus: current.count });
  return { limit: current.count, focusRow: current.focus, firstNew, showMore };
}

function boardCountLine(shown, listed) {
  return shown < listed ? `Showing 1–${formatCount(shown)} of ${fixes(listed)}` : fixes(listed);
}

function titleWithoutPath(issue) {
  const path = issue.pageLabel || safeUrlLabel(issue.pageUrl);
  const title = String(issue.title || "");
  return path && title.endsWith(` on ${path}`) ? title.slice(0, -` on ${path}`.length) : title;
}

/** @param {{ rows: number, more: boolean }} props */
function QueueRowsLoading({ rows, more }) {
  return (
    <div aria-busy="true" className="issue-board-loading">
      <span className="visually-hidden" role="status">
        Loading repair queue…
      </span>
      {rows > 1 && (
        <span aria-hidden="true" className="issue-board-select-all rb-loading-text">
          <input disabled tabIndex={-1} type="checkbox" />
          Select all
        </span>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <div aria-hidden="true" className="issue-board-row issue-board-row-loading" key={index}>
          <input className="issue-board-check" disabled tabIndex={-1} type="checkbox" />
          <div className="issue-board-card">
            <div className="issue-board-summary">
              <span className="status-pill">Warning</span>
              <span className="issue-board-title">
                <h3>Loading this fix</h3>
                <small>/page</small>
              </span>
              <span className="issue-board-meta">
                <RowStatus status="open" />
              </span>
            </div>
          </div>
        </div>
      ))}
      {more && (
        <div aria-hidden="true" className="issue-board-show-more rb-loading-text">
          <p>{boardCountLine(rows, rows + 1)}</p>
          <button className="app-button-secondary" disabled tabIndex={-1} type="button">
            Show more
          </button>
        </div>
      )}
    </div>
  );
}

function ExportLoading() {
  return (
    <div aria-hidden="true" className="table-export-menu rb-loading-text">
      <details className="report-menu">
        <summary className="app-button-secondary table-export-summary" tabIndex={-1}>
          Export
        </summary>
      </details>
    </div>
  );
}

function SitesPicker({ id, sites, value, onChange }) {
  const pickedAll = value.all || !sites.length;
  function toggle(host) {
    const hosts = value.hosts.includes(host) ? value.hosts.filter((item) => item !== host) : [...value.hosts, host];
    onChange({ all: false, hosts });
  }
  return (
    <fieldset className="team-sites" aria-describedby={`${id}-hint`}>
      <legend>Sites</legend>
      <div className="team-sites-toggle" role="radiogroup" aria-label="Site access">
        <button
          aria-checked={pickedAll}
          className={pickedAll ? "active" : ""}
          onClick={() => onChange({ all: true, hosts: [] })}
          role="radio"
          type="button"
        >
          All sites
        </button>
        <BusyButton
          aria-checked={!pickedAll}
          className={pickedAll ? "" : "active"}
          disabled={!sites.length}
          onClick={() => onChange({ all: false, hosts: value.hosts })}
          role="radio"
          type="button"
        >
          Choose sites
        </BusyButton>
      </div>
      {!pickedAll && (
        <div className="team-sites-list">
          {sites.map((host) => (
            <label className="team-site-option" key={host}>
              <input checked={value.hosts.includes(host)} onChange={() => toggle(host)} type="checkbox" />
              <span>{host}</span>
            </label>
          ))}
        </div>
      )}
      <small className="team-sites-hint" id={`${id}-hint`}>
        {pickedAll ? (
          "Includes sites you add later."
        ) : value.hosts.length ? (
          <>Sees {value.hosts.length === 1 ? "1 site" : <>{value.hosts.length} sites</>} only.</>
        ) : (
          "Pick at least one site."
        )}
      </small>
    </fieldset>
  );
}

const sitesSummary = (hosts = []) =>
  !hosts.length ? "All sites" : hosts.length === 1 ? hosts[0] : `${hosts.length} sites`;

const hostsPayload = (value) => (value.all ? [] : value.hosts);

export function TeamRepairBoard({ report }) {
  const queryClient = useQueryClient();
  const boardKey = queryKeys.repairBoard(report.id);
  const board = useRepairBoard(report.id);
  const members = board.data?.members || NO_ITEMS;
  const team = board.data?.team || NO_ITEMS;
  const sites = board.data?.sites || NO_ITEMS;
  const seatLimit = board.data?.seatLimit ?? null;
  const overLimit = team.filter((member) => member.overLimit).length;
  const loadedIssues = board.data?.issues || NO_ITEMS;
  const issues = useMemo(
    () => withProblemStatus(sameSiteIssues(loadedIssues, report.url), report.repairProposals),
    [loadedIssues, report.url, report.repairProposals]
  );
  const reportCounts = useMemo(() => reportProblemCounts(report.findings), [report.findings]);
  const newLook = useNewLook();
  const today = board.data?.today || localDay();
  const [draftMember, setDraftMember] = useState(NEW_MEMBER);
  const [boardFilters, setBoardFilters] = useUrlFilters("repair");
  const statusFilter = boardFilters.board;
  const setStatusFilter = (board) => setBoardFilters({ board });
  const session = /** @type {{ userEmail?: string, ownerEmail?: string } | undefined} */ (
    queryClient.getQueryData(queryKeys.session)
  );
  const myEmail = String(session?.userEmail || session?.ownerEmail || "").toLowerCase();
  const [lastEdited, setLastEdited] = useState("");
  const [editing, setEditing] = useState(
    /** @type {{ id: string, role: string, all: boolean, hosts: string[] } | null} */ (null)
  );
  const [savingIssueId, setSavingIssueId] = useState("");
  const [actingIssueId, setActingIssueId] = useState("");
  const [actionStatus, actionMessage, showResult] = useActionResult(newLook);
  const [selected, setSelected] = useState(() => new Set());
  const [selectionCleared, setSelectionCleared] = useState(0);
  const selectionList = useRef(/** @type {HTMLDivElement | null} */ (null));
  const selectionHome = useFocusResult(selectionCleared, selectionList);
  const [inviting, setInviting] = useState(false);
  const [emailError, setEmailError] = useState("");
  const closeInvite = useCallback(() => {
    setInviting(false);
    setEmailError("");
    setDraftMember(NEW_MEMBER);
  }, []);
  const {
    openerProps: inviteOpener,
    field: emailRef,
    region: inviteForm
  } = useInPlaceForm(
    inviting,
    useCallback((/** @type {boolean} */ open) => (open ? setInviting(true) : closeInvite()), [closeInvite])
  );
  const metricValue = (count) => (newLook && board.isPending ? "–" : count);
  const status =
    actionStatus !== "idle"
      ? actionStatus
      : board.isLoading
        ? "loading"
        : board.isError
          ? "error"
          : board.isSuccess
            ? "success"
            : "idle";
  const message =
    actionMessage ||
    (board.isLoading
      ? newLook
        ? ""
        : "Loading repair queue…"
      : board.isError
        ? board.error?.message || "The repair queue didn’t load. Reload the page to try again."
        : "");

  function setIssues(update) {
    queryClient.setQueryData(
      boardKey,
      (/** @type {{ members: any[], issues: any[] }} */ current = { members: [], issues: [] }) => ({
        ...current,
        issues: typeof update === "function" ? update(current.issues) : update
      })
    );
  }

  const boardCounts = useMemo(() => repairBoardCounts(issues), [issues]);
  const [wasMoving] = useState(() => rememberedReportShape(report.id).moving);
  const nothingMoving =
    newLook &&
    (board.isPending
      ? !wasMoving
      : ["in_progress", "drafted", "approved", "applied", "fixed"].every((key) => boardCounts[key] === 0));
  useEffect(() => {
    if (newLook && board.isSuccess) rememberReportShape(report.id, { moving: !nothingMoving });
  }, [newLook, board.isSuccess, nothingMoving, report.id]);
  const assigneeFilter = boardFilters.assignee;
  const visibleIssues = useMemo(
    () => boardIssues(issues, { status: statusFilter, assignee: assigneeFilter, me: myEmail }),
    [issues, statusFilter, assigneeFilter, myEmail]
  );

  const listKey = `${statusFilter}|${assigneeFilter}`;
  const rowsShown = useShownRows(listKey);
  const lastShape = useMemo(() => rememberedBoardShape(report.id, listKey), [report.id, listKey]);
  const loadingRows = lastShape ? lastShape.rows : Math.min(BOARD_PAGE, reportCounts.pageFixes);
  const loadingMore = lastShape ? lastShape.more : reportCounts.pageFixes > BOARD_PAGE;
  const listedCount = board.isSuccess ? visibleIssues.length : -1;
  useEffect(() => {
    if (listedCount >= 0)
      rememberBoardShape(report.id, listKey, {
        rows: Math.min(BOARD_PAGE, listedCount),
        more: listedCount > BOARD_PAGE
      });
  }, [report.id, listKey, listedCount]);
  const shownIssues = visibleIssues.slice(0, newLook ? rowsShown.limit : BOARD_PAGE);
  const moreCount = Math.min(BOARD_PAGE, visibleIssues.length - shownIssues.length);
  const [selectedFor, setSelectedFor] = useState(listKey);
  if (selectedFor !== listKey) {
    setSelectedFor(listKey);
    setSelected(new Set());
  }
  const shownSelected = shownIssues.filter((issue) => selected.has(issue.issueId)).length;
  const listedSelected = visibleIssues.filter((issue) => selected.has(issue.issueId)).length;
  const allShownSelected = shownSelected > 0 && shownSelected === shownIssues.length;
  const moreToSelect = allShownSelected && visibleIssues.length > shownIssues.length;
  const allListedSelected = listedSelected > 0 && listedSelected === visibleIssues.length;
  const countLine = boardCountLine(shownIssues.length, visibleIssues.length);
  const hasRows = shownIssues.length > 0;
  useEffect(() => {
    if (hasRows) preloadBulkBar().catch(() => {});
  }, [hasRows]);

  function toggleSelected(issueId) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(issueId)) next.delete(issueId);
      else next.add(issueId);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allShownSelected ? new Set() : new Set(shownIssues.map((issue) => issue.issueId)));
  }

  function selectEveryListed() {
    setSelected(new Set(visibleIssues.map((issue) => issue.issueId)));
  }

  function clearSelection() {
    setSelected(new Set());
    setSelectionCleared((count) => count + 1);
  }

  async function onBulkDone(nextMessage, tone, undo = null) {
    if (tone === "success") {
      clearSelection();
      await reloadBoard(nextMessage, undo);
    } else {
      showResult("error", nextMessage);
    }
  }

  function updateIssue(issueId, patch) {
    const nextPatch = { ...patch };
    if (patch.status && !["fixed", "regressed"].includes(patch.status)) nextPatch.rerunStatus = "not_run";
    setIssues((current) => current.map((issue) => (issue.issueId === issueId ? { ...issue, ...nextPatch } : issue)));
  }

  async function reloadBoard(nextMessage = "Repair board updated.", undo = null) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: boardKey, exact: true }),
      queryClient.invalidateQueries({ queryKey: queryKeys.repairQueue(report.id), exact: true })
    ]);
    showResult("success", nextMessage, { undo });
  }

  async function onMemberCreate(event) {
    event.preventDefault();
    const invalidEmail = newLook && inviteEmailError(draftMember.email);
    if (invalidEmail) {
      setEmailError(invalidEmail);
      emailRef.current?.focus();
      return;
    }
    showResult("loading", "Adding teammate…");
    try {
      const { all, hosts, ...member } = draftMember;
      await createTeamMember({ ...member, hosts: hostsPayload({ all, hosts }) });
      setDraftMember(NEW_MEMBER);
      await reloadBoard(newLook ? "Invite sent." : "Teammate added.");
      closeInvite();
    } catch (error) {
      showResult("error", error.message || "The teammate wasn’t added. Check the email and try again.");
    }
  }

  function startEdit(member) {
    setLastEdited(member.id);
    setEditing({ id: member.id, role: member.role, all: !member.hosts?.length, hosts: member.hosts || [] });
  }

  async function onMemberUpdate(event) {
    event.preventDefault();
    if (!editing) return;
    showResult("loading", "Saving teammate…");
    try {
      await updateTeamMember(editing.id, { role: editing.role, hosts: hostsPayload(editing) });
      setEditing(null);
      await reloadBoard("Teammate updated.");
    } catch (error) {
      showResult("error", error.message || "The teammate wasn’t updated. Try again.");
    }
  }

  async function onMemberRevoke(id) {
    showResult("loading", "Removing teammate…");
    try {
      await revokeTeamMember(id);
      await reloadBoard("Teammate removed.");
    } catch (error) {
      showResult("error", error.message || "The teammate wasn’t removed. Try again.");
    }
  }

  async function onIssueSave(issue) {
    setSavingIssueId(issue.issueId);
    showResult("loading", "Saving…");
    try {
      const queueItem = { issueId: issue.issueId, actionMode: issue.actionMode };
      if (manualRepairQueueStatus(issue.status)) {
        queueItem.status = issue.status;
        queueItem.rerunStatus = "not_run";
        queueItem.lastRerunReportId = "";
      }
      const writes = [saveRepairQueue(report.id, { items: [queueItem] })];
      if (issue.sourceKind !== "repair_plan") {
        writes.push(
          saveReportCollaboration(report.id, {
            items: [
              {
                issueId: issue.issueId,
                status: collaborationStatusForQueueStatus(issue.status),
                assigneeEmail: issue.assigneeEmail,
                dueOn: issue.dueOn || "",
                note: issue.note
              }
            ]
          })
        );
      }
      await Promise.all(writes);
      await reloadBoard("Saved.");
    } catch (error) {
      showResult("error", error.message || "That fix didn’t save. Try again.");
    } finally {
      setSavingIssueId("");
    }
  }

  async function applyActionResult(payload, reloadMessage) {
    if (payload.queue?.items) {
      const collaborationPayload = await loadReportCollaboration(report.id);
      setIssues(mergeRepairQueueWithCollaboration(payload.queue.items, collaborationPayload.issues || []));
      queryClient.invalidateQueries({ queryKey: queryKeys.repairQueue(report.id), exact: true });
    } else {
      await reloadBoard(reloadMessage);
    }
  }

  async function onActionDraft(issue) {
    setActingIssueId(issue.issueId);
    showResult("loading", "Drafting a change…");
    try {
      const payload = await createRepairAction(report.id, {
        issueId: issue.issueId,
        actionMode: issue.actionMode || "self_serve",
        actionType: actionTypeForMode(issue.actionMode),
        proposedChange: issue.proposedChange || ""
      });
      await applyActionResult(payload, "Draft saved.");
      showResult("success", "Draft saved for review.");
    } catch (error) {
      showResult("error", error.message || "The draft wasn’t created. Try again.");
    } finally {
      setActingIssueId("");
    }
  }

  async function onActionUpdate(issue, patch, { pendingMessage, successMessage }) {
    if (!issue.latestAction?.id) return;
    setActingIssueId(issue.issueId);
    showResult("loading", pendingMessage);
    try {
      const payload = await updateRepairAction(report.id, issue.latestAction.id, patch);
      await applyActionResult(payload, "Draft updated.");
      showResult("success", successMessage);
    } catch (error) {
      showResult("error", error.message || "The draft wasn’t updated. Try again.");
    } finally {
      setActingIssueId("");
    }
  }

  async function onActionRerun(issue, rerunState) {
    const rerunReportId = issue.lastRerunReportId || issue.rerunReportId || "";
    if (!rerunReportId) {
      showResult("error", "Paste the rerun report ID first.");
      return;
    }
    await onActionUpdate(
      issue,
      { rerunState, rerunReportId },
      {
        pendingMessage: "Saving rerun result…",
        successMessage: rerunState === "fixed" ? "Marked fixed. The rerun confirms it." : "Rerun result saved."
      }
    );
  }

  const exportControl = (
    <TableExport
      filename="repair-board"
      label="repair board"
      rows={[
        ["Severity", "Problem", "Page", "Status", "Assignee", "Fix", "Evidence"],
        ...visibleIssues.map((issue) => [
          issue.severity,
          issue.title,
          issue.pageUrl || issue.pageLabel,
          repairStatusLabel(issue.status),
          issue.assigneeEmail,
          issue.fix,
          issue.proof
        ])
      ]}
    />
  );

  const teamCard = (
    <div className="team-member-card">
      {newLook && (
        <div className="client-report-card-head">
          <strong>Teammates</strong>
          {!inviting && (
            <button {...inviteOpener} className="app-button-secondary" onClick={() => setInviting(true)} type="button">
              Invite
            </button>
          )}
        </div>
      )}
      {(!newLook || inviting) && (
        <form className="team-member-form" noValidate={newLook} onSubmit={onMemberCreate} ref={inviteForm}>
          {!newLook && (
            <div className="client-report-card-head">
              <strong>Teammates</strong>
              <BusyButton
                disabled={status === "loading" || (!draftMember.all && !draftMember.hosts.length)}
                type="submit"
              >
                Add
              </BusyButton>
            </div>
          )}
          <label htmlFor="team-email">Email</label>
          <input
            aria-describedby={emailError ? "team-email-error" : undefined}
            aria-invalid={emailError ? true : undefined}
            id="team-email"
            inputMode="email"
            onChange={(event) => {
              setDraftMember((current) => ({ ...current, email: event.target.value }));
              if (emailError && !inviteEmailError(event.target.value)) setEmailError("");
            }}
            placeholder="teammate@example.com"
            ref={emailRef}
            required
            type="email"
            value={draftMember.email}
          />
          {emailError && (
            <p className="connect-field-error" id="team-email-error">
              {emailError}
            </p>
          )}
          <label htmlFor="team-name">Name</label>
          <input
            id="team-name"
            onChange={(event) => setDraftMember((current) => ({ ...current, name: event.target.value }))}
            placeholder="Optional"
            value={draftMember.name}
          />
          <label htmlFor="team-role">Role</label>
          <select
            id="team-role"
            onChange={(event) => setDraftMember((current) => ({ ...current, role: event.target.value }))}
            value={draftMember.role}
          >
            <option value="editor">Editor</option>
            <option value="viewer">Viewer</option>
            <option value="admin">Admin</option>
          </select>
          <SitesPicker
            id="team-new-sites"
            onChange={(next) => setDraftMember((current) => ({ ...current, ...next }))}
            sites={sites}
            value={draftMember}
          />
          {newLook && (
            <div className="team-member-edit-actions">
              <button className="text-button" onClick={() => closeInvite()} type="button">
                Cancel
              </button>
              <BusyButton
                className="action-link paid-action"
                disabled={status === "loading" || (!draftMember.all && !draftMember.hosts.length)}
                type="submit"
              >
                Send invite
              </BusyButton>
            </div>
          )}
        </form>
      )}

      <div className="team-member-list">
        {overLimit > 0 && (
          <p className="team-seat-notice" role="status">
            <strong>
              {overLimit === 1 ? "1 teammate is" : `${overLimit} teammates are`} over your plan’s seat limit
            </strong>
            <span>
              {seatLimit
                ? `Your plan includes ${seatLimit === 1 ? "1 seat" : `${seatLimit} seats`}, so only the first ${seatLimit === 1 ? "teammate you added" : `${seatLimit} teammates you added`} can sign in. Remove someone to give their seat to another teammate, or upgrade for more seats.`
                : "Your plan doesn’t include teammates, so nobody can sign in to this workspace. Upgrade to bring them back."}
            </span>
          </p>
        )}
        {team.map((member) =>
          editing?.id === member.id ? (
            <form className="team-member-row team-member-edit" key={member.id} onSubmit={onMemberUpdate}>
              <strong>{member.name || member.email}</strong>
              <label htmlFor={`team-role-${member.id}`}>Role</label>
              <select
                id={`team-role-${member.id}`}
                ref={focusRevealed}
                onChange={(event) => setEditing((current) => current && { ...current, role: event.target.value })}
                value={editing.role}
              >
                <option value="editor">Editor</option>
                <option value="viewer">Viewer</option>
                <option value="admin">Admin</option>
              </select>
              <SitesPicker
                id={`team-sites-${member.id}`}
                onChange={(next) => setEditing((current) => current && { ...current, ...next })}
                sites={sites}
                value={editing}
              />
              <div className="team-member-edit-actions">
                <button className="text-button" onClick={() => setEditing(null)} type="button">
                  Cancel
                </button>
                <BusyButton
                  className="action-link paid-action"
                  disabled={status === "loading" || (!editing.all && !editing.hosts.length)}
                  type="submit"
                >
                  Save
                </BusyButton>
              </div>
            </form>
          ) : (
            <div
              ref={handOnFocus}
              className={member.overLimit ? "team-member-row is-over-limit" : "team-member-row"}
              key={member.id}
            >
              <div>
                <strong>
                  {member.name || member.email}
                  {member.overLimit && <em className="team-seat-tag">No seat</em>}
                  {member.status === "invited" && <em className="team-seat-tag">Invited, not joined yet</em>}
                </strong>
                <span>{teammateDetails(member, teamRoleLabel(member.role), sitesSummary(member.hosts))}</span>
              </div>
              <span className="team-member-actions">
                <BusyButton
                  className="text-button"
                  disabled={status === "loading"}
                  onClick={() => startEdit(member)}
                  ref={member.id === lastEdited ? focusIfLost : undefined}
                  type="button"
                >
                  Edit
                </BusyButton>
                <BusyButton
                  className="text-button"
                  disabled={status === "loading"}
                  onClick={() => onMemberRevoke(member.id)}
                  type="button"
                >
                  Remove
                </BusyButton>
              </span>
            </div>
          )
        )}
        {!team.length &&
          (newLook ? (
            <div aria-hidden={board.isPending || undefined} className={board.isPending ? "rb-loading-text" : undefined}>
              <EmptyState art="team" icon="people">
                No teammates yet. Invite one to assign problems.
              </EmptyState>
            </div>
          ) : (
            <p
              aria-hidden={board.isPending || undefined}
              className={board.isPending ? "quiet-note rb-loading-text" : "quiet-note"}
              data-tone="empty"
            >
              No teammates yet. Add one to assign problems.
            </p>
          ))}
      </div>
    </div>
  );

  return (
    <section className="team-repair-panel">
      <div className="section-heading queue-heading">
        <div>
          {!newLook && (
            <>
              <p className="beta-eyebrow">Repair queue</p>
              <h2>Assign, draft and track each fix</h2>
            </>
          )}
          <StatusMessage tone={status}>{message}</StatusMessage>
        </div>
        <div className="repair-filters">
          <label className="repair-filter">
            Assigned to
            <select onChange={(event) => setBoardFilters({ assignee: event.target.value })} value={assigneeFilter}>
              <option value="">Anyone</option>
              <option value="me">Me</option>
              <option value="unassigned">No one</option>
              {members.map((member) => (
                <option key={member.id} value={member.email.toLowerCase()}>
                  {member.name || member.email}
                </option>
              ))}
            </select>
          </label>
          <label className="repair-filter">
            View
            <select onChange={(event) => setStatusFilter(event.target.value)} value={statusFilter}>
              <option value="active">Active</option>
              <option value="all">All</option>
              <option value="drafted">Drafted</option>
              <option value="approved">Approved</option>
              <option value="applied">Applied</option>
              <option value="fixed">Fixed</option>
              <option value="ignored">Ignored</option>
              <option value="regressed">Regressed</option>
            </select>
          </label>
          <div className="repair-filter-actions">
            <SavedViews filters={boardFilters} onApply={setBoardFilters} scope="repair" />
            {newLook && (board.isPending ? <ExportLoading /> : exportControl)}
          </div>
        </div>
      </div>

      <div className="team-board-summary" data-empty={nothingMoving || undefined}>
        {nothingMoving && (
          <p
            aria-hidden={board.isPending || undefined}
            className="team-board-zero"
            data-loading={board.isPending || undefined}
          >
            <StatusLabel>Nothing in progress yet</StatusLabel>
            <span>Approve a fix below to start the counts.</span>
          </p>
        )}
        {!newLook && (
          <Metric
            label={reportCounts.problems === 1 ? "Problem" : "Problems"}
            value={formatCount(reportCounts.problems)}
          />
        )}
        {newLook && <Metric label="In progress" tone="warning" value={metricValue(boardCounts.in_progress)} />}
        <Metric label="Drafted" tone={newLook ? "warning" : undefined} value={metricValue(boardCounts.drafted)} />
        <Metric label="Approved" tone={newLook ? "warning" : undefined} value={metricValue(boardCounts.approved)} />
        {newLook && <Metric label="Applied" tone="good" value={metricValue(boardCounts.applied)} />}
        <Metric label="Fixed" tone="good" value={metricValue(boardCounts.fixed)} />
      </div>
      {!newLook && reportCounts.pageFixes > 0 && (
        <p className="quiet-note team-board-count">
          {`${formatCount(reportCounts.pageFixes)} ${reportCounts.pageFixes === 1 ? "page fix" : "page fixes"}: one row for each problem on each page.`}
          {boardCounts.total < reportCounts.pageFixes
            ? ` The board holds ${formatCount(boardCounts.total)} of them.`
            : ""}
        </p>
      )}

      <div className="team-collab-grid">
        {!newLook && teamCard}
        <div className="issue-board-column">
          {!newLook && exportControl}
          <h2 className="visually-hidden">Page fixes</h2>
          {newLook && (
            <p
              aria-live="polite"
              className={
                (board.isPending ? loadingRows > 0 : visibleIssues.length > 0) ? "team-board-count" : "visually-hidden"
              }
            >
              {board.isPending
                ? loadingRows > 0 && (
                    <span aria-hidden="true" className="rb-loading-text">
                      {boardCountLine(loadingRows, loadingRows)}
                    </span>
                  )
                : visibleIssues.length > 0
                  ? countLine
                  : "No page fixes match"}
            </p>
          )}
          <div className="issue-board-list" ref={selectionList}>
            {shownIssues.length > 1 && (
              <div className="issue-board-select-all">
                <label>
                  <input
                    checked={allShownSelected}
                    onChange={toggleAll}
                    ref={(node) => {
                      selectionHome.current = node;
                      if (node) node.indeterminate = shownSelected > 0 && !allShownSelected;
                    }}
                    type="checkbox"
                  />
                  <span aria-live="polite">
                    {!listedSelected
                      ? "Select all"
                      : allListedSelected && visibleIssues.length > 1
                        ? `All ${formatCount(listedSelected)} selected`
                        : `${formatCount(listedSelected)} selected`}
                  </span>
                </label>
                {moreToSelect && (
                  <button
                    className="text-button"
                    onClick={allListedSelected ? clearSelection : selectEveryListed}
                    type="button"
                  >
                    {allListedSelected ? "Clear selection" : `Select all ${formatCount(visibleIssues.length)}`}
                  </button>
                )}
              </div>
            )}
            {shownIssues.map((issue, index) => (
              <div
                className={`issue-board-row${selected.has(issue.issueId) ? " selected" : ""}`}
                data-shortcut-scope=""
                key={issue.issueId}
              >
                <label className="issue-board-tick">
                  <input
                    aria-label={`Select ${issue.title}`}
                    checked={selected.has(issue.issueId)}
                    className="issue-board-check"
                    data-shortcut-key="x"
                    onChange={() => toggleSelected(issue.issueId)}
                    ref={shownIssues.length === 1 ? selectionHome : undefined}
                    type="checkbox"
                  />
                </label>
                <details className={`issue-board-card ${issue.status}`} data-shortcut-row="">
                  <summary
                    className="issue-board-summary"
                    ref={index === rowsShown.focusRow ? rowsShown.firstNew : undefined}
                  >
                    <span className={`status-pill ${issue.severity}`}>{issue.severity}</span>
                    <span className="issue-board-title">
                      <h3>{newLook ? titleWithoutPath(issue) : issue.title}</h3>
                      <small>{issue.pageLabel || safeUrlLabel(issue.pageUrl)}</small>
                    </span>
                    <span className="issue-board-meta">
                      {issue.dueOn && !["fixed", "ignored"].includes(issue.status) && (
                        <span
                          className={`due-chip ${issue.dueOn < today ? "overdue" : issue.dueOn === today ? "today" : ""}`}
                        >
                          {dueText(issue.dueOn, today)}
                        </span>
                      )}
                      {issue.assigneeEmail && (
                        <small>
                          {members.find((member) => member.email === issue.assigneeEmail)?.name || issue.assigneeEmail}
                        </small>
                      )}
                      {newLook ? (
                        <RowStatus status={issue.status} />
                      ) : (
                        <span className={`status-pill ${issue.status}`}>{repairStatusLabel(issue.status)}</span>
                      )}
                    </span>
                  </summary>
                  <div className="issue-board-body">
                    <p className="issue-board-fix">{issue.fix}</p>
                    <div className="repair-proof-block">
                      <div>
                        <span>Evidence</span>
                        <p>{issue.proof || "See this problem in the To fix tab for evidence."}</p>
                      </div>
                      <div>
                        <span>Done when</span>
                        <p>{issue.acceptance || "A rerun no longer finds this problem."}</p>
                      </div>
                      {issue.snippet && <CodeBlock code={issue.snippet} />}
                    </div>
                    <div className="issue-board-controls">
                      <label>
                        Status
                        <select
                          aria-keyshortcuts="S"
                          data-shortcut-key="s"
                          onChange={(event) =>
                            updateIssue(issue.issueId, { status: event.target.value || issue.status || "open" })
                          }
                          value={manualRepairQueueStatus(issue.status)}
                        >
                          <option value="">Set by draft</option>
                          <option value="open">Open</option>
                          <option value="in_progress">In progress</option>
                          <option value="ignored">Ignored</option>
                        </select>
                      </label>
                      <label>
                        Who fixes it
                        <select
                          onChange={(event) => updateIssue(issue.issueId, { actionMode: event.target.value })}
                          value={issue.actionMode || "self_serve"}
                        >
                          <option value="self_serve">Do it yourself</option>
                          <option value="teammate">Teammate</option>
                          <option value="fix_pack">Fix Pack</option>
                          <option value="cms_draft">CMS draft</option>
                          <option value="github_pr">GitHub PR (planned)</option>
                        </select>
                      </label>
                      {issue.sourceKind !== "repair_plan" && (
                        <label>
                          Assignee
                          <select
                            aria-keyshortcuts="A"
                            data-shortcut-key="a"
                            onChange={(event) => updateIssue(issue.issueId, { assigneeEmail: event.target.value })}
                            value={issue.assigneeEmail || ""}
                          >
                            <option value="">Unassigned</option>
                            {members.map((member) => (
                              <option key={member.id} value={member.email}>
                                {member.name || member.email}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {issue.sourceKind !== "repair_plan" && (
                        <label>
                          Due
                          <input
                            onChange={(event) => updateIssue(issue.issueId, { dueOn: event.target.value })}
                            type="date"
                            value={issue.dueOn || ""}
                          />
                        </label>
                      )}
                      {issue.latestAction?.executionState === "applied" && (
                        <label>
                          Rerun report ID
                          <input
                            onChange={(event) => updateIssue(issue.issueId, { lastRerunReportId: event.target.value })}
                            placeholder="Paste rerun report ID"
                            value={issue.lastRerunReportId || ""}
                          />
                        </label>
                      )}
                      {issue.sourceKind !== "repair_plan" && (
                        <label>
                          Note
                          <textarea
                            onChange={(event) => updateIssue(issue.issueId, { note: event.target.value })}
                            placeholder="Note for your team"
                            value={issue.note || ""}
                          />
                        </label>
                      )}
                    </div>
                    <div className="issue-board-footer">
                      {issue.updatedAt ? (
                        <p className="quiet-note">
                          Updated {formatDate(issue.updatedAt)}
                          {issue.updatedByEmail ? <> by {issue.updatedByEmail}</> : ""}
                        </p>
                      ) : (
                        <span />
                      )}
                      <BusyButton
                        className="action-link paid-action"
                        disabled={savingIssueId === issue.issueId || status === "loading"}
                        onClick={() => onIssueSave(issue)}
                        type="button"
                      >
                        {savingIssueId === issue.issueId ? "Saving…" : "Save"}
                      </BusyButton>
                    </div>
                    <div className="repair-action-strip">
                      <div>
                        <strong>{issue.latestAction ? "Latest draft" : "No draft yet"}</strong>
                        <span>
                          {issue.latestAction ? (
                            <>
                              {repairActionModeLabel(issue.latestAction.actionMode)} ·{" "}
                              {repairApprovalLabel(issue.latestAction.approvalState)} ·{" "}
                              {repairExecutionLabel(issue.latestAction.executionState)}
                            </>
                          ) : (
                            "Drafts are saved for review. Nothing changes on your site."
                          )}
                        </span>
                        {issue.latestAction?.proposedChange && <p>{issue.latestAction.proposedChange}</p>}
                        {issue.latestAction?.clientDecision && (
                          <p className={`repair-client-decision ${issue.latestAction.clientDecision}`}>
                            {issue.latestAction.clientDecision === "approved" ? "Client approved" : "Client rejected"}
                            {" · "}
                            {issue.latestAction.clientDecidedBy}
                            {" · "}
                            <time dateTime={issue.latestAction.clientDecidedAt}>
                              {formatDate(issue.latestAction.clientDecidedAt)}
                            </time>
                          </p>
                        )}
                        {issue.latestAction?.clientNote && (
                          <p className="repair-client-note">“{issue.latestAction.clientNote}”</p>
                        )}
                      </div>
                      <div className="repair-action-buttons">
                        {repairActionImplementationPackAvailable(issue.latestAction) && (
                          <a
                            className="action-link"
                            href={repairActionImplementationPackUrl(report.id, issue.latestAction.id)}
                            rel="noreferrer"
                            target="_blank"
                          >
                            Implementation steps
                          </a>
                        )}
                        {issue.rerunStatus === "fixed" && repairActionProofReceiptAvailable(issue.latestAction) && (
                          <a
                            className="action-link"
                            href={repairActionProofReceiptUrl(report.id, issue.latestAction.id)}
                            rel="noreferrer"
                            target="_blank"
                          >
                            Proof receipt
                          </a>
                        )}
                        <BusyButton
                          className="action-link"
                          disabled={actingIssueId === issue.issueId || status === "loading"}
                          onClick={() => onActionDraft(issue)}
                          type="button"
                        >
                          Draft change
                        </BusyButton>
                        {issue.latestAction?.approvalState === "drafted" && (
                          <>
                            <BusyButton
                              className="action-link paid-action"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() =>
                                onActionUpdate(
                                  issue,
                                  { approvalState: "approved" },
                                  { pendingMessage: "Approving…", successMessage: "Draft approved." }
                                )
                              }
                              type="button"
                            >
                              Approve
                            </BusyButton>
                            <BusyButton
                              className="text-button"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() =>
                                onActionUpdate(
                                  issue,
                                  { approvalState: "ignored" },
                                  { pendingMessage: "Ignoring…", successMessage: "Draft ignored." }
                                )
                              }
                              type="button"
                            >
                              Ignore
                            </BusyButton>
                          </>
                        )}
                        {issue.latestAction?.approvalState === "approved" &&
                          issue.latestAction?.executionState !== "applied" && (
                            <BusyButton
                              className="action-link paid-action"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() =>
                                onActionUpdate(
                                  issue,
                                  { approvalState: "approved", executionState: "applied" },
                                  { pendingMessage: "Marking as applied…", successMessage: "Marked as applied." }
                                )
                              }
                              type="button"
                            >
                              Mark applied
                            </BusyButton>
                          )}
                        {issue.latestAction?.executionState === "applied" && (
                          <>
                            <BusyButton
                              className="action-link paid-action"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() => onActionRerun(issue, "fixed")}
                              type="button"
                            >
                              Mark fixed
                            </BusyButton>
                            <BusyButton
                              className="text-button"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() => onActionRerun(issue, "still_open")}
                              type="button"
                            >
                              Mark still open
                            </BusyButton>
                            <BusyButton
                              className="text-button"
                              disabled={actingIssueId === issue.issueId || status === "loading"}
                              onClick={() => onActionRerun(issue, "regressed")}
                              type="button"
                            >
                              Mark regressed
                            </BusyButton>
                          </>
                        )}
                      </div>
                    </div>
                    <Suspense fallback={null}>
                      <IssueComments issueId={issue.issueId} reportId={report.id} />
                    </Suspense>
                  </div>
                </details>
              </div>
            ))}
            {newLook && moreCount > 0 && (
              <div className="issue-board-show-more">
                <p>{countLine}</p>
                <button className="app-button-secondary" onClick={rowsShown.showMore} type="button">
                  {`Show ${formatCount(moreCount)} more`}
                </button>
              </div>
            )}
            {!newLook && visibleIssues.length > shownIssues.length && (
              <p className="quiet-note issue-board-more">
                {`Showing the first ${shownIssues.length} of ${visibleIssues.length}. Download CSV has them all.`}
              </p>
            )}
            {selected.size > 0 && (
              <Suspense fallback={null}>
                <BulkBar
                  issues={issues}
                  members={members}
                  onClear={clearSelection}
                  onDone={onBulkDone}
                  reportId={report.id}
                  selected={selected}
                />
              </Suspense>
            )}
            {board.isPending && newLook && <QueueRowsLoading more={loadingMore} rows={loadingRows} />}
            {board.isSuccess && !visibleIssues.length && (
              <p className="quiet-note" ref={selectionHome} tabIndex={-1}>
                {statusFilter === "mine" ? "Nothing is assigned to you on this site." : "No fixes with this status."}
              </p>
            )}
          </div>
        </div>
        {newLook && teamCard}
      </div>
    </section>
  );
}
