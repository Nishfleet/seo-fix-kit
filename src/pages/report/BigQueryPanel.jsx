import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { sentences } from "../../lib/sentences.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleForm } from "../../lib/settle-field.js";
import { toast } from "../../lib/toast.js";

const QUERY_KEY = ["bigquery-export"];

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

function when(value) {
  return value ? new Date(value).toLocaleString() : "not yet";
}

function ConnectForm({ host, onSaved }) {
  const checks = useFieldErrors();
  const id = useId();
  const [form, setForm] = useState({ key: "", projectId: "", datasetId: "seo_fix_kit", location: "US", scope: "site" });
  const [state, setState] = useState({ busy: false, error: "" });
  const set = (name) => (event) => setForm({ ...form, [name]: event.target.value });
  async function submit(event) {
    event.preventDefault();
    setState({ busy: true, error: "" });
    try {
      await call("/api/bigquery", {
        method: "POST",
        body: {
          key: form.key,
          projectId: form.projectId,
          datasetId: form.datasetId,
          location: form.location,
          host,
          allSites: form.scope === "all"
        }
      });
      settleForm(setForm, form, { key: "" });
      setState({ busy: false, error: "" });
      onSaved();
    } catch (failure) {
      setState({ busy: false, error: failure.message });
    }
  }
  return (
    <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(submit)(event)}>
      <ol>
        <li>
          In Google Cloud, open IAM and admin, Service accounts, and create a service account. Give it the BigQuery Data
          Editor and BigQuery Job User roles.
        </li>
        <li>Open the service account, Keys, Add key, Create new key, JSON. A file downloads.</li>
        <li>Paste the whole file below, with your project ID and the dataset to write to. We create what’s missing.</li>
      </ol>
      <label>
        Service account key (JSON)
        <textarea
          {...checks.fieldProps(`${id}-key`, "Service account key")}
          autoComplete="off"
          onChange={set("key")}
          required
          rows={4}
          spellCheck={false}
          value={form.key}
        />
      </label>
      {checks.errorFor(`${id}-key`)}
      <label>
        Project ID
        <input
          autoComplete="off"
          onChange={set("projectId")}
          placeholder="Leave empty to use the key’s project"
          value={form.projectId}
        />
      </label>
      <label>
        Dataset ID
        <input
          {...checks.fieldProps(`${id}-dataset`, "Dataset ID")}
          autoComplete="off"
          onChange={set("datasetId")}
          required
          value={form.datasetId}
        />
      </label>
      {checks.errorFor(`${id}-dataset`)}
      <label>
        Location
        <input
          {...checks.fieldProps(`${id}-location`, "Location")}
          autoComplete="off"
          onChange={set("location")}
          required
          value={form.location}
        />
      </label>
      {checks.errorFor(`${id}-location`)}
      <label>
        What to send
        <select onChange={set("scope")} value={form.scope}>
          <option value="site">This site only</option>
          <option value="all">All my sites</option>
        </select>
      </label>
      <small>
        The key is encrypted when saved and never shown again. Streaming rows needs billing switched on for the project.
      </small>
      <BusyButton className="app-button-secondary" disabled={state.busy} type="submit">
        {state.busy ? "Checking…" : "Connect BigQuery"}
      </BusyButton>
      {state.error && <StatusMessage tone="error">{state.error}</StatusMessage>}
    </form>
  );
}

export default function BigQueryPanel({ host }) {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: QUERY_KEY, queryFn: () => call("/api/bigquery") });
  const [state, setState] = useState({ busy: false, message: /** @type {string | string[]} */ (""), tone: "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  async function exportNow() {
    setState({ busy: true, message: "", tone: "" });
    try {
      const result = await call("/api/bigquery/export", { method: "POST", body: {} });
      const more = result.more ? "More is on its way in the next few minutes." : "";
      setState({
        busy: false,
        tone: "good",
        message: sentences([forCount(result.rows, "Sent 1 new row.", `Sent ${result.rows} new rows.`), more])
      });
    } catch (failure) {
      setState({ busy: false, tone: "error", message: failure.message });
    }
    await refresh();
  }
  async function disconnect() {
    await call("/api/bigquery", { method: "DELETE" }).catch((error) => toast(error.message, { tone: "error" }));
    await refresh();
  }
  if (status.isError) return <PanelLoadError query={status} title="BigQuery export" />;
  if (!status.data) return null;
  const { available, included, connection } = status.data;
  return (
    <section className="log-analysis-panel" aria-labelledby="bigquery-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Your data warehouse</p>
        <h2 id="bigquery-heading">Send audits, rankings, local results and AI answers to BigQuery</h2>
        <p>
          Every day we add new audits, problems, Google positions, Maps results, Business Profile numbers, review topics
          and AI visibility answers to tables in your own Google Cloud project. Query them, join them with your data, or
          chart them in Looker Studio.
        </p>
      </div>
      {!available && <p>BigQuery export is switching on soon.</p>}
      {available && !included && <p>BigQuery export comes with the Pro and Agency Workspace plans.</p>}
      {available && included && connection && (
        <div>
          <p className="cms-edge-actions">
            <strong>
              {connection.projectId}.{connection.datasetId}
            </strong>{" "}
            <span>{connection.host ? connection.host : "All sites"}</span>
            <BusyButton className="app-button-secondary" disabled={state.busy} onClick={exportNow} type="button">
              {state.busy ? "Exporting…" : "Export now"}
            </BusyButton>
            <button ref={handOnFocus} className="action-link" onClick={disconnect} type="button">
              Disconnect
            </button>
          </p>
          <p>
            Last export: {when(connection.lastExportAt)}
            {connection.lastExportAt ? (
              <>
                {" "}
                ({connection.lastRows} {forCount(connection.lastRows, "row", "rows")})
              </>
            ) : (
              ""
            )}
            . Writes as <code>{connection.serviceAccount}</code>.
          </p>
          <small>
            Tables: audits, issues, ranks, local, business_profile, review_themes, ai_visibility and ai_traffic.
          </small>
          {connection.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
        </div>
      )}
      {state.message && <StatusMessage tone={state.tone}>{state.message}</StatusMessage>}
      {available && included && (
        <details open={!connection}>
          <summary>{connection ? "Change the key or dataset" : "Connect BigQuery"}</summary>
          <ConnectForm host={host} onSaved={refresh} />
        </details>
      )}
    </section>
  );
}
