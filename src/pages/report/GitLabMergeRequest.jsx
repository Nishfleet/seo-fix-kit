import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { loadTrackers } from "../../lib/requests.js";
import { useFocusResult } from "../../lib/use-focus-result.js";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { ConnectTracker, GitLabSignIn } from "./IntegrationsPanel.jsx";

/** @param {{ reportId: string, offerConnect?: boolean }} props */
export default function GitLabMergeRequest({ reportId, offerConnect = false }) {
  const queryClient = useQueryClient();
  const path = `/api/reports/${encodeURIComponent(reportId)}/gitlab-mr`;
  const history = useQuery({
    queryKey: ["gitlab-mr", reportId],
    queryFn: async () => {
      const { ok, payload } = await apiRequest(path);
      if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "GitLab didn’t load."));
      return payload;
    }
  });
  const trackers = useQuery({ queryKey: ["trackers"], queryFn: loadTrackers, enabled: offerConnect });
  const [state, setState] = useState({ busy: false, error: "", opened: null });
  const [connecting, setConnecting] = useState(false);
  const formId = useId();
  const { opener: openerRef, region: regionRef, field: fieldRef } = useInPlaceForm(connecting, setConnecting);
  const [justConnected, setJustConnected] = useState(false);
  const connectedLine = useFocusResult(justConnected && Boolean(history.data?.connected), regionRef);
  if (!history.data?.connected) {
    const ways = trackers.data;
    if (!offerConnect || !history.isSuccess || !(ways?.available || ways?.gitlabSignIn)) return null;
    return (
      <>
        <button
          aria-controls={formId}
          aria-expanded={connecting}
          className="app-button-secondary"
          onClick={() => setConnecting((open) => !open)}
          ref={openerRef}
          type="button"
        >
          Connect GitLab
        </button>
        {connecting && (
          <div aria-label="Connect GitLab" className="gitlab-connect" id={formId} ref={regionRef} role="group">
            {ways.available && (
              <ConnectTracker
                fieldRef={fieldRef}
                only="gitlab"
                onSaved={() => {
                  setJustConnected(true);
                  return Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["gitlab-mr", reportId] }),
                    queryClient.invalidateQueries({ queryKey: ["trackers"] })
                  ]);
                }}
                providers={ways.providers}
              />
            )}
            {ways.gitlabSignIn && <GitLabSignIn fieldRef={ways.available ? undefined : fieldRef} reportId={reportId} />}
          </div>
        )}
      </>
    );
  }
  async function open() {
    setState({ busy: true, error: "", opened: null });
    const { ok, payload } = await apiRequest(path, { method: "POST", body: {} });
    if (!ok || !payload.ok) {
      setState({
        busy: false,
        error: apiErrorMessage(payload, "GitLab didn’t accept the merge request."),
        opened: null
      });
      return;
    }
    setState({ busy: false, error: "", opened: payload.mergeRequest });
    await queryClient.invalidateQueries({ queryKey: ["gitlab-mr", reportId] });
  }
  return (
    <div className="github-pr" aria-label="GitLab merge request">
      {justConnected && (
        <p className="quiet-note" ref={connectedLine} role="status" tabIndex={-1}>
          GitLab is connected.
        </p>
      )}
      <p>
        Open a merge request in <strong>{history.data.connected}</strong> with the fix files and the page template edits
        we can make safely. Nothing changes until you merge it.
      </p>
      <button className="app-button-secondary" disabled={state.busy} onClick={open} type="button">
        {state.busy ? "Opening merge request…" : "Open a GitLab merge request"}
      </button>
      {state.opened && (
        <StatusMessage tone="good">
          Opened{" "}
          <a href={state.opened.url} rel="noreferrer" target="_blank">
            merge request !{state.opened.iid}
          </a>
          .
        </StatusMessage>
      )}
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
      {history.data.mergeRequests.length > 0 && (
        <details>
          <summary>Earlier merge requests</summary>
          <ul>
            {history.data.mergeRequests.map((item) => (
              <li key={item.url}>
                <a href={item.url} rel="noreferrer" target="_blank">
                  {item.project} !{item.iid}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
