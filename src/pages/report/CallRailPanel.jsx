import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { Metric } from "../../components/Metric.jsx";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { callRailReportQuery } from "./report-view-queries.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleForm } from "../../lib/settle-field.js";
import { toast } from "../../lib/toast.js";

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

const stamp = (value) =>
  value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "";

function ConnectCallRail({ onSaved }) {
  const checks = useFieldErrors();
  const keyId = useId();
  const accountId = useId();
  const [form, setForm] = useState({ apiKey: "", accountId: "", companyId: "" });
  const [choices, setChoices] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function check(next) {
    setBusy(true);
    setError("");
    try {
      const result = await call("/api/callrail/check", { method: "POST", body: next });
      setChoices(result);
      settleForm(setForm, next, { accountId: result.accountId || next.accountId });
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  async function submit(event) {
    event.preventDefault();
    if (!choices || !form.accountId) return check(form);
    setBusy(true);
    setError("");
    try {
      await call("/api/callrail", { method: "POST", body: form });
      onSaved();
    } catch (failure) {
      setError(failure.message);
    }
    setBusy(false);
  }
  return (
    <form {...checks.formProps} className="content-score-form" onSubmit={checks.guard(submit)}>
      <label>
        CallRail API key
        <input
          {...checks.fieldProps(keyId, "CallRail API key")}
          autoComplete="off"
          onChange={(event) => {
            setChoices(null);
            setForm({ apiKey: event.target.value, accountId: "", companyId: "" });
          }}
          required
          type="password"
          value={form.apiKey}
        />
      </label>
      {checks.errorFor(keyId)}
      <small>In CallRail, open Settings, then API keys, and create a v3 key. We only read calls.</small>
      {choices?.accounts?.length > 1 && (
        <>
          <label>
            Account
            <select
              {...checks.fieldProps(accountId, "Account")}
              onChange={(event) => {
                const picked = { ...form, accountId: event.target.value, companyId: "" };
                setForm(picked);
                check(picked);
              }}
              required
              value={form.accountId}
              {...busyControl(busy)}
            >
              <option value="">Pick an account</option>
              {choices.accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name || account.id}
                </option>
              ))}
            </select>
          </label>
          {checks.errorFor(accountId)}
        </>
      )}
      {choices?.companies?.length > 1 && (
        <label>
          Company (optional)
          <select onChange={(event) => setForm({ ...form, companyId: event.target.value })} value={form.companyId}>
            <option value="">All companies</option>
            {choices.companies.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name || company.id}
              </option>
            ))}
          </select>
        </label>
      )}
      <BusyButton className="app-button-secondary" disabled={busy} type="submit">
        {busy ? "Checking…" : choices && form.accountId ? "Connect" : "Check key"}
      </BusyButton>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </form>
  );
}

