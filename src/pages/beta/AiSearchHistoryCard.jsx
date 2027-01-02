import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatCount, hostKey } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { clearAiSearchPerformance, fetchAiSearchPerformance, importAiSearchPerformance } from "../../lib/requests.js";
import { busyControl } from "../../lib/busy-control.js";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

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
    onSuccess: () => {
      clear.reset();
      return queryClient.invalidateQueries({ queryKey: queryKeys.aiSearchPerformance(host) });
    }
  });
  const clear = useMutation({
    mutationFn: () => clearAiSearchPerformance(host, source.key),
    onSuccess: () => {
      upload.reset();
      return queryClient.invalidateQueries({ queryKey: queryKeys.aiSearchPerformance(host) });
    }
  });
  const id = `ai-search-${source.key}-file`;
  const latest = history?.latest;
  const months = (history?.monthly || []).slice(-12);
  const notes = upload.isSuccess ? { ...upload.data.analysis, kept: upload.data.saved.kept } : latest;
  return (
    <div className="ai-search-source">
      <h3>{source.label}</h3>
      {history?.api ? (
        <p className="app-card-subtle">
          {`Pulled from your connected Search Console every day: ${formatCount(history.api.days)} ${forCount(history.api.days, "day", "days")}, ${history.api.first} to ${history.api.last}. Imports only fill days the daily pull has not reached.`}
        </p>
      ) : (
        <p className="app-card-subtle">{source.how}</p>
      )}
      <input
        accept={source.accept}
        className="visually-hidden"
        id={id}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) upload.mutate(file);
          event.target.value = "";
        }}
        type="file"
        {...busyControl(upload.isPending)}
      />
      <label className="app-button-secondary" htmlFor={id}>
        {upload.isPending ? "Reading…" : latest ? "Import a newer export" : "Import an export"}
      </label>
      {(history?.days > 0 || latest) && (
        <span ref={handOnFocus}>
          <ConfirmButton
            confirmLabel={`Clear all ${source.key === "bing" ? "Bing" : "Search Console"} AI data for ${host}`}
            disabled={clear.isPending || upload.isPending}
            label="Clear imported data"
            onConfirm={() => clear.mutate()}
          />
        </span>
      )}
      {upload.error && <StatusMessage tone="error">{upload.error.message}</StatusMessage>}
      {clear.error && <StatusMessage tone="error">{clear.error.message}</StatusMessage>}
      {clear.isSuccess && (
        <StatusMessage tone="success">{`Cleared ${formatCount(clear.data.cleared.days)} ${forCount(clear.data.cleared.days, "day", "days")}. Import the right export to start again.`}</StatusMessage>
      )}
      {upload.isSuccess && (
        <StatusMessage tone="success">
          {forCount(upload.data.saved.days, "Saved 1 day.", `Saved ${formatCount(upload.data.saved.days)} days.`)}
        </StatusMessage>
      )}
      {notes && <ImportNotes analysis={notes} />}
      {history?.days > 0 && (
        <>
          <div className="performance-grid">
            <Metric label="Days kept" value={formatCount(history.days)} />
            <Metric label="From" value={history.first} />
            <Metric label="To" value={history.last} />
            {history.estimatedDays > 0 && <Metric label="Estimated days" value={formatCount(history.estimatedDays)} />}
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
                {`Compared with all Search Console traffic on the same ${formatCount(history.share.days)} ${forCount(history.share.days, "day", "days")}. `}
                {history.share.partDaysLeftOut > 0 && (
                  <>
                    Leaves out {formatCount(history.share.partDaysLeftOut)}{" "}
                    {forCount(history.share.partDaysLeftOut, "part-day", "part-days")} from 24-hour exports.{" "}
                  </>
                )}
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

const SPREAD = {
  week: "This export has one total per week, so each week was spread evenly over its days and marked as estimated. Switch the report to daily before exporting for exact days.",
  month:
    "This export has one total per month, so each month was spread evenly over its days and marked as estimated. Switch the report to daily before exporting for exact days.",
  range:
    "This export has one total per date range, so each range was spread evenly over its days and marked as estimated. Switch the report to daily before exporting for exact days."
};

function ImportNotes({ analysis }) {
  const lines = [];
  if (analysis.periodUnclear)
    lines.push(
      "This export compares periods, but which one is current couldn't be told, so the first column was imported. Export a single period to be sure."
    );
  else if (analysis.previousPeriodSkipped)
    lines.push("This export compares two periods, so only the current one was imported.");
  if (analysis.partialDays)
    lines.push(
      "A 24-hour export covers parts of two days, so only days with no data yet were saved. Export the daily view for whole days."
    );
  if (SPREAD[analysis.spreadFrom]) lines.push(SPREAD[analysis.spreadFrom]);
  if (analysis.looksWeekly)
    lines.push(
      "These dates fall whole weeks apart, so this may be a weekly export. Each row was saved as one day. If it is weekly, switch the report to daily and export again."
    );
  return (
    <>
      {lines.map((line) => (
        <p className="app-card-subtle" key={line}>
          {line}
        </p>
      ))}
      {analysis.kept > 0 && !analysis.partialDays && (
        <p className="app-card-subtle">
          {formatCount(analysis.kept)} {forCount(analysis.kept, "day", "days")} already had exact numbers, so{" "}
          {forCount(analysis.kept, "it was", "they were")} kept.
        </p>
      )}
    </>
  );
}

const shareText = (value) => (value === null || value === undefined ? "–" : `${value}%`);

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
          <h2 id="ai-search-history-title">
            AI search history <HelpLink article="ai-search-history" label="AI search history" />
          </h2>
          <p className="app-card-subtle">
            Google’s AI numbers come from your connected Search Console every day. Bing’s API has no AI report, so
            import its export here, or a Google export for a site without a Google connection. Each day is kept after
            Google drops it at 16 months. A daily export replaces the same days; weekly, monthly and 24-hour exports
            only fill days that have no exact numbers yet.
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
        <LoadError error={history.error} onRetry={() => history.refetch()} />
      ) : (
        SOURCES.map((source) => (
          <SourceBlock history={history.data[source.key]} host={host} key={source.key} source={source} />
        ))
      )}
    </section>
  );
}
