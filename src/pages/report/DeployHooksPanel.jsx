import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { CopyButton } from "../../components/CopyButton.jsx";
import StatusMessage from "../../StatusMessage.jsx";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { Link } from "../../lib/router.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { settleField } from "../../lib/settle-field.js";

const TABS = [
  { key: "vercel", label: "Vercel" },
  { key: "netlify", label: "Netlify" }
];

const STEPS = {
  vercel: [
    "In Vercel, open your team’s Settings, then Webhooks, and choose Create webhook.",
    "Pick the Deployment succeeded event and the project for this site.",
    "Paste the URL below as the endpoint and create it.",
    "Copy the secret Vercel shows and save it here, so we only accept deploys Vercel signed."
  ],
  netlify: [
    "In Netlify, open the site, then Site configuration, Notifications, Deploy notifications.",
    "Choose Add notification, then HTTP POST request.",
    "Pick the Deploy succeeded event and paste the URL below.",
    "Optional: enter a JWS secret token there and save the same secret here, so we only accept signed deploys."
  ]
};

const SECRET_LABEL = { vercel: "Vercel webhook secret", netlify: "Netlify JWS secret token" };

async function call(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

function DeltaSummary({ delta, reportId }) {
  if (!delta) return null;
  if (delta.servedError)
    return (
      <p>
        <strong>Last deploy audit:</strong> not scored. We got an error page instead of the site:{" "}
        {delta.servedError.title}. {delta.servedError.nextStep}{" "}
        {reportId && <Link to={`/beta/reports/${encodeURIComponent(reportId)}`}>Open that report</Link>}
      </p>
    );
  const change =
    delta.firstRun || delta.scoreBefore === null
      ? `Score ${delta.scoreNow ?? "–"}`
      : `Score ${delta.scoreBefore} → ${delta.scoreNow} (${delta.scoreDelta > 0 ? "+" : ""}${delta.scoreDelta})`;
  return (
    <div>
      <p>
        <strong>Last deploy audit:</strong> {change}.{" "}
        {delta.firstRun ? (
          "This was the first audit, so there is nothing to compare yet."
        ) : (
          <>
            {delta.newCritical.length} new critical, {delta.fixedCount || 0} fixed.
          </>
        )}{" "}
        {reportId && <Link to={`/beta/reports/${encodeURIComponent(reportId)}`}>Open that report</Link>}
      </p>
      {delta.newCritical.length > 0 && (
        <ul>
          {delta.newCritical.map((title) => (
            <li key={title}>{title}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DeployHooksPanel({ reportId }) {
  const queryClient = useQueryClient();
  const key = ["deploy-hook", reportId];
  const base = `/api/reports/${encodeURIComponent(reportId)}/deploy-hook`;
  const status = useQuery({ queryKey: key, queryFn: () => call(base) });
  const [tab, setTab] = useState("vercel");
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [state, setState] = useState({ message: "", tone: "" });
  const refresh = () => queryClient.invalidateQueries({ queryKey: key });
  async function run(action, success) {
    setState({ message: "", tone: "" });
    try {
      const result = await action();
      if (success) setState({ message: success, tone: "good" });
      await refresh();
      return result;
    } catch (failure) {
      setState({ message: failure.message, tone: "error" });
      return null;
    }
  }
  const createUrl = async () => {
    const result = await run(() => call(base, { method: "POST", body: {} }));
    if (result) setUrl(result.url);
  };
  const saveSecret = async (event) => {
    event.preventDefault();
    const saved = await run(
      () => call(`${base}/secret`, { method: "PUT", body: { provider: tab, secret } }),
      secret ? "Secret saved. Unsigned deploys are now turned away." : "Secret removed."
    );
    if (saved !== null) settleField(setSecret, secret, "");
  };
  const remove = () => run(() => call(base, { method: "DELETE" }), "Deploy hook removed.").then(() => setUrl(""));
  if (status.isError) return <PanelLoadError query={status} title="Audit this site each time you ship" />;
  if (!status.data) return null;
  const { included, monitored, hook, secretsAvailable } = status.data;
  return (
    <section className="log-analysis-panel" aria-labelledby="deploy-hooks-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">After every deploy</p>
        <h2 id="deploy-hooks-heading">Audit this site each time you ship</h2>
        <p>
          When Vercel or Netlify finishes a production deploy, we rerun this site’s audit and post what changed to your
          alert channels: the score change, new critical problems and what got fixed. At most once every 10 minutes.
        </p>
      </div>
      {!included && <p>Deploy-triggered audits come with the Pro and Agency Workspace plans.</p>}
      {included && !monitored && <p>Turn on monitoring for this site first, then add a deploy hook.</p>}
      {included && monitored && (
        <>
          <div className="report-tabs" role="tablist" aria-label="Deploy platform">
            {TABS.map((item) => (
              <button
                aria-selected={tab === item.key}
                key={item.key}
                onClick={() => setTab(item.key)}
                role="tab"
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
          <ol>
            {STEPS[tab].map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          {url ? (
            <p>
              <code>{url}</code> <CopyButton value={url} />
              <br />
              <small>Copy it now. For safety we show it only once.</small>
            </p>
          ) : (
            <button className="app-button-secondary" onClick={createUrl} type="button">
              {hook ? "Get a new URL (the old one stops working)" : "Create my deploy hook URL"}
            </button>
          )}
          {hook && secretsAvailable && (
            <form className="content-score-form" onSubmit={saveSecret}>
              <label>
                {SECRET_LABEL[tab]}
                {hook.hasSecret[tab] ? " (saved)" : ""}
                <input
                  autoComplete="off"
                  onChange={(event) => setSecret(event.target.value)}
                  type="password"
                  value={secret}
                />
              </label>
              <button className="app-button-secondary" type="submit">
                {secret ? "Save secret" : hook.hasSecret[tab] ? "Remove secret" : "Save secret"}
              </button>
            </form>
          )}
          {hook && (
            <p>
              Last deploy received:{" "}
              {hook.lastDeployAt ? (
                <>
                  {new Date(hook.lastDeployAt).toLocaleString()} from{" "}
                  {hook.lastDeployProvider === "netlify" ? "Netlify" : "Vercel"}. {hook.lastDeployResult || ""}
                </>
              ) : (
                "none yet."
              )}{" "}
              <button ref={handOnFocus} className="action-link" onClick={remove} type="button">
                Remove deploy hook
              </button>
            </p>
          )}
          {hook && <DeltaSummary delta={hook.lastDelta} reportId={hook.lastReportId} />}
        </>
      )}
      {state.message && <StatusMessage tone={state.tone}>{state.message}</StatusMessage>}
    </section>
  );
}
