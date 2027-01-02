import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import StatusMessage from "../../StatusMessage.jsx";
import { loadTrackers } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { toast } from "../../lib/toast.js";

const FIELD_LABELS = {
  token: "API token",
  repo: "GitHub repo (owner/name)",
  apiKey: "Personal API key",
  teamId: "Team ID",
  site: "Jira site (acme.atlassian.net)",
  email: "Your Atlassian email",
  projectKey: "Project key",
  projectGid: "Project ID",
  listId: "List ID",
  key: "Trello API key",
  boardId: "Board ID",
  groupId: "Group ID (optional)",
  databaseId: "Notion database link or ID",
  titleProperty: "Title column name (optional, Name if blank)",
  portalId: "HubSpot account ID",
  ownerId: "Owner ID (optional)",
  project: "GitLab project (group/project)"
};
const GITLAB_LABELS = { site: "GitLab address (gitlab.com or your own)", token: "Access token" };
const HELP = {
  github: "Create a fine-grained token with Issues: read and write on that repository.",
  linear: "Settings, Security & access, Personal API keys. The team ID is in the team's settings URL.",
  jira: "Create an API token at id.atlassian.com, Security. Issues are created as Tasks.",
  asana: "My settings, Apps, Developer apps, Personal access token. The project ID is the number in its URL.",
  clickup:
    "Settings, Apps, API token (starts with pk_). The list ID is the number after /li/ in the list's URL. Tasks get the tag seo.",
  trello:
    "Create a Power-Up at trello.com/power-ups/admin to get an API key, then generate a token for it. Add .json to any card's URL in the list to find its idList.",
  monday:
    "Your avatar, Developers, My access tokens. The board ID is the number in the board's URL. Each problem becomes an item with the details as an update.",
  notion:
    "Create an internal integration at notion.so/profile/integrations, copy its secret, then add it to the database with Connections. Each problem becomes a page.",
  hubspot:
    "Settings, Integrations, Private apps: create one with the crm.objects.contacts.write scope and copy its token (starts with pat-). Each problem becomes a HubSpot task due in a week, assigned to the owner ID if you give one.",
  gitlab:
    "Create a personal or project access token with the api scope (Developer role or higher). The same connection opens fix merge requests."
};

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok)
    throw Object.assign(new Error(apiErrorMessage(payload, "That didn’t work. Try again.")), { field: payload.field });
  return payload;
}

/** @param {{ label: string, error: string, errorId: string, children: import("react").ReactNode }} props */
function ConnectField({ label, error, errorId, children }) {
  return (
    <div className="connect-field">
      <label>
        {label}
        {children}
      </label>
      {error && (
        <p className="connect-field-error" id={errorId}>
          {error}
        </p>
      )}
    </div>
  );
}

/** @param {string} label */
const missingMessage = (label) => `${label.replace(/ \(.*\)$/, "")} is required.`;

