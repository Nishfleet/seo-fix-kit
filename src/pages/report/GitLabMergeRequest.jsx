import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";

export default function GitLabMergeRequest({ reportId }) {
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
  const [state, setState] = useState({ busy: false, error: "", opened: null });
  if (!history.data?.connected) return null;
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
    <div className="github-pr">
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
