import { useQueryClient } from "@tanstack/react-query";
import { useState, useRef } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { queryKeys } from "../../lib/queries.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { useRemovalFocus } from "../../lib/use-removal-focus.js";
import { handOnFocus } from "../../lib/focus-revealed.js";

function useIgnoreRequest(reportId) {
  const queryClient = useQueryClient();
  const [state, setState] = useState({ busy: false, error: "" });
  async function send(method, body) {
    setState({ busy: true, error: "" });
    const { ok, payload } = await apiRequest(`/api/reports/${encodeURIComponent(reportId)}/ignored-issues`, {
      method,
      body
    }).catch(() => ({ ok: false, payload: {} }));
    if (!ok || !payload.ok) {
      setState({ busy: false, error: apiErrorMessage(payload, "That didn’t save. Try again.") });
      return;
    }
    setState({ busy: false, error: "" });
    await queryClient.invalidateQueries({ queryKey: queryKeys.report(reportId), exact: true });
  }
  return { ...state, send };
}

export function IgnoreIssueControl({ finding, reportId }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [everyPage, setEveryPage] = useState(false);
  const { busy, error, send } = useIgnoreRequest(reportId);
  const { opener, region, field } = useInPlaceForm(open, setOpen);
  if (!reportId || !finding?.id) return null;
  if (!open)
    return (
      <button
        aria-keyshortcuts="I"
        className="app-button-secondary"
        data-shortcut-key="i"
        onClick={() => setOpen(true)}
        ref={opener}
        type="button"
      >
        Ignore this problem
      </button>
    );
  const held = busyControl(busy);
  return (
    <form
      className="ignore-issue-form"
      ref={region}
      onSubmit={(event) => {
        event.preventDefault();
        send("POST", { findingId: finding.id, everyPage, note });
      }}
    >
      <label>
        Why (optional)
        <input
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. intentional"
          ref={field}
          value={note}
          {...held}
        />
      </label>
      {finding.pageUrl && (
        <label className="ignore-issue-scope">
          <input
            checked={everyPage}
            onChange={(event) => setEveryPage(event.target.checked)}
            type="checkbox"
            {...held}
          />
          On every page, not only {finding.pageLabel || "this page"}
        </label>
      )}
      <div>
        <BusyButton className="app-button-secondary" disabled={busy} type="submit">
          {busy ? "Saving…" : "Ignore"}
        </BusyButton>
        <button className="app-button-secondary" onClick={() => setOpen(false)} type="button">
          Cancel
        </button>
      </div>
      <small>Ignored problems leave the score, alerts and emails. Every rerun keeps them ignored.</small>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function IgnoredIssuesList({ findings = [], reportId }) {
  const { busy, error, send } = useIgnoreRequest(reportId);
  const summary = useRef(/** @type {HTMLElement | null} */ (null));
  const removal = useRemovalFocus(
    findings.map((finding) => `${finding.ignorePattern}|${finding.ignorePageUrl}`),
    summary
  );
  const rules = new Map();
  for (const finding of findings) {
    const key = `${finding.ignorePattern}|${finding.ignorePageUrl}`;
    if (!rules.has(key)) rules.set(key, finding);
  }
  if (!findings.length) return null;
  return (
    <details className="ignored-issues" ref={handOnFocus}>
      <summary ref={summary}>Ignored ({findings.length})</summary>
      <ul>
        {[...rules.values()].map((finding) => (
          <li key={`${finding.ignorePattern}|${finding.ignorePageUrl}`}>
            <div>
              <b>{finding.title}</b>
              <small>
                {finding.ignoredEveryPage ? "On every page" : finding.pageLabel || "This page"}
                {finding.ignoreNote ? <> · {finding.ignoreNote}</> : ""}
              </small>
            </div>
            <BusyButton
              className="app-button-secondary"
              disabled={busy}
              onClick={() => {
                removal.removing(`${finding.ignorePattern}|${finding.ignorePageUrl}`);
                send("DELETE", { pattern: finding.ignorePattern, pageUrl: finding.ignorePageUrl });
              }}
              ref={removal.actionRef(`${finding.ignorePattern}|${finding.ignorePageUrl}`)}
              type="button"
            >
              Stop ignoring
            </BusyButton>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </details>
  );
}