/** @param {{ reportId: string, fieldRef?: import("react").MutableRefObject<any> }} props */
export function GitLabSignIn({ reportId, fieldRef }) {
  const [project, setProject] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [error, setError] = useState("");
  const errorId = useId();
  const input = useRef(/** @type {HTMLInputElement | null} */ (null));
  async function start(event) {
    event.preventDefault();
    setError("");
    setFieldError("");
    if (!project.trim()) {
      setFieldError(missingMessage(FIELD_LABELS.project));
      input.current?.focus();
      return;
    }
    try {
      const result = await call("/api/channels/gitlab/connect", { method: "POST", body: { project, reportId } });
      window.location.assign(result.url);
    } catch (failure) {
      if (failure.field !== "project") return setError(failure.message);
      setFieldError(failure.message);
      input.current?.focus();
    }
  }
  return (
    <form className="content-score-form" noValidate onSubmit={start}>
      <ConnectField errorId={errorId} error={fieldError} label={FIELD_LABELS.project}>
        <input
          aria-describedby={fieldError ? errorId : undefined}
          aria-invalid={Boolean(fieldError) || undefined}
          onChange={(event) => {
            setProject(event.target.value);
            if (event.target.value.trim()) setFieldError("");
          }}
          ref={(node) => {
            input.current = node;
            if (fieldRef) fieldRef.current = node;
          }}
          required
          value={project}
        />
      </ConnectField>
      <button className="app-button" type="submit">
        Sign in with GitLab.com
      </button>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

/** @param {{ providers: Record<string, { label: string, fields: string[], optional?: string[] }>, onSaved: () => void, only?: string, fieldRef?: import("react").MutableRefObject<any> }} props */
export function ConnectTracker({ providers, onSaved, only = "", fieldRef }) {
  const [provider, setProvider] = useState(only || "github");
  const [config, setConfig] = useState({});
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [error, setError] = useState("");
  const baseId = useId();
  const inputs = useRef(/** @type {Record<string, HTMLInputElement | null>} */ ({}));
  const spec = providers[provider];
  const required = (field) => !spec.optional?.includes(field);
  const labelFor = (field) => (provider === "gitlab" && GITLAB_LABELS[field]) || FIELD_LABELS[field];
  async function submit(event) {
    event.preventDefault();
    setError("");
    setFieldErrors({});
    const empty = spec.fields.filter((field) => required(field) && !String(config[field] || "").trim());
    if (empty.length) {
      setFieldErrors(Object.fromEntries(empty.map((field) => [field, missingMessage(labelFor(field))])));
      inputs.current[empty[0]]?.focus();
      return;
    }
    try {
      await call("/api/trackers", { method: "POST", body: { provider, config } });
      setConfig({});
      onSaved();
    } catch (failure) {
      if (!spec.fields.includes(failure.field)) return setError(failure.message);
      setFieldErrors({ [failure.field]: failure.message });
      inputs.current[failure.field]?.focus();
    }
  }
  return (
    <form className="content-score-form" noValidate onSubmit={submit}>
      {!only && (
        <label>
          Issue tracker
          <select
            onChange={(event) => {
              setProvider(event.target.value);
              setFieldErrors({});
            }}
            ref={fieldRef}
            value={provider}
          >
            {Object.entries(providers).map(([id, item]) => (
              <option key={id} value={id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="connect-tracker-help">{HELP[provider]}</p>
      {spec.fields.map((field, index) => {
        const errorId = `${baseId}-${field}-error`;
        const invalid = Boolean(fieldErrors[field]);
        return (
          <ConnectField error={fieldErrors[field]} errorId={errorId} key={field} label={labelFor(field)}>
            <input
              aria-describedby={invalid ? errorId : undefined}
              aria-invalid={invalid || undefined}
              autoComplete="off"
              onChange={(event) => {
                setConfig({ ...config, [field]: event.target.value });
                if (invalid && event.target.value.trim()) setFieldErrors((current) => ({ ...current, [field]: "" }));
              }}
              placeholder={provider === "gitlab" && field === "site" ? "gitlab.com" : undefined}
              ref={(node) => {
                inputs.current[field] = node;
                if (only && index === 0 && fieldRef) fieldRef.current = node;
              }}
              required={required(field)}
              type={/^(token|apiKey|key)$/.test(field) ? "password" : "text"}
              value={config[field] || ""}
            />
          </ConnectField>
        );
      })}
      <button className="app-button" type="submit">
        Connect
      </button>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

function SheetsFeed({ reportId }) {
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function create() {
    setError("");
    setNotice("");
    try {
      setFeed(await call(`/api/reports/${encodeURIComponent(reportId)}/feed`, { method: "POST", body: {} }));
    } catch (failure) {
      setError(failure.message);
    }
  }
  async function turnOff() {
    setError("");
    try {
      await call(`/api/reports/${encodeURIComponent(reportId)}/feed`, { method: "DELETE" });
      setFeed(null);
      setNotice("Feed links turned off. Sheets that use them stop updating.");
    } catch (failure) {
      setError(failure.message);
    }
  }
  return (
    <div>
      <h3>Google Sheets and Looker Studio</h3>
      <p>
        A private link that always serves the latest audit, so a sheet or dashboard stays current after every rerun.
      </p>
      {!feed && (
        <div className="app-card-actions">
          <button className="app-button-secondary" onClick={create} type="button">
            Get my feed links (old links stop working)
          </button>
          <button className="app-button-secondary" onClick={turnOff} type="button">
            Turn off feed links
          </button>
        </div>
      )}
      {feed &&
        [
          ["Problems, in fix order", feed.issuesUrl],
          ["Score history", feed.historyUrl]
        ].map(([label, url]) => (
          <p key={url}>
            {label}: <code>{`=IMPORTDATA("${url}")`}</code> <CopyButton value={`=IMPORTDATA("${url}")`} />
          </p>
        ))}
      {feed && (
        <small>
          Paste the formula into cell A1. For Looker Studio, connect it to that sheet. Links last a year; get new ones
          any time.
        </small>
      )}
      {notice && <StatusMessage>{notice}</StatusMessage>}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </div>
  );
}

export default function IntegrationsPanel({ reportId }) {
  const queryClient = useQueryClient();
  const trackers = useQuery({ queryKey: ["trackers"], queryFn: loadTrackers });
  const pushesKey = ["tracker-pushes", reportId];
  const pushes = useQuery({
    queryKey: pushesKey,
    queryFn: () => call(`/api/reports/${encodeURIComponent(reportId)}/tracker-pushes`)
  });
  const [state, setState] = useState({ busy: "", message: "", tone: "" });
  async function push(provider) {
    setState({ busy: provider, message: "", tone: "" });
    try {
      const result = await call(`/api/reports/${encodeURIComponent(reportId)}/tracker-push`, {
        method: "POST",
        body: { provider }
      });
      const more = result.remaining ? ` ${result.remaining} more left. Send again for the next batch.` : "";
      setState({
        busy: "",
        tone: "good",
        message: result.created.length
          ? `Created ${result.created.length} issue${result.created.length === 1 ? "" : "s"}.${more}`
          : "Every critical problem and warning is already in your tracker."
      });
    } catch (failure) {
      setState({ busy: "", tone: "error", message: failure.message });
    }
    await queryClient.invalidateQueries({ queryKey: pushesKey });
  }
  async function disconnect(provider) {
    await call(`/api/trackers/${provider}`, { method: "DELETE" }).catch((error) =>
      toast(error.message, { tone: "error" })
    );
    await queryClient.invalidateQueries({ queryKey: ["trackers"] });
  }
  const connected = trackers.data?.trackers || [];
  return (
    <section className="log-analysis-panel" aria-labelledby="integrations-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Send to your team</p>
        <h2 id="integrations-heading">Put these problems where your team already works</h2>
        <p>
          Each critical problem and warning becomes an issue with the evidence, the fix and a link back here. Problems
          already sent are skipped, so you can send again after each audit.
        </p>
      </div>
      {connected.map((tracker) => (
        <p ref={handOnFocus} className="cms-edge-actions" key={tracker.provider}>
          <strong>{trackers.data.providers[tracker.provider]?.label}</strong> <span>{tracker.label}</span>
          <BusyButton
            className="app-button-secondary"
            disabled={Boolean(state.busy)}
            onClick={() => push(tracker.provider)}
            type="button"
          >
            {state.busy === tracker.provider ? "Sending…" : "Send problems"}
          </BusyButton>
          <button className="action-link" onClick={() => disconnect(tracker.provider)} type="button">
            Disconnect
          </button>
        </p>
      ))}
      {state.message && <StatusMessage tone={state.tone}>{state.message}</StatusMessage>}
      {pushes.data?.pushes?.length > 0 && (
        <details>
          <summary>
            {pushes.data.pushes.length} {forCount(pushes.data.pushes.length, "problem", "problems")} already in a
            tracker
          </summary>
          <ul>
            {pushes.data.pushes.map((item) => (
              <li key={`${item.provider}-${item.issueId}`}>
                <a href={item.url} rel="noreferrer" target="_blank">
                  {item.key || item.url}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      {trackers.data?.available && (
        <details open={!connected.length}>
          <summary>
            Connect GitHub Issues, GitLab, Linear, Jira, Asana, ClickUp, Trello, monday.com, Notion or HubSpot
          </summary>
          <ConnectTracker
            onSaved={() => queryClient.invalidateQueries({ queryKey: ["trackers"] })}
            providers={trackers.data.providers}
          />
          {trackers.data.gitlabSignIn && <GitLabSignIn reportId={reportId} />}
        </details>
      )}
      <SheetsFeed reportId={reportId} />
      <p>
        <small>
          Want a GitLab CI check that fails a merge request when SEO gets worse? Copy the{" "}
          <a
            href="https://github.com/Nishfleet/seo-fix-kit/blob/main/integrations/gitlab-ci/seo-check.gitlab-ci.yml"
            rel="noreferrer"
            target="_blank"
          >
            .gitlab-ci.yml template
          </a>
          .
        </small>
      </p>
    </section>
  );
}
