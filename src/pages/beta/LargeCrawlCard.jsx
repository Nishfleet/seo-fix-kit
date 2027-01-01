import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatDate } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchLargeCrawl, fetchLargeCrawls, startLargeCrawl } from "../../lib/requests.js";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { forCount } from "../../../shared/for-count.js";

const RUNNING = new Set(["queued", "running", "retrying"]);
const number = (value) => Number(value || 0).toLocaleString("en-US");
const tone = { critical: "bad", warning: "warn", notice: "neutral" };

export function LargeCrawlCard({ sites = [] }) {
  const queryClient = useQueryClient();
  const verified = sites.filter((site) => site.status === "verified");
  const [host, setHost] = useState("");
  const list = useQuery({
    queryKey: queryKeys.largeCrawls,
    queryFn: fetchLargeCrawls,
    refetchInterval: (query) =>
      (query.state.data?.largeCrawls || []).some((crawl) => RUNNING.has(crawl.status)) ? 30_000 : false
  });
  const latest = list.data?.largeCrawls?.[0];
  const detail = useQuery({
    queryKey: queryKeys.largeCrawl(latest?.id || ""),
    queryFn: () => fetchLargeCrawl(latest.id),
    enabled: Boolean(latest?.id)
  });
  const allowance = list.data?.allowance;
  const start = useMutation({
    mutationFn: startLargeCrawl,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.largeCrawls })
  });
  if (!verified.length && !latest) return null;
  const crawl = detail.data?.largeCrawl || latest;
  const summary = detail.data?.largeCrawl?.siteSummary;
  const chosen = host || verified[0]?.host || "";
  const left = allowance?.crawlsPerMonth ? Math.max(allowance.crawlsPerMonth - allowance.usedThisMonth, 0) : null;
  const counts = crawl?.progress || {};
  const progress = Math.min(100, Number(counts.renderedPercent || 0));

  return (
    <section className="app-card large-crawl-card" aria-labelledby="large-crawl-title">
      <div className="app-card-head">
        <div>
          <h2 id="large-crawl-title">Large crawl</h2>
          <p className="app-card-subtle">
            Render every page of a big site in the background, following links from page to page, and see each problem
            counted across the whole site.
          </p>
        </div>
        {allowance && !allowance.included && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              Get Pro for 10,000 pages
            </a>
          </div>
        )}
      </div>
      {list.isPending && <SkeletonRows rows={1} label="Loading your large crawls" />}
      {list.isError && <LoadError error={list.error} onRetry={() => list.refetch()} />}
      {allowance?.included && (
        <p className="app-card-text">
          {allowance.planLabel ? <>{allowance.planLabel}: </> : ""}up to {number(allowance.pagesPerCrawl)}{" "}
          {forCount(allowance.pagesPerCrawl, "page", "pages")} a crawl
          {left !== null ? (
            <>
              , {left} of {allowance.crawlsPerMonth} {forCount(allowance.crawlsPerMonth, "crawl", "crawls")} left this
              month.
            </>
          ) : (
            "."
          )}
        </p>
      )}
      {allowance?.included && verified.length > 0 && (
        <form
          className="site-claim-form"
          onSubmit={(event) => {
            event.preventDefault();
            start.mutate({ url: `https://${chosen}/`, targetPages: allowance.pagesPerCrawl });
          }}
        >
          <label htmlFor="large-crawl-site">Site to crawl</label>
          <div className="audit-row">
            <select id="large-crawl-site" onChange={(event) => setHost(event.target.value)} value={chosen}>
              {verified.map((site) => (
                <option key={site.host} value={site.host}>
                  {site.host}
                </option>
              ))}
            </select>
            <BusyButton disabled={start.isPending || left === 0 || RUNNING.has(latest?.status)} type="submit">
              {start.isPending ? "Starting…" : RUNNING.has(latest?.status) ? "Crawl running" : "Start large crawl"}
            </BusyButton>
          </div>
        </form>
      )}
      {start.error && <StatusMessage tone="error">{start.error.message}</StatusMessage>}
      {crawl && (
        <div className="large-crawl-latest">
          <div className="site-row-title">
            <h3>{crawl.targetHost || crawl.targetUrl}</h3>
            {RUNNING.has(crawl.status) ? (
              <Badge tone="warn">Crawling</Badge>
            ) : crawl.status === "ready_to_merge" || crawl.status === "completed" ? (
              <Badge tone="good">Done</Badge>
            ) : crawl.status === "failed" ? (
              <Badge tone="bad">Stopped</Badge>
            ) : (
              <Badge>{crawl.status}</Badge>
            )}
            {crawl.createdAt && <span className="app-progress-label">Started {formatDate(crawl.createdAt)}</span>}
          </div>
          {crawl.status === "failed" && crawl.error && <StatusMessage tone="error">{crawl.error}</StatusMessage>}
          {RUNNING.has(crawl.status) && (
            <>
              <span className="app-progress-label">
                {number(counts.renderedUrlCount)} of {number(counts.frontierUrlCount)}{" "}
                {forCount(counts.frontierUrlCount, "page", "pages")} found so far
              </span>
              <div className="app-progress" aria-hidden="true">
                <span style={{ width: `${progress}%` }} />
              </div>
            </>
          )}
          {summary && summary.pagesChecked > 0 && (
            <>
              <section className="app-stats" aria-label="Large crawl summary">
                <Metric label="Pages checked" value={number(summary.pagesChecked)} />
                <Metric
                  label="Critical"
                  tone={summary.critical ? "critical" : undefined}
                  value={number(summary.critical)}
                />
                <Metric label="Warnings" value={number(summary.warning)} />
                <Metric label="Notices" value={number(summary.notice)} />
              </section>
              <ul className="site-list">
                {summary.issues.map((issue) => (
                  <li className="site-row" key={issue.id}>
                    <div>
                      <div className="site-row-title">
                        <h3>{issue.title}</h3>
                        <Badge tone={tone[issue.severity]}>
                          {number(issue.count)} {forCount(issue.count, "page", "pages")}
                        </Badge>
                      </div>
                      <p>{issue.fix}</p>
                    </div>
                    <div className="site-row-actions">
                      <DownloadLink
                        className="app-button-secondary"
                        href={`/api/large-crawls/${encodeURIComponent(crawl.id)}/issues/${issue.id}.csv`}
                      >
                        Download pages
                      </DownloadLink>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
