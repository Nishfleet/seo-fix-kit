import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, hostKey } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAiSearchPerformance, importAiSearchPerformance } from "../../lib/requests.js";

const SOURCES = [
  {
    key: "google",
    label: "Search Console generative AI report",
    metric: "impressions",
    accept: ".csv,.xlsx,.zip,text/csv",
    how: "In Search Console, open Performance, then Generative AI, pick a date range and choose Export (CSV, Excel or the zip)."
  },
  {
    key: "bing",
    label: "Bing AI Performance",
    metric: "citations",
    accept: ".csv,.tsv,.txt,text/csv",
    how: "In Bing Webmaster Tools, open AI Performance and export it as CSV."
  }
];

function SourceBlock({ host, source, history }) {
  const queryClient = useQueryClient();
  const upload = useMutation({
    mutationFn: (/** @type {File} */ file) => importAiSearchPerformance(host, source.key, file),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.aiSearchPerformance(host) })
  });
  const id = `ai-search-${source.key}-file`;
  const latest = history?.latest;
  const months = (history?.monthly || []).slice(-12);
  return (
    <div className="ai-search-source">
      <h3>{source.label}</h3>
      <p className="app-card-subtle">{source.how}</p>
      <input
        accept={source.accept}
        className="visually-hidden"
        disabled={upload.isPending}
        id={id}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload.mutate(file);
          event.target.value = "";
        }}
        type="file"
      />
      <label className="app-button-secondary" htmlFor={id}>
        {upload.isPending ? "Reading…" : latest ? "Import a newer export" : "Import an export"}
      </label>
      {upload.error && <StatusMessage tone="error">{upload.error.message}</StatusMessage>}
      {upload.isSuccess && (
        <StatusMessage tone="success">{`Saved ${formatCount(upload.data.saved.days)} days.`}</StatusMessage>
      )}
      {upload.isSuccess && upload.data.analysis?.previousPeriodSkipped && (
        <p className="app-card-subtle">This export compares two periods, so only the current one was imported.</p>
      )}
      {upload.isSuccess && upload.data.analysis?.spreadFrom && (
        <p className="app-card-subtle">
          {upload.data.analysis.spreadFrom === "month"
            ? "This export has one total per month, so each month was spread evenly over its days. Switch the report to daily before exporting for exact days."
            : "This export has one total per week, so each week was spread evenly over its days. Switch the report to daily before exporting for exact days."}
        </p>
      )}
      {history?.days > 0 && (
        <>
          <div className="performance-grid">
            <Metric label="Days kept" value={formatCount(history.days)} />
            <Metric label="From" value={history.first} />
            <Metric label="To" value={history.last} />
          </div>
          <p className="app-card-subtle">
            {`AI ${source.metric} by month: `}
            {months.map((row) => `${row.month} ${formatCount(row[source.metric])}`).join(" · ")}
          </p>
          {history.share && (
            <>
              <div className="performance-grid">
                <Metric label="Share of impressions" value={shareText(history.share.impressionShare)} />
                <Metric label="Share of clicks" value={shareText(history.share.clickShare)} />
                <Metric
                  label="AI click rate"
                  value={`${shareText(history.share.aiCtr)} vs ${shareText(history.share.searchCtr)} overall`}
                />
              </div>
              <p className="app-card-subtle">
                {`Compared with all Search Console traffic on the same ${formatCount(history.share.days)} days. `}
                {history.share.monthly
                  .slice(-6)
                  .map((row) => `${row.month} ${shareText(row.impressionShare)} of impressions`)
                  .join(" · ")}
              </p>
            </>
          )}
        </>
      )}
      {latest?.pages?.length > 0 && (
        <details>
          <summary>Top pages in the latest import</summary>
          <ul>
            {latest.pages.slice(0, 10).map((row) => (
              <li key={row.key}>
                {row.key} <small>{formatCount(row.impressions ?? row.citations)}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {latest?.queries?.length > 0 && source.key === "bing" && (
        <details>
          <summary>Top grounding queries in the latest import</summary>
          <ul>
            {latest.queries.slice(0, 10).map((row) => (
              <li key={row.key}>
                {row.key} <small>{formatCount(row.citations)}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {latest?.countries?.length > 0 && (
        <p className="app-card-subtle">
          {`Top countries: ${latest.countries
            .slice(0, 5)
            .map((row) => `${row.key} ${formatCount(row.impressions)}`)
            .join(" · ")}`}
        </p>
      )}
    </div>
  );
}

const shareText = (value) => (value === null || value === undefined ? "—" : `${value}%`);

export function AiSearchHistoryCard({ sites = [] }) {
  const hosts = [...new Set(sites.filter((site) => site.status === "verified").map((site) => hostKey(site.host)))];
  const [picked, setPicked] = useState("");
  const host = hosts.includes(picked) ? picked : hosts[0] || "";
  const history = useQuery({
    queryKey: queryKeys.aiSearchPerformance(host),
    queryFn: () => fetchAiSearchPerformance(host),
    enabled: Boolean(host),
    retry: false
  });
  if (!hosts.length) return null;
  if (history.error?.status === 402 || history.data?.locked) return null;
  return (
    <section className="app-card" aria-labelledby="ai-search-history-title">
      <div className="app-card-head">
        <div>
          <h2 id="ai-search-history-title">AI search history</h2>
          <p className="app-card-subtle">
            Google’s Search Console API and Bing’s API don’t include their AI reports, so import the exports here. Each
            day is kept after Google drops it at 16 months, and importing the same days again replaces them.
          </p>
        </div>
        {hosts.length > 1 && (
          <div className="app-card-actions">
            <label className="visually-hidden" htmlFor="ai-search-site">
              Site
            </label>
            <select id="ai-search-site" onChange={(event) => setPicked(event.target.value)} value={host}>
              {hosts.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      {history.isPending ? (
        <SkeletonRows rows={3} />
      ) : history.error ? (
        <LoadError message={history.error.message} onRetry={() => history.refetch()} />
      ) : (
        SOURCES.map((source) => (
          <SourceBlock history={history.data[source.key]} host={host} key={source.key} source={source} />
        ))
      )}
    </section>
  );
}
