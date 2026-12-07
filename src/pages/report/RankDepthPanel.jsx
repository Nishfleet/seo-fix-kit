import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import { PanelLoadError } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import StatusMessage from "../../StatusMessage.jsx";
import { ChangeBadge, RankSpark } from "./RankTrackingPanel.jsx";

function pagePath(url) {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
}

function positionLabel(row) {
  if (row.position) return `#${row.position}`;
  if (row.searchConsole) return `About #${Math.round(row.searchConsole)} in Search Console`;
  return row.checkedAt ? `Not in top ${row.depth}` : "Not checked yet";
}

export default function RankDepthPanel({ reportId }) {
  const queryClient = useQueryClient();
  const path = `/api/reports/${encodeURIComponent(reportId)}/rank-depth`;
  const key = ["rank-depth", reportId];
  const loaded = useQuery({
    queryKey: key,
    queryFn: async () => {
      const { ok, payload } = await apiRequest(path);
      if (!ok || !payload.ok) throw new Error(apiErrorMessage(payload, "Positions didn’t load."));
      return payload.rankDepth;
    }
  });
  const [state, setState] = useState({ status: "idle", error: "" });
  const saving = useRef(false);
  const data = loaded.data;
  if (loaded.isError) return <PanelLoadError query={loaded} title="Google rankings" />;
  if (!data || !data.available || !data.rows.length) return null;

  async function toggle(event) {
    if (saving.current) return;
    saving.current = true;
    const daily = event.target.checked;
    setState({ status: "saving", error: "" });
    const { ok, payload } = await apiRequest(path, { method: "PUT", body: { daily } }).finally(() => {
      saving.current = false;
    });
    if (!ok || !payload.ok) {
      setState({ status: "error", error: apiErrorMessage(payload, "That didn’t save. Try again.") });
      return;
    }
    queryClient.setQueryData(key, payload.rankDepth);
    setState({ status: "idle", error: "" });
  }

  const beyond = data.rows.filter((row) => !(row.position > 0) && row.searchConsole > 10).length;
  const top10 = data.rows.filter((row) => row.position > 0 && row.position <= 10).length;
  return (
    <section className="rank-depth-panel" aria-labelledby="rank-depth-heading">
      <div className="section-heading">
        <p className="beta-eyebrow">Google rankings</p>
        <h2 id="rank-depth-heading">Where every keyword sits, not just the top 10</h2>
        <p>
          {data.plan.daily > 0 ? (
            <>
              Your {formatCount(data.plan.daily)} busiest keywords can be checked in Google every day, and the rest
              every week. Past the top 10, positions come free from Search Console. With daily checks on, a keyword that
              moves there gets an extra Google check that day.
            </>
          ) : (
            "Tracked keywords are checked in Google after each audit. Past the top 10, positions come free from Search Console."
          )}
        </p>
        {data.plan.daily > 0 && data.plan.daily < data.plan.addonDaily && (
          <p className="app-footnote">
            Need more? The {formatCount(data.plan.addonDaily)} daily keywords add-on is under{" "}
            <a href="/beta/billing">Billing</a>.
          </p>
        )}
      </div>
      <div className="rank-depth-metrics">
        <Metric label="In the top 10" value={formatCount(top10)} />
        <Metric label="Past the top 10" value={formatCount(beyond)} />
        <Metric label="Keywords tracked" value={formatCount(data.rows.length)} />
      </div>
      {data.plan.daily > 0 && (
        <label className="rank-depth-toggle">
          <input checked={data.daily.enabled} disabled={state.status === "saving"} onChange={toggle} type="checkbox" />
          Check my {formatCount(Math.min(data.plan.daily, data.rows.length))} busiest keywords every day
        </label>
      )}
      {state.status === "error" && <StatusMessage tone="error">{state.error}</StatusMessage>}
      <div className="search-performance-scroll">
        <table className="search-performance-table">
          <thead>
            <tr>
              <th scope="col">Keyword</th>
              <th scope="col">Position</th>
              <th scope="col">Ranking page</th>
              <th scope="col">Change</th>
              <th scope="col">Last 14 checks</th>
              <th scope="col">Checked</th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((row) => (
              <tr key={row.keyword}>
                <th scope="row">
                  {row.keyword}
                  {row.daily && <small className="rank-depth-daily"> · daily</small>}
                </th>
                <td>{positionLabel(row)}</td>
                <td>
                  {row.url ? (
                    <a href={row.url} rel="noopener noreferrer" target="_blank" title={row.url}>
                      {pagePath(row.url)}
                    </a>
                  ) : (
                    "—"
                  )}
                </td>
                <td>
                  <ChangeBadge change={row.change} />
                </td>
                <td>
                  <RankSpark history={row.history} keyword={row.keyword} />
                </td>
                <td>{row.checkedAt ? new Date(row.checkedAt).toLocaleDateString() : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