export default function CallRailPanel() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: ["callrail"], queryFn: () => call("/api/callrail") });
  const [state, setState] = useState({ busy: false, message: "", tone: "" });
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["callrail"] }),
      queryClient.invalidateQueries({ queryKey: ["callrail-report"] })
    ]);
  async function syncNow() {
    setState({ busy: true, message: "", tone: "" });
    try {
      const result = await call("/api/callrail/sync", { method: "POST", body: {} });
      setState({
        busy: false,
        tone: "good",
        message: result.complete ? "Calls are up to date." : "Imported a batch. The rest arrives with the daily sync."
      });
    } catch (failure) {
      setState({ busy: false, tone: "error", message: failure.message });
    }
    await refresh();
  }
  async function disconnect() {
    await call("/api/callrail", { method: "DELETE" }).catch((error) => toast(error.message, { tone: "error" }));
    await refresh();
  }
  const data = status.data;
  if (status.isError) return <PanelLoadError query={status} title="Calls from CallRail" />;
  if (!data) return null;
  const connection = data.connection;
  return (
    <section className="log-analysis-panel" aria-labelledby="callrail-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Calls from CallRail</p>
        <h2 id="callrail-heading">Count phone calls as leads</h2>
        <p>
          Each day we import how many calls each landing page brought in, and whether they came from organic search. We
          store counts only, never phone numbers or names.
        </p>
      </div>
      {!data.available && <p className="quiet-note">CallRail calls are switching on soon.</p>}
      {data.available && !data.paid && (
        <p className="quiet-note">Calls from CallRail come with a Fix Pack, Pro or Agency Workspace.</p>
      )}
      {data.available && data.paid && connection && (
        <>
          <p className="cms-edge-actions">
            <strong>CallRail</strong> <span>{connection.label}</span>
            <BusyButton className="app-button-secondary" disabled={state.busy} onClick={syncNow} type="button">
              {state.busy ? "Syncing…" : "Sync now"}
            </BusyButton>
            <button ref={handOnFocus} className="action-link" onClick={disconnect} type="button">
              Disconnect
            </button>
          </p>
          <small>
            {connection.lastSyncAt ? <>Last synced {stamp(connection.lastSyncAt)}.</> : "First sync is running."}
          </small>
          {connection.lastError && <StatusMessage tone="error">{connection.lastError}</StatusMessage>}
        </>
      )}
      {data.available && data.paid && !connection && <ConnectCallRail onSaved={refresh} />}
      {state.message && <StatusMessage tone={state.tone}>{state.message}</StatusMessage>}
    </section>
  );
}

export function CallRailProofPanel({ reportId }) {
  const report = useQuery(callRailReportQuery(reportId));
  const data = report.data;
  if (!data?.connected || data.locked) return null;
  return (
    <section className="report-delta-panel" aria-labelledby="callrail-proof-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Calls from CallRail</p>
        <h2 id="callrail-proof-heading">
          {data.totals.organic === 1 ? (
            "1 call from organic search"
          ) : (
            <>{data.totals.organic.toLocaleString("en-US")} calls from organic search</>
          )}
        </h2>
        <p>
          Last {data.windowDays} {forCount(data.windowDays, "day", "days")}, by the page the caller landed on.
        </p>
      </div>
      <div className="report-delta-metrics" aria-label="Calls from CallRail">
        <Metric label="All calls" value={data.totals.calls} />
        <Metric label="Organic calls" value={data.totals.organic} />
        <Metric label="First-time callers" value={data.totals.firstTime} />
        <Metric label="Qualified leads" value={data.totals.qualified} />
      </div>
      {data.fixes.length > 0 && (
        <div>
          <h3>Organic calls before and after the fixes</h3>
          <TableExport
            filename="calls-before-after-fixes"
            label="calls before and after fixes"
            rows={[
              ["Page", "Days compared", "Calls before", "Calls since"],
              ...data.fixes.map((fix) => [fix.path, fix.days, fix.before, fix.after])
            ]}
          />
          <ul>
            {data.fixes.map((fix) => (
              <li key={fix.path}>
                <b>{fix.path}</b>{" "}
                {fix.days ? (
                  <>
                    {fix.before} in the {fix.days} {forCount(fix.days, "day", "days")} before, {fix.after} in the{" "}
                    {fix.days} {forCount(fix.days, "day", "days")} since
                  </>
                ) : (
                  "Fixed today. Check back in a week."
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.pages.length > 0 ? (
        <div>
          <h3>Organic calls per page</h3>
          <TableExport
            filename="organic-calls-by-page"
            label="organic calls per page"
            rows={[
              ["Page", "Calls", "First-time callers", "Qualified"],
              ...data.pages.map((page) => [page.path, page.calls, page.firstTime, page.qualified])
            ]}
          />
          <ul>
            {data.pages.map((page) => (
              <li key={page.path}>
                <b>{page.path}</b> {page.calls} {forCount(page.calls, "call", "calls")}, {page.firstTime} first-time,{" "}
                {page.qualified} qualified
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="quiet-note">No organic calls to this site in that time.</p>
      )}
    </section>
  );
}
