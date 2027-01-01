import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const where = (draft) => (draft?.client === "docs" ? " in Google Docs" : "");

const when = (value) =>
  value ? new Date(value).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "an earlier time";

export function DraftConflict({ conflict, mine, who, onTheirs, onMine }) {
  if (!conflict) return null;
  return (
    <div className="draft-conflict" role="alert">
      <p>
        {who(conflict.by)}
        {where(conflict)} changed this draft at {when(conflict.updatedAt)}, after you opened it. Your latest typing
        isn’t saved yet.
      </p>
      <div className="draft-conflict-actions">
        <button className="app-button-secondary" onClick={onTheirs} type="button">
          Use their version
        </button>
        <button className="text-button" onClick={onMine} type="button">
          Keep mine
        </button>
        <CopyButton className="text-button" label="Copy mine" value={mine} />
      </div>
      <small>Keep mine saves your text and keeps theirs under Earlier versions.</small>
    </div>
  );
}

export function DraftVersions({ url, who, onRestore, disabled = false }) {
  const [state, setState] = useState({ status: "idle", versions: [], error: "" });

  async function load(event) {
    if (!event.currentTarget.open || state.status === "loading") return;
    setState((current) => ({ ...current, status: "loading", error: "" }));
    const { ok, payload } = await apiRequest(url);
    setState(
      ok && payload.ok
        ? { status: "ready", versions: payload.versions || [], error: "" }
        : { status: "error", versions: [], error: apiErrorMessage(payload, "Earlier versions didn’t load.") }
    );
  }

  async function restore(version) {
    setState((current) => ({ ...current, status: "restoring", error: "" }));
    const { ok, payload } = await apiRequest(`${url}?at=${encodeURIComponent(version.at)}`);
    if (!ok || !payload.ok) {
      setState((current) => ({
        ...current,
        status: "ready",
        error: apiErrorMessage(payload, "That version didn’t load.")
      }));
      return;
    }
    onRestore(payload.draft);
    setState((current) => ({ ...current, status: "ready" }));
  }

  return (
    <details className="draft-versions" onToggle={load}>
      <summary>Earlier versions</summary>
      {state.status === "loading" && <p>Loading…</p>}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {state.status !== "loading" && !state.error && !state.versions.length && (
        <p>
          None yet. When someone else saves over this draft, when a save removes 30% or more of it, or after 10 minutes
          of edits, the version before is kept here.
        </p>
      )}
      {state.versions.length > 0 && (
        <ul>
          {state.versions.map((version) => (
            <li key={version.at}>
              <span>
                {when(version.updatedAt)} · {who(version.by)}
                {where(version)} · {formatCount(version.words)} {forCount(version.words, "word", "words")}
              </span>
              <BusyButton
                className="text-button"
                disabled={disabled || state.status === "restoring"}
                onClick={() => restore(version)}
                type="button"
              >
                Restore
              </BusyButton>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
