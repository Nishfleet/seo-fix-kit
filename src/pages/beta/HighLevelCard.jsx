import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { apiFetch } from "../../api.js";
import { Badge, LoadError } from "../../components/AppStates.jsx";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSummary } from "../../lib/requests.js";
import { highLevelStatusQuery } from "../../lib/integration-status-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

const KEY = highLevelStatusQuery.queryKey;
const OUTCOMES = {
  connected: ["success", "HighLevel is connected. Pick a site for each sub-account below."],
  "no-locations": ["error", "HighLevel connected, but no sub-accounts have the app installed yet."],
  denied: ["error", "HighLevel sign-in was cancelled, so nothing was connected."],
  expired: ["error", "That HighLevel sign-in took too long or was opened in another browser. Try again."],
  "sign-in": ["error", "Sign in here first, then press Connect HighLevel."],
  locked: ["error", "HighLevel comes with Agency Workspace."],
  error: ["error", "HighLevel didn’t finish connecting. Try again."],
  unavailable: ["error", "HighLevel is switching on soon."]
};
const path = (locationId, rest = "") => `/api/gohighlevel/locations/${encodeURIComponent(locationId)}${rest}`;

function LocationRow({ location, hosts }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    host: location.host,
    pipelineId: location.pipelineId,
    stageId: location.stageId,
    widgetLeads: location.widgetLeads
  });
  const [message, setMessage] = useState(null);
  const pipelines = useQuery({
    queryKey: [...KEY, location.locationId, "pipelines"],
    queryFn: () => apiFetch(path(location.locationId, "/pipelines")),
    enabled: location.status === "active"
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: KEY });
  const save = useMutation({
    mutationFn: () => apiFetch(path(location.locationId), { method: "PUT", body: form }),
    onSuccess: () => {
      setMessage(["success", "Saved."]);
      refresh();
    }
  });
  const summary = useMutation({
    mutationFn: () => apiFetch(path(location.locationId, "/summary"), { method: "POST", body: {} }),
    onSuccess: () => setMessage(["success", "Sent. Look under Settings, Custom values in this sub-account."])
  });
  const remove = useMutation({
    mutationFn: () => apiFetch(path(location.locationId), { method: "DELETE" }),
    onSuccess: refresh
  });
  const stages = (pipelines.data?.pipelines || []).find((pipeline) => pipeline.id === form.pipelineId)?.stages || [];
  const error = save.error || summary.error || remove.error;
  const id = `ghl-${location.locationId}`;

  return (
    <li>
      <p className="app-card-text">
        <strong>{location.name}</strong>{" "}
        {location.status === "active" ? <Badge tone="good">Connected</Badge> : <Badge tone="bad">Reconnect</Badge>}
      </p>
      {location.lastError && <StatusMessage tone="error">{location.lastError}</StatusMessage>}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setMessage(null);
          save.mutate();
        }}
      >
        <label htmlFor={`${id}-site`}>Site</label>
        <select
          id={`${id}-site`}
          onChange={(event) => setForm({ ...form, host: event.target.value })}
          value={form.host}
        >
          <option value="">No site</option>
          {[...new Set([...hosts, form.host].filter(Boolean))].map((host) => (
            <option key={host} value={host}>
              {host}
            </option>
          ))}
        </select>
        <label htmlFor={`${id}-pipeline`}>Pipeline for audit leads</label>
        <select
          id={`${id}-pipeline`}
          onChange={(event) => setForm({ ...form, pipelineId: event.target.value, stageId: "" })}
          value={form.pipelineId}
        >
          <option value="">No pipeline</option>
          {(pipelines.data?.pipelines || []).map((pipeline) => (
            <option key={pipeline.id} value={pipeline.id}>
              {pipeline.name}
            </option>
          ))}
        </select>
        {stages.length > 0 && (
          <>
            <label htmlFor={`${id}-stage`}>Stage</label>
            <select
              id={`${id}-stage`}
              onChange={(event) => setForm({ ...form, stageId: event.target.value })}
              value={form.stageId}
            >
              <option value="">First stage</option>
              {stages.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.name}
                </option>
              ))}
            </select>
          </>
        )}
        <label>
          <input
            checked={form.widgetLeads}
            onChange={(event) => setForm({ ...form, widgetLeads: event.target.checked })}
            type="checkbox"
          />{" "}
          Send audit widget leads here as contacts and opportunities
        </label>
        {pipelines.isError && <StatusMessage tone="error">{pipelines.error.message}</StatusMessage>}
        {error && <StatusMessage tone="error">{error.message}</StatusMessage>}
        {message && <StatusMessage tone={message[0]}>{message[1]}</StatusMessage>}
        <div className="google-data-actions">
          <BusyButton className="app-button-secondary" disabled={save.isPending} type="submit">
            {save.isPending ? "Saving…" : "Save"}
          </BusyButton>
          {location.host && (
            <BusyButton
              className="app-button-secondary"
              disabled={summary.isPending}
              onClick={() => {
                setMessage(null);
                summary.mutate();
              }}
              type="button"
            >
              {summary.isPending ? "Sending…" : "Send latest score"}
            </BusyButton>
          )}
          <BusyButton
            ref={handOnFocus}
            className="text-button"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
            type="button"
          >
            Remove
          </BusyButton>
        </div>
      </form>
    </li>
  );
}

export function HighLevelCard() {
  const status = useQuery(highLevelStatusQuery);
  const account = useQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummary });
  const connect = useMutation({
    mutationFn: () => apiFetch("/api/gohighlevel/connect", { method: "POST", body: {} }),
    onSuccess: (payload) => window.location.assign(payload.url)
  });
  const [outcome] = useState(
    () => OUTCOMES[new URLSearchParams(window.location.search).get("highlevel") || ""] || null
  );
  const data = status.data;
  if (!status.isError && !data?.configured) return null;
  const hosts = (account.data?.sites || []).map((site) => site.host).filter(Boolean);
  const locations = data?.locations || [];

  return (
    <section className="app-card" aria-labelledby="highlevel-title">
      <div className="app-card-head">
        <div>
          <h2 id="highlevel-title">HighLevel</h2>
          <p className="app-card-subtle">
            Leads from your audit widget become HighLevel contacts and opportunities, and each sub-account shows its
            site’s latest score, critical problems and report link after every audit.
          </p>
        </div>
        <div className="app-card-actions">
          {data && !data.eligible ? (
            <a className="app-button-secondary" href="/pricing#plans">
              Unlock with Agency Workspace
            </a>
          ) : (
            data && (
              <BusyButton
                className="app-button"
                disabled={connect.isPending}
                onClick={() => connect.mutate()}
                type="button"
              >
                {connect.isPending ? "Opening HighLevel…" : locations.length ? "Add sub-accounts" : "Connect HighLevel"}
              </BusyButton>
            )
          )}
        </div>
      </div>
      {status.isError && <LoadError error={status.error} onRetry={() => status.refetch()} />}
      {outcome && <StatusMessage tone={outcome[0]}>{outcome[1]}</StatusMessage>}
      {connect.error && <StatusMessage tone="error">{connect.error.message}</StatusMessage>}
      {locations.length > 0 && (
        <ul className="google-data-sites">
          {locations.map((location) => (
            <LocationRow hosts={hosts} key={location.locationId} location={location} />
          ))}
        </ul>
      )}
    </section>
  );
}
