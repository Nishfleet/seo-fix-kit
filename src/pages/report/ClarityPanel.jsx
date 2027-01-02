import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Badge, PanelLoadError } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount, formatDay, formatPercent } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleField } from "../../lib/settle-field.js";
import { toast } from "../../lib/toast.js";

const base = (reportId) => `/api/reports/${encodeURIComponent(reportId)}/clarity`;

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

const stamp = (value) =>
  value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "";

function ConnectClarity({ reportId, onSaved, reconnect }) {
  const checks = useFieldErrors();
  const id = useId();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await call(base(reportId), { method: "POST", body: { token } });
      settleField(setToken, token, "");
      onSaved(result.warning || "");
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  return (
    <form {...checks.formProps} className="content-score-form" onSubmit={(event) => checks.guard(submit)(event)}>
      <label>
        Clarity API token
        <input
          {...checks.fieldProps(`${id}-token`, "Clarity API token")}
          autoComplete="off"
          onChange={(event) => setToken(event.target.value)}
          required
          spellCheck={false}
          type="password"
          value={token}
        />
      </label>
      {checks.errorFor(`${id}-token`)}
      <small>
        In Clarity, open your project’s Settings, then Data Export, and choose Generate new API token. We read once a
        day and use at most 6 of the project’s 10 daily exports.
      </small>
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        {busy ? "Importing…" : reconnect ? "Reconnect" : "Connect Clarity"}
      </BusyButton>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

function AiSessions({ ai, sessions }) {
  if (!ai?.sessions) return null;
  return (
    <details open>
      <summary>
        {formatCount(ai.sessions)} of {formatCount(sessions)} {forCount(sessions, "session", "sessions")} came from AI
        answers: {ai.engines.map((row) => `${row.engine} ${formatCount(row.sessions)}`).join(", ")}
      </summary>
      <small>Clarity’s own count. It isn’t added to visits from Google Analytics or your speed snippet.</small>
    </details>
  );
}

function Problems({ problems }) {
  if (!problems?.length)
    return <p className="quiet-note">No page has enough rage clicks, dead clicks, quick backs or errors to flag.</p>;
  return (
    <div>
      <h3>Pages that frustrate visitors</h3>
      <TableExport
        filename="clarity-ux-problems"
        label="pages that frustrate visitors"
        rows={[
          ["Page", "Sessions", "Severity", "Problems", "Fix"],
          ...problems.map((page) => [
            page.url,
            page.sessions,
            page.severity,
            page.problems.map((problem) => `${problem.label} ${formatPercent(problem.share)}`).join("; "),
            page.fix
          ])
        ]}
      />
      <ul>
        {problems.map((page) => (
          <li key={page.path}>
            <Badge tone={page.severity === "warning" ? "bad" : "warn"}>
              {page.severity === "warning" ? "Fix soon" : "Worth a look"}
            </Badge>{" "}
            <a href={page.url} rel="noreferrer" target="_blank" translate="no">
              {page.path}
            </a>{" "}
            <small>
              {page.problems
                .map((problem) => `${problem.label} in ${formatPercent(problem.share)} of sessions`)
                .join(", ")}{" "}
              ({formatCount(page.sessions)} {forCount(page.sessions, "session", "sessions")}). {page.fix}
            </small>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ClarityPanel({ reportId }) {
  const queryClient = useQueryClient();
  const key = ["clarity", reportId];
  const status = useQuery({ queryKey: key, queryFn: () => call(base(reportId)) });
  const [state, setState] = useState({ busy: false, message: "", tone: "" });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: key }),
      queryClient.invalidateQueries({ queryKey: ["real-visitors", reportId] })
    ]);
  async function syncNow() {
    setState({ busy: true, message: "", tone: "" });
    try {
      const result = await call(`${base(reportId)}/sync`, { method: "POST", body: {} });
      setState({ busy: false, tone: result.warning ? "error" : "good", message: result.warning || "Imported." });
    } catch (failure) {
      setState({ busy: false, tone: "error", message: failure.message });
    }
    await refresh();
  }
  async function disconnect() {
    await call(base(reportId), { method: "DELETE" }).catch((error) => toast(error.message, { tone: "error" }));
    setState({ busy: false, message: "", tone: "" });
    await refresh();
  }
  async function saved(warning) {
    setState({
      busy: false,
      tone: warning ? "error" : "good",
      message: warning || "Connected. Today’s numbers are in."
    });
    await refresh();
  }
  const data = status.data;
  if (status.isError) return <PanelLoadError query={status} title="Microsoft Clarity" />;
  if (!data) return null;
  const connection = data.connection;
  const summary = data.summary;
  const live = data.connected && connection?.status === "active";
  return (
    <section className="log-analysis-panel" aria-labelledby="clarity-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Microsoft Clarity</p>
        <h2 id="clarity-heading">Pages that frustrate visitors, and visits from AI answers</h2>
        <p>
          Connect your free Clarity project and we import its numbers each day, so history builds past Clarity’s 3-day
          limit. We read totals only, never recordings or anything about a single visitor.
        </p>
      </div>
      {!data.available && <p className="quiet-note">Microsoft Clarity imports are switching on soon.</p>}
      {data.available && data.connected && (
        <>
          <p className="cms-edge-actions">
            <strong>Clarity</strong> <span translate="no">{connection.tokenHint}</span>
            {live && (
              <BusyButton
                className="app-button-secondary"
                disabled={state.busy || connection.callsLeftToday < 2}
                onClick={syncNow}
                type="button"
              >
                {state.busy ? "Importing…" : "Import now"}
              </BusyButton>
            )}
            <button ref={handOnFocus} className="action-link" onClick={disconnect} type="button">
              Disconnect
            </button>
          </p>
          <small>
            {connection.lastSyncAt ? <>Last imported {stamp(connection.lastSyncAt)}. </> : "Not imported yet. "}
            {connection.callsLeftToday < 2
              ? "Today’s exports are used up; the next import runs tomorrow."
              : "Imports run once a day."}
          </small>
          {connection.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
        </>
      )}
      {data.available && (!data.connected || connection?.status === "needs_reconnect") && (
        <ConnectClarity onSaved={saved} reconnect={data.connected} reportId={reportId} />
      )}
      {state.message && <StatusMessage tone={state.tone}>{state.message}</StatusMessage>}
      {live && summary?.daysImported > 0 && (
        <div aria-live="polite">
          <p className="quiet-note">
            {summary.daysImported === 1
              ? `One day imported (${formatDay(summary.to)}).`
              : `${summary.daysImported} days imported, ${formatDay(summary.from)} to ${formatDay(summary.to)}.`}
          </p>
          <div className="report-delta-metrics" aria-label="Clarity totals">
            <Metric label="Sessions" value={formatCount(summary.sessions)} />
            <Metric label="From AI answers" value={formatCount(summary.ai.sessions)} />
            <Metric label="Pages to fix" value={formatCount(summary.problems.length)} />
          </div>
          <AiSessions ai={summary.ai} sessions={summary.sessions} />
          <Problems problems={summary.problems} />
        </div>
      )}
    </section>
  );
}
