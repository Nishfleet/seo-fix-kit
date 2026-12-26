import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { Metric } from "../../components/Metric.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";

const PLATFORMS = [
  ["cloudflareWorker", "Cloudflare"],
  ["nginx", "nginx"]
];

async function readJson(path, init) {
  const { ok, payload } = await apiRequest(path, init);
  if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again."));
  return payload;
}

function Questions({ title, rows, filename }) {
  if (!rows?.length) return null;
  return (
    <details open>
      <summary>{title}</summary>
      <TableExport
        filename={filename}
        label={title}
        rows={[["Question", "Times asked"], ...rows.map((row) => [row.question, row.count])]}
      />
      <ul>
        {rows.slice(0, 10).map((row) => (
          <li key={row.question}>
            {row.question}{" "}
            <small>
              {formatCount(row.count)}×{row.agent ? <> · {row.agent}</> : ""}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function AgentDeskPanel({ reportId }) {
  const queryClient = useQueryClient();
  const path = `/api/reports/${encodeURIComponent(reportId)}/agent-desk`;
  const key = ["agent-desk", reportId];
  const desk = useQuery({ queryKey: key, queryFn: () => readJson(path) });
  const [platform, setPlatform] = useState("cloudflareWorker");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function change(method) {
    setError("");
    setBusy(true);
    try {
      queryClient.setQueryData(key, await readJson(path, { method, body: {} }));
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  const data = desk.data;
  const summary = data?.summary;
  return (
    <section className="log-analysis-panel" aria-labelledby="agent-desk-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Agent desk</p>
        <h2 id="agent-desk-heading">Let AI agents ask your site directly, and see what they ask</h2>
        <p>
          We host an MCP server, an /ask endpoint and an A2A agent card that answer only from your own pages. Agents get
          your facts straight from you, and every question they ask shows up here, including the ones no page answers.
        </p>
      </div>
      {desk.isPending && <SkeletonRows label="Loading the agent desk" />}
      {data && !data.enabled && data.included === false ? (
        <p className="quiet-note">
          {data.planMessage} <Link to="/beta/billing">See plans</Link>
        </p>
      ) : data?.enabled ? (
        <div aria-live="polite">
          <div className="performance-grid">
            <Metric label="Questions, 30 days" value={formatCount(summary?.total || 0)} />
            <Metric label="Answered from your pages" value={formatCount(summary?.answered || 0)} />
            <Metric label="Pages it answers from" value={formatCount(data.pages)} />
          </div>
          {summary?.agents?.length > 0 && (
            <p className="quiet-note">
              Asked by {summary.agents.map((row) => `${row.agent} (${formatCount(row.count)})`).join(", ")}.
            </p>
          )}
          <Questions
            title="Questions no page answers: write these next"
            rows={summary?.unanswered}
            filename="agent-desk-unanswered"
          />
          <Questions title="Most asked" rows={summary?.topQuestions} filename="agent-desk-questions" />
          <details>
            <summary>Put the desk on your own domain</summary>
            <p className="quiet-note">
              Route /ask, /mcp, /a2a and the two well-known cards on your domain to the desk. Agents look for them
              there.
            </p>
            <div className="severity-filter" role="group" aria-label="Where your site runs">
              {PLATFORMS.map(([id, label]) => (
                <button aria-pressed={platform === id} key={id} onClick={() => setPlatform(id)} type="button">
                  {label}
                </button>
              ))}
            </div>
            <CodeBlock code={data[platform] || ""} />
            <p className="quiet-note">Check it: {data.check}</p>
          </details>
          <p className="quiet-note">
            Answers refresh with each audit{data.indexedAt ? <>; last on {data.indexedAt.slice(0, 10)}</> : ""}.
          </p>
          <BusyButton
            ref={handOnFocus}
            className="app-button-secondary"
            disabled={busy}
            onClick={() => change("DELETE")}
            type="button"
          >
            Turn the desk off
          </BusyButton>
        </div>
      ) : (
        data && (
          <BusyButton
            ref={handOnFocus}
            className="app-button-secondary"
            disabled={busy}
            onClick={() => change("POST")}
            type="button"
          >
            Turn on the agent desk
          </BusyButton>
        )
      )}
      {desk.error && <LoadError error={desk.error} onRetry={() => desk.refetch()} />}
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </section>
  );
}
