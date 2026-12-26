import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { queryKeys } from "../../lib/queries.js";
import { disconnectGitHub, openFixPullRequest, startGitHubConnect } from "../../lib/requests.js";
import { fixPullRequestsQuery, gitHubConnectionQuery } from "./report-view-queries.js";
import { formatDay } from "../../lib/format.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

const RETURN_MESSAGES = {
  connected: ["", "GitHub is connected. Pick a repository and open the pull request."],
  "no-repos": [
    "error",
    "GitHub is connected, but this account can't push to any repository the app was given. Add a repository on GitHub, then connect again."
  ],
  requested: ["", "Your GitHub organization owner has been asked to approve the app. Connect again once they have."],
  cancelled: ["error", "GitHub wasn't connected. Try again and finish signing in on GitHub."],
  expired: ["error", "That GitHub link expired or was opened in another browser. Connect again from here."],
  failed: ["error", "GitHub didn't confirm the connection. Try again in a minute."],
  unavailable: ["error", "GitHub pull requests aren't available right now."]
};

function returnMessage() {
  if (typeof window === "undefined") return null;
  return RETURN_MESSAGES[new URL(window.location.href).searchParams.get("github")] || null;
}

export function GitHubPullRequest({ reportId }) {
  const queryClient = useQueryClient();
  const connection = useQuery(gitHubConnectionQuery());
  const history = useQuery({ ...fixPullRequestsQuery(reportId), enabled: Boolean(connection.data?.configured) });
  const repos = connection.data?.repos || [];
  const [repoId, setRepoId] = useState("");
  const [arrived] = useState(returnMessage);
  const connect = useMutation({
    mutationFn: () => startGitHubConnect(reportId),
    onSuccess: (data) => window.location.assign(data.url)
  });
  const disconnect = useMutation({
    mutationFn: disconnectGitHub,
    onSuccess: (data) => queryClient.setQueryData(queryKeys.github, { ...connection.data, repos: data.repos })
  });
  const open = useMutation({
    mutationFn: () => openFixPullRequest(reportId, Number(repoId || repos[0]?.id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.fixPullRequests(reportId) }),
    onError: (error) => {
      if (error.payload?.code === "GITHUB_RECONNECT") queryClient.invalidateQueries({ queryKey: queryKeys.github });
    }
  });

  if (!connection.data?.configured) return null;
  const opened = open.data?.pullRequest;
  const error = connect.error || disconnect.error || open.error;

  return (
    <div className="github-pr" aria-label="GitHub pull request">
      <p className="fix-kit-label">Or get the fixes as a pull request</p>
      <p className="github-pr-note">
        SEO Fix Kit opens a pull request that fixes titles, descriptions, canonicals and structured data in your page
        templates where it safely can, and adds these files for the rest. Nothing changes on your site until you review
        and merge it.
      </p>
      {arrived && <StatusMessage tone={arrived[0]}>{arrived[1]}</StatusMessage>}
      {repos.length ? (
        <div className="github-pr-actions">
          <label className="github-pr-repo">
            <span>Repository</span>
            <select onChange={(event) => setRepoId(event.target.value)} value={repoId || String(repos[0].id)}>
              {repos.map((repo) => (
                <option key={repo.id} value={repo.id}>
                  {repo.fullName}
                </option>
              ))}
            </select>
          </label>
          <BusyButton className="app-button" disabled={open.isPending} onClick={() => open.mutate()} type="button">
            {open.isPending ? "Opening pull request…" : "Open pull request"}
          </BusyButton>
          <BusyButton
            className="text-button"
            disabled={connect.isPending}
            onClick={() => connect.mutate()}
            type="button"
          >
            Add a repository
          </BusyButton>
          <BusyButton
            ref={handOnFocus}
            className="text-button"
            disabled={disconnect.isPending}
            onClick={() => disconnect.mutate()}
            type="button"
          >
            Disconnect
          </BusyButton>
        </div>
      ) : (
        <BusyButton
          className="app-button-secondary"
          disabled={connect.isPending}
          onClick={() => connect.mutate()}
          type="button"
        >
          {connect.isPending ? "Opening GitHub…" : "Connect GitHub"}
        </BusyButton>
      )}
      {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
      {disconnect.isSuccess && (
        <StatusMessage tone="info">
          SEO Fix Kit no longer opens pull requests on your repositories. The SEO Fix Kit GitHub App is still installed
          on your account or organization. To remove it, open{" "}
          <a href="https://github.com/settings/installations" target="_blank" rel="noopener">
            GitHub’s installed apps
          </a>
          .
        </StatusMessage>
      )}
      {opened && (
        <StatusMessage>
          Pull request #{opened.number} is open on {opened.repo}.{" "}
          <a href={opened.url} rel="noreferrer" target="_blank">
            Review it on GitHub
          </a>
          .
          {opened.edited?.length ? (
            <>
              {" "}
              It edits {opened.edited.length === 1 ? "1 page template" : <>{opened.edited.length} page templates</>} (
              {opened.edited.join(", ")}).
            </>
          ) : (
            ""
          )}
          {opened.live.length ? <> Merging adds {opened.live.join(", ")}.</> : ""}
          {opened.leftForYou ? (
            <>
              {" "}
              {opened.leftForYou} page {opened.leftForYou === 1 ? "change is" : "changes are"} listed for you to make by
              hand.
            </>
          ) : (
            ""
          )}
        </StatusMessage>
      )}
      {history.data?.pullRequests?.length > 0 && (
        <ul className="github-pr-history" aria-label="Pull requests opened">
          {history.data.pullRequests.map((pull) => (
            <li key={pull.url}>
              <a href={pull.url} rel="noreferrer" target="_blank">
                {pull.repo} #{pull.number}
              </a>{" "}
              <span>{formatDay(pull.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
