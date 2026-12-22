import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import "../billing/settings.css";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { Metric } from "../../components/Metric.jsx";
import { hostKey, formatDate, formatShortDate, safeHostnameLabel } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchEmailPreferences, fetchReportsPage, saveEmailPreferences } from "../../lib/requests.js";
import { AuditWidgetCard } from "./AuditWidgetCard.jsx";
import {
  repairStatusLabel,
  statusLabel,
  auditJobDetail,
  auditScheduleDetail,
  expiryDetail,
  keyPageDetail,
  uptimeDetail
} from "../../lib/labels.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { WEBHOOK_EVENT_DETAILS, WEBHOOK_EVENTS } from "../../../shared/webhook-events.js";

const GoogleDataCard = lazy(() =>
  import("./GoogleDataCard.jsx").then((module) => ({ default: module.GoogleDataCard }))
);
const AiSearchHistoryCard = lazy(() =>
  import("./AiSearchHistoryCard.jsx").then((module) => ({ default: module.AiSearchHistoryCard }))
);
const BingWebmasterCard = lazy(() =>
  import("./BingWebmasterCard.jsx").then((module) => ({ default: module.BingWebmasterCard }))
);
const ClientReportRecipients = lazy(() =>
  import("./ClientReportRecipients.jsx").then((module) => ({ default: module.ClientReportRecipients }))
);
const LargeCrawlCard = lazy(() =>
  import("./LargeCrawlCard.jsx").then((module) => ({ default: module.LargeCrawlCard }))
);
const AnalyticsSourceCard = lazy(() =>
  import("./AnalyticsSourceCard.jsx").then((module) => ({ default: module.AnalyticsSourceCard }))
);
const HighLevelCard = lazy(() => import("./HighLevelCard.jsx").then((module) => ({ default: module.HighLevelCard })));
const BulkSites = lazy(() => import("./BulkSites.jsx").then((module) => ({ default: module.BulkSites })));
const MicrosoftAdsCard = lazy(() =>
  import("./MicrosoftAdsCard.jsx").then((module) => ({ default: module.MicrosoftAdsCard }))
);
const OpenaiAdsCard = lazy(() => import("./OpenaiAdsCard.jsx").then((module) => ({ default: module.OpenaiAdsCard })));

export function Overview({ accountData, auditPanel, message, status, onRetry }) {
  const metrics = accountData?.metrics || {};
  const reports = accountData?.recentReports || [];
  const primaryAction = accountData?.nextActions?.[0];
  const repairAgent = accountData?.repairAgent || {};
  const repairCounts = repairAgent.counts || {};
  const repairItems = repairAgent.nextItems || [];
  const sites = accountData?.sites || [];
  const schedules = accountData?.schedules || [];
  const verifiedCount = metrics.verifiedSites || sites.filter((site) => site.status === "verified").length;
  const monitorCount = metrics.monitors || schedules.length;
  const monitorLimit = metrics.monitorLimit ?? accountData?.monitoring?.limit ?? 5;
  const monitorLocked = accountData?.monitoring?.status === "plan_required" || monitorLimit === 0;
  const steps = [
    {
      done: reports.length > 0,
      title: "Run your first audit",
      detail: "Start with your homepage, pricing page or best-selling product page.",
      to: "#new-audit",
      cta: "Run audit"
    },
    {
      done: Number(metrics.repairItems || 0) > 0,
      title: "Review your fixes",
      detail: "Open a report to see each problem, its evidence and the fix.",
      to: reports[0]?.reportPath || "/beta/reports",
      cta: "Open report"
    },
    {
      done: verifiedCount > 0,
      title: "Add and verify your site",
      detail: "Add a DNS record or a small file to show you own it. Until then you can audit your homepage.",
      to: "/beta/sites",
      cta: "Add site"
    },
    {
      done: monitorCount > 0,
      title: "Turn on weekly checks",
      detail: monitorLocked
        ? "Weekly checks come with Pro and Agency Workspace. We rerun the audit every week and show what’s fixed, still open or new."
        : "We rerun the audit every week and show what’s fixed, still open or new.",
      to: monitorLocked ? "/beta/billing" : "/beta/sites",
      cta: monitorLocked ? "See plans" : "Turn on"
    }
  ];
  const doneCount = steps.filter((step) => step.done).length;
  const currentStep = steps.find((step) => !step.done);
  const loaded = Boolean(accountData);

  return (
    <div className="app-page">
      <PageHeader title="Home" description="Run an audit, fix what it finds, then rerun to confirm." />
      {!loaded && status === "loading" && (
        <section className="app-card" aria-label="Loading your dashboard">
          <SkeletonRows rows={4} label="Loading your dashboard" />
        </section>
      )}
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      {loaded && (
        <Suspense fallback={null}>
          <TeamInviteCard />
          <PasskeyRequiredCard>
            <PasskeyNudge />
          </PasskeyRequiredCard>
        </Suspense>
      )}
      {loaded && doneCount < steps.length && (
        <section className="app-card onboarding" aria-labelledby="onboarding-title">
          <div className="app-card-head">
            <h2 id="onboarding-title">Set up your account</h2>
            <span className="app-progress-label">
              {doneCount} of {steps.length} done
            </span>
          </div>
          <div className="app-progress" aria-hidden="true">
            <span style={{ width: `${(doneCount / steps.length) * 100}%` }} />
          </div>
          <ol className="onboarding-list">
            {steps.map((step) => (
              <li className={step.done ? "done" : ""} key={step.title}>
                <span className="onboarding-check" aria-hidden="true">
                  {step.done ? "✓" : ""}
                </span>
                <div>
                  <strong>
                    {step.title}
                    {step.done && <span className="visually-hidden"> (done)</span>}
                  </strong>
                  <p>{step.detail}</p>
                </div>
                {step.done ? (
                  <span className="onboarding-done">Done</span>
                ) : step !== currentStep ? (
                  <span />
                ) : step.to.startsWith("#") ? (
                  <a
                    className="app-button"
                    href={step.to}
                    onClick={(event) => {
                      const input = document.getElementById("audit-url");
                      if (!input) return;
                      event.preventDefault();
                      document.querySelector(step.to)?.scrollIntoView({ behavior: "smooth", block: "start" });
                      input.focus({ preventScroll: true });
                    }}
                  >
                    {step.cta}
                  </a>
                ) : (
                  <Link className="app-button" to={step.to}>
                    {step.cta}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      <section className="app-card" id="new-audit" aria-labelledby="new-audit-title">
        <div className="app-card-head">
          <h2 id="new-audit-title">
            New audit <HelpLink article="first-audit" label="Run your first audit" />
          </h2>
        </div>
        {auditPanel}
      </section>
      {reports.length > 0 && (
        <>
          <section className="app-stats" aria-label="Account summary">
            <Metric label="Reports" value={metrics.reports || reports.length} />
            <Metric label="Open fixes" value={metrics.openRepairs || repairCounts.active || 0} />
            <Metric label="Verified sites" value={verifiedCount} />
            <Metric label="Weekly checks" value={monitorLocked ? "With Pro" : `${monitorCount}/${monitorLimit}`} />
          </section>
          <ProgressCard sites={accountData?.progress || []} />
          <RepairAgentFeed items={repairItems} nextAction={primaryAction} />
          <section className="app-card" aria-labelledby="recent-reports-title">
            <div className="app-card-head">
              <h2 id="recent-reports-title">Recent reports</h2>
              <Link className="app-card-link" to="/beta/reports">
                View all
              </Link>
            </div>
            <ReportRows reports={reports.slice(0, 5)} />
          </section>
        </>
      )}
    </div>
  );
}

const PasskeyNudge = lazy(() => import("./PasskeyNudge.jsx"));
const PasskeyRequiredCard = lazy(() => import("./PasskeyRequiredCard.jsx"));
const TeamInviteCard = lazy(() => import("./TeamInviteCard.jsx"));
const MyFixes = lazy(() => import("./MyFixes.jsx"));
const SparkNotes = lazy(() => import("./SparkNotes.jsx"));
const SparkNotesList = lazy(() => import("./SparkNotes.jsx").then((module) => ({ default: module.SparkNotesList })));

function Sparkline({ points }) {
  const width = 120;
  const height = 32;
  const scores = points.map((point) => point.score);
  const low = Math.max(0, Math.min(...scores) - 5);
  const high = Math.min(100, Math.max(...scores) + 5);
  const span = Math.max(1, high - low);
  const xy = points.map((point, index) => [
    points.length === 1 ? width / 2 : 3 + (index * (width - 6)) / (points.length - 1),
    3 + (height - 6) * (1 - (point.score - low) / span)
  ]);
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg aria-hidden="true" className="progress-spark" height={height} viewBox={`0 0 ${width} ${height}`} width={width}>
      <polyline fill="none" points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
      <circle cx={lastX} cy={lastY} r="3" />
    </svg>
  );
}

function Change({ value, goodWhen, unit = "" }) {
  if (!value) return <span className="progress-change">±0</span>;
  const good = goodWhen === "up" ? value > 0 : value < 0;
  return (
    <span className={`progress-change ${good ? "good" : "bad"}`}>
      {value > 0 ? "▲" : "▼"} {Math.abs(value)}
      {unit}
    </span>
  );
}

const ProgressRowLink = ({ to, children }) =>
  to ? (
    <Link className="progress-row" to={to}>
      {children}
    </Link>
  ) : (
    <div className="progress-row">{children}</div>
  );

function ProgressCard({ sites }) {
  if (!sites.length) return null;
  return (
    <section className="app-card" aria-labelledby="progress-title">
      <div className="app-card-head">
        <div>
          <h2 id="progress-title">Your progress</h2>
          <p className="app-card-subtle">Each site’s score over the last 12 months of checks. Higher is better.</p>
        </div>
      </div>
      <ul className="progress-list">
        {sites.map((site) => (
          <li key={site.host}>
            <div className={site.notes?.length ? "spark-notes-wrap" : undefined}>
              <ProgressRowLink to={site.reportPath}>
                <span className="progress-site">
                  <strong>{site.host}</strong>
                  <span>
                    {site.checks > 1 ? (
                      <>
                        {site.checks} checks since {formatShortDate(site.since)}
                      </>
                    ) : site.nextCheckAt ? (
                      <>Next check {formatShortDate(site.nextCheckAt)}</>
                    ) : (
                      <>Checked {formatShortDate(site.since)}</>
                    )}
                  </span>
                </span>
                {site.checks > 1 ? (
                  <Sparkline points={site.points} />
                ) : (
                  <span className="progress-first">
                    {site.nextCheckAt ? "Your trend starts after the next weekly check." : "Rerun to start your trend."}
                  </span>
                )}
                <span className="progress-stat">
                  <strong>
                    {site.scoreNow}
                    {site.checks > 1 && <Change goodWhen="up" value={site.scoreChange} />}
                  </strong>
                  <span>score</span>
                </span>
                <span className="progress-stat">
                  <strong>
                    {site.issuesNow}
                    {site.checks > 1 && <Change goodWhen="down" value={site.issuesChange} />}
                  </strong>
                  <span>problems</span>
                </span>
              </ProgressRowLink>
              {site.notes?.length > 0 && (
                <Suspense fallback={null}>
                  <SparkNotes notes={site.notes} points={site.points} />
                </Suspense>
              )}
            </div>
            {site.notes?.length > 0 && (
              <Suspense fallback={null}>
                <SparkNotesList notes={site.notes} />
              </Suspense>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function reportLabel(item) {
  try {
    const url = new URL(item.url);
    return `${url.hostname}${url.pathname === "/" ? "" : url.pathname}`;
  } catch {
    return item.targetHost || safeHostnameLabel(item.url) || "Report";
  }
}

function ReportRows({ reports, detailed = false }) {
  if (!reports.length) {
    return <EmptyState icon="file">No reports yet. Run your first audit to see problems here.</EmptyState>;
  }
  const rowClass = detailed ? "app-table-row app-table-row-reports" : "app-table-row";
  return (
    <div className="app-table" role="table" aria-label="Reports">
      <div className={`${rowClass} app-table-headrow`} role="row">
        <span role="columnheader">Page</span>
        <span role="columnheader">Score</span>
        {detailed && <span role="columnheader">Pages</span>}
        {detailed && <span role="columnheader">Problems</span>}
        <span role="columnheader">Date</span>
      </div>
      {reports.map((item) => (
        <div className={`${rowClass} app-table-linkrow`} role="row" key={item.id}>
          <span role="cell" className="app-table-primary">
            <Link className="app-table-rowlink" to={item.reportPath}>
              {reportLabel(item)}
            </Link>
          </span>
          <span role="cell">
            <ScoreBadge score={item.score} />
          </span>
          {detailed && (
            <span role="cell" className="app-table-num">
              {Number(item.pagesScanned || 0).toLocaleString("en-US")}
            </span>
          )}
          {detailed && (
            <span role="cell" className="app-table-num">
              {Number(item.totalFindings || 0).toLocaleString("en-US")}
            </span>
          )}
          <span role="cell" className="app-table-muted">
            {formatDate(item.createdAt || item.savedAt || item.generatedAt)}
          </span>
        </div>
      ))}
    </div>
  );
}

function ScoreBadge({ score }) {
  const value = Number(score);
  if (score === null || score === undefined || score === "" || !Number.isFinite(value)) {
    return <span className="score-badge">–</span>;
  }
  const tone = value >= 90 ? "good" : value >= 70 ? "ok" : "bad";
  return <span className={`score-badge ${tone}`}>{value}</span>;
}

const CHAT_CHANNELS = {
  slack: "Slack channel",
  teams: "Microsoft Teams channel",
  discord: "Discord channel",
  googlechat: "Google Chat space"
};

const JOB_TONES = { queued: "neutral", running: "info", failed: "bad", completed: "good" };

function jobsHeading(jobs) {
  const active = jobs.filter((job) => job.status === "queued" || job.status === "running").length;
  if (active === jobs.length) return "In progress";
  return active ? "Recent audits" : "Didn’t finish";
}

export function ReportsPage({ accountData, message, status, onRetry }) {
  const reportPages = useInfiniteQuery({
    queryKey: queryKeys.reports,
    queryFn: ({ pageParam }) => fetchReportsPage(pageParam),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined
  });
  const reports = reportPages.data
    ? reportPages.data.pages.flatMap((page) => page.reports || [])
    : accountData?.recentReports || [];
  const auditJobs = (accountData?.recentAuditJobs || []).filter((job) => !job.reportPath);
  const fixRequests = accountData?.fixRequests || [];
  const loaded = Boolean(accountData);
  const reportsFailed = reportPages.isError && status !== "error";
  return (
    <div className="app-page">
      <PageHeader
        title="Reports"
        description="Every audit you run is saved here for 30 days."
        actions={
          <Link className="app-button" to="/beta#new-audit">
            New audit
          </Link>
        }
      />
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      <Suspense fallback={null}>
        <MyFixes />
      </Suspense>
      {Boolean(auditJobs.length) && (
        <section className="app-card" aria-labelledby="running-title">
          <div className="app-card-head">
            <h2 id="running-title">{jobsHeading(auditJobs)}</h2>
          </div>
          <div className="app-table" role="table" aria-label="Audits in progress">
            {auditJobs.slice(0, 5).map((job) => (
              <div className="app-table-row app-table-row-job" role="row" key={job.id}>
                <span role="cell" className="app-table-primary">
                  {job.targetHost || safeHostnameLabel(job.targetUrl)}
                </span>
                <span role="cell" className="app-table-muted">
                  {auditJobDetail(job)}
                </span>
                <span role="cell">
                  <Badge tone={JOB_TONES[job.status] || "neutral"}>{statusLabel(job.status)}</Badge>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {(loaded || status !== "error") && (
        <section className="app-card" aria-labelledby="all-reports-title">
          <div className="app-card-head">
            <h2 id="all-reports-title">Saved reports</h2>
          </div>
          {reportsFailed && (
            <LoadError
              message="The full list didn’t load, so only your newest reports are showing."
              onRetry={() => reportPages.refetch()}
            />
          )}
          {loaded ? <ReportRows detailed reports={reports} /> : <SkeletonRows label="Loading reports" />}
          {reportPages.hasNextPage && (
            <button
              className="app-button-secondary app-load-more"
              disabled={reportPages.isFetchingNextPage}
              onClick={() => reportPages.fetchNextPage()}
              type="button"
            >
              {reportPages.isFetchingNextPage ? "Loading…" : "Show older reports"}
            </button>
          )}
        </section>
      )}
      {loaded && (
        <section className="app-card" aria-labelledby="fix-packs-title">
          <div className="app-card-head">
            <h2 id="fix-packs-title">
              Fix Packs <HelpLink article="fix-files" label="Use your fix files" />
            </h2>
            <Link className="app-card-link" to="/beta/billing">
              Billing
            </Link>
          </div>
          {fixRequests.length ? (
            <div className="app-table" role="table" aria-label="Fix Packs">
              <div className="app-table-row app-table-headrow" role="row">
                <span role="columnheader">Site</span>
                <span role="columnheader">Status</span>
                <span role="columnheader">Updated</span>
              </div>
              {fixRequests.map((request) => (
                <div className="app-table-row app-table-linkrow" role="row" key={request.id}>
                  <span role="cell" className="app-table-primary">
                    <Link className="app-table-rowlink" to={request.reportPath || "/beta/billing"}>
                      {request.targetHost || request.targetUrl || "Fix Pack"}
                    </Link>
                  </span>
                  <span role="cell">{request.statusLabel || statusLabel(request.status)}</span>
                  <span role="cell" className="app-table-muted">
                    {formatDate(request.updatedAt || request.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon="wrench">
              No Fix Packs yet. You can buy one from the Problems tab of any report.
            </EmptyState>
          )}
        </section>
      )}
    </div>
  );
}

export function SitesPage({
  accountData,
  message,
  onRetry,
  onScheduleAll,
  onScheduleCreate,
  onScheduleDelete,
  onSiteClaim,
  onSiteHostChange,
  onSiteRemove,
  onSiteVerify,
  scheduleMessage,
  scheduleStatus,
  siteHost,
  siteMessage,
  siteStatus,
  status
}) {
  const sites = accountData?.sites || [];
  const schedules = accountData?.schedules || [];
  const monitoring = accountData?.monitoring || {};
  const monitoringLocked = monitoring.status === "plan_required" || monitoring.limit === 0;
  const uptimeIncluded = Boolean(accountData?.uptimeAlerts?.included);
  const agencyExtras = Boolean(accountData?.agencyExtras);
  const isFounder = accountData?.owner?.accessMode === "founder-override";
  const loaded = Boolean(accountData);
  const [bulkOpen, setBulkOpen] = useState(false);
  const unmonitored = sites.filter(
    (site) =>
      site.status === "verified" &&
      !schedules.some((schedule) => hostKey(schedule.targetHost || schedule.targetUrl) === hostKey(site.host))
  );
  const otherChecks = schedules.filter(
    (schedule) =>
      !sites.some(
        (site) =>
          site.status === "verified" && hostKey(site.host) === hostKey(schedule.targetHost || schedule.targetUrl)
      )
  );
  return (
    <div className="app-page">
      <PageHeader
        title="Sites & monitoring"
        description="Verify a site you own to audit all its pages and turn on weekly checks."
      />
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      <section className="app-card" aria-labelledby="add-site-title">
        <div className="app-card-head">
          <h2 id="add-site-title">
            Add a site <HelpLink article="verify-site" label="Verify your site" />
          </h2>
        </div>
        <p className="app-card-text">
          Enter your domain. We’ll give you a tag to paste into your homepage (or a DNS record) that shows you own it.
          {isFounder ? " Founder accounts can audit any site without verifying." : ""}
        </p>
        <form className="site-claim-form" onSubmit={onSiteClaim}>
          <label htmlFor="site-host">Domain</label>
          <div className="audit-row">
            <input
              autoCapitalize="none"
              autoComplete="off"
              id="site-host"
              inputMode="url"
              onChange={(event) => onSiteHostChange(event.target.value)}
              placeholder="example.com"
              required
              spellCheck={false}
              type="text"
              value={siteHost}
            />
            <button disabled={siteStatus === "loading"} type="submit">
              {siteStatus === "loading" ? "Adding…" : "Add site"}
            </button>
          </div>
          <StatusMessage tone={siteStatus}>{siteMessage}</StatusMessage>
        </form>
        <details className="bulk-sites" onToggle={(event) => setBulkOpen(event.currentTarget.open)}>
          <summary>Add many sites at once</summary>
          {bulkOpen && (
            <Suspense fallback={<SkeletonRows rows={1} label="Loading" />}>
              <BulkSites />
            </Suspense>
          )}
        </details>
      </section>
      <section className="app-card" aria-labelledby="your-sites-title">
        <div className="app-card-head">
          <h2 id="your-sites-title">Your sites</h2>
          {loaded && !monitoringLocked && (
            <span className="app-progress-label">
              {schedules.length} of {monitoring.limit ?? 5} weekly checks used
            </span>
          )}
          {unmonitored.length > 1 && !monitoringLocked && (
            <button
              className="app-button-secondary"
              disabled={scheduleStatus === "loading"}
              onClick={() => onScheduleAll(unmonitored.map((site) => `https://${site.host}/`))}
              type="button"
            >
              Turn on weekly checks for all verified sites
            </button>
          )}
        </div>
        <StatusMessage tone={scheduleStatus}>{scheduleMessage}</StatusMessage>
        {!loaded ? (
          status === "error" ? (
            <p className="app-empty">Your sites will show here once this page loads.</p>
          ) : (
            <SkeletonRows rows={2} label="Loading your sites" />
          )
        ) : sites.length ? (
          <ul className="site-list">
            {sites.map((site) => {
              const monitor = schedules.find(
                (schedule) => hostKey(schedule.targetHost || schedule.targetUrl) === hostKey(site.host)
              );
              const verified = site.status === "verified";
              return (
                <li className="site-row" key={site.id || site.host}>
                  <div className="site-row-main">
                    <div className="site-row-title">
                      <h3>{site.host}</h3>
                      <Badge tone={verified ? "good" : "warn"}>{verified ? "Verified" : "Not verified"}</Badge>
                      {verified && uptimeIncluded && monitor?.uptime?.status === "down" && (
                        <Badge tone="bad">Down</Badge>
                      )}
                    </div>
                    <p>
                      {verified ? (
                        monitor ? (
                          <>
                            Checked {monitor.cadenceLabel?.toLowerCase() || "weekly"}. {auditScheduleDetail(monitor)}
                          </>
                        ) : (
                          "Weekly checks are off."
                        )
                      ) : (
                        "Add one of these to your site, then click Verify. Most people use the homepage tag."
                      )}
                    </p>
                    {verified && monitor && <p className="site-row-uptime">{uptimeDetail(monitor, uptimeIncluded)}</p>}
                    {verified && monitor && (
                      <p className="site-row-uptime">{keyPageDetail(monitor, accountData?.keyPageWatch)}</p>
                    )}
                    {verified && monitor && agencyExtras && (
                      <Suspense fallback={null}>
                        <ClientReportRecipients schedule={monitor} />
                      </Suspense>
                    )}
                    {verified && monitor && expiryDetail(monitor) && (
                      <p className="site-row-uptime">{expiryDetail(monitor)}</p>
                    )}
                  </div>
                  <div className="site-row-actions">
                    {verified ? (
                      monitor ? (
                        <>
                          {monitor.lastReportPath && (
                            <Link className="app-button-secondary" to={monitor.lastReportPath}>
                              Latest report
                            </Link>
                          )}
                          <button
                            className="app-button-secondary"
                            disabled={scheduleStatus === "loading"}
                            onClick={() => onScheduleDelete(monitor.id)}
                            type="button"
                          >
                            Pause weekly checks
                          </button>
                        </>
                      ) : monitoringLocked ? (
                        <Link className="app-button-secondary" to="/beta/billing">
                          Get weekly checks with Pro
                        </Link>
                      ) : (
                        <button
                          className="app-button"
                          disabled={scheduleStatus === "loading"}
                          onClick={() => onScheduleCreate(`https://${site.host}/`)}
                          type="button"
                        >
                          Turn on weekly checks
                        </button>
                      )
                    ) : (
                      <button
                        className="app-button"
                        disabled={siteStatus === "loading"}
                        onClick={() => onSiteVerify(site.id)}
                        type="button"
                      >
                        Verify
                      </button>
                    )}
                    {onSiteRemove && (
                      <ConfirmButton
                        confirmLabel={`Remove ${site.host} and stop its tracking`}
                        disabled={siteStatus === "loading"}
                        label="Remove"
                        onConfirm={() => onSiteRemove(site.host)}
                      />
                    )}
                  </div>
                  {!verified && (
                    <dl className="verification-records">
                      {site.metaTag && (
                        <VerificationRecord
                          recommended
                          title="Easiest: paste a tag into your homepage"
                          note="In Wix, Squarespace, Shopify or WordPress, open your site’s header or SEO settings, paste this tag, and publish."
                          fields={[["Tag", site.metaTag]]}
                        />
                      )}
                      <VerificationRecord
                        title="Or: DNS TXT record"
                        fields={[
                          ["Name", site.dnsName],
                          ["Value", site.dnsValue]
                        ]}
                      />
                      <VerificationRecord
                        title="Or: file on your site"
                        fields={[
                          ["Path", site.filePath || site.fileUrl],
                          ["Contents", site.fileContents]
                        ]}
                      />
                    </dl>
                  )}
                </li>
              );
            })}
          </ul>
        ) : otherChecks.length ? null : (
          <EmptyState icon="browser">No sites yet. Add your first one above.</EmptyState>
        )}
        {loaded && otherChecks.length > 0 && (
          <ul className="site-list" aria-label="Other weekly checks">
            {otherChecks.map((schedule) => (
              <li className="site-row" key={schedule.id}>
                <div className="site-row-main">
                  <div className="site-row-title">
                    <h3>{schedule.targetHost || safeHostnameLabel(schedule.targetUrl)}</h3>
                    <Badge tone="good">Weekly check on</Badge>
                    {uptimeIncluded && schedule.uptime?.status === "down" && <Badge tone="bad">Down</Badge>}
                  </div>
                  <p>
                    {schedule.maxPages > 1 ? (
                      auditScheduleDetail(schedule)
                    ) : (
                      <>Checks {schedule.targetUrl} every week. Add and verify the site above to check every page.</>
                    )}
                  </p>
                  <p className="site-row-uptime">{uptimeDetail(schedule, uptimeIncluded)}</p>
                  <p className="site-row-uptime">{keyPageDetail(schedule, accountData?.keyPageWatch)}</p>
                  {agencyExtras && (
                    <Suspense fallback={null}>
                      <ClientReportRecipients schedule={schedule} />
                    </Suspense>
                  )}
                  {expiryDetail(schedule) && <p className="site-row-uptime">{expiryDetail(schedule)}</p>}
                </div>
                <div className="site-row-actions">
                  {schedule.lastReportPath && (
                    <Link className="app-button-secondary" to={schedule.lastReportPath}>
                      Latest report
                    </Link>
                  )}
                  <button
                    className="app-button-secondary"
                    disabled={scheduleStatus === "loading"}
                    onClick={() => onScheduleDelete(schedule.id)}
                    type="button"
                  >
                    Pause weekly checks
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="app-footnote">
          {monitoring.message || "Weekly checks are free for verified sites during the beta."}
        </p>
      </section>
      <Suspense fallback={null}>
        <LargeCrawlCard sites={sites} />
        <GoogleDataCard sites={sites} />
        <AiSearchHistoryCard sites={sites} />
        <AnalyticsSourceCard sites={sites} />
        <BingWebmasterCard />
        <MicrosoftAdsCard />
        <OpenaiAdsCard />
      </Suspense>
    </div>
  );
}

const VerificationRecord = ({ title, note = "", fields, recommended = false }) => (
  <div className={`verification-record${recommended ? " recommended" : ""}`}>
    <dt>{title}</dt>
    {note && <dd className="verification-note">{note}</dd>}
    {fields.map(([label, value]) => (
      <dd key={label}>
        <span className="verification-field-label">{label}</span>
        <code>{value}</code>
        <CopyButton className="text-button accent-text" label={`Copy ${label.toLowerCase()}`} value={value} />
      </dd>
    ))}
  </div>
);

const RepairAgentFeed = ({ items, nextAction }) => (
  <section className="repair-agent-panel" aria-label="Fixes to work on">
    <div className="repair-agent-heading">
      <div>
        <h2>{items.length ? "Fixes to work on" : "No fixes waiting"}</h2>
        <p>
          {items.length
            ? "The highest-priority open fixes across your reports."
            : "Open a report to start working through its problems."}
        </p>
      </div>
      {nextAction?.href && items.length > 0 && (
        <a className="app-card-link" href={nextAction.href}>
          Open report
        </a>
      )}
    </div>
    <div className="repair-agent-list">
      {items.slice(0, 4).map((item) => (
        <a
          className={`repair-agent-card ${item.status || "open"}`}
          href={item.reportPath || nextAction?.href || "/beta"}
          key={item.id}
        >
          <div className="repair-agent-card-head">
            <span className={`status-pill ${item.severity || "notice"}`}>{item.severity || "notice"}</span>
            {item.status && item.status !== "open" && (
              <span className="status-pill">{repairStatusLabel(item.status)}</span>
            )}
          </div>
          <h3>{item.title || item.nextActionLabel}</h3>
          <p>{item.nextActionId === "start-proof-repair" ? item.proof || item.acceptance : item.nextActionDetail}</p>
          <div className="repair-agent-meta">
            <span>{item.targetHost || "Saved report"}</span>
            <span className="repair-agent-cta">
              {item.nextActionLabel || "Open"}
              <span aria-hidden="true">→</span>
            </span>
          </div>
        </a>
      ))}
      {!items.length && (
        <div className="repair-agent-empty">
          <strong>Nothing to fix right now.</strong>
          <span>New problems from your next audit will show up here.</span>
        </div>
      )}
    </div>
  </section>
);

const SecretBox = ({ title, value }) => (
  <div className="secret-box" role="status">
    <span>{title}</span>
    <code>{value}</code>
    <CopyButton className="app-button-secondary" value={value} />
  </div>
);

const API_KEY_LIMIT = 5;

function webhookEventsSummary(webhook) {
  if (webhook.eventsMode === "default") return "Default chat alerts, new ones included";
  if (webhook.eventsMode === "all") return "Every event, new ones included";
  const events = webhook.events || [];
  return events.length === 1 ? WEBHOOK_EVENT_DETAILS[events[0]]?.[0] || events[0] : `${events.length} chosen events`;
}

function WebhookEventsEditor({ busy, onCancel, onSave, webhook }) {
  const chat = webhook.kind && webhook.kind !== "webhook";
  const [mode, setMode] = useState(webhook.eventsMode || "chosen");
  const [picked, setPicked] = useState(webhook.events || []);
  const choices = [
    ...(chat ? [["default", "Default chat alerts", "Alerts we add later reach this channel too."]] : []),
    ["all", "Every event", "Includes every event we add later."],
    ["chosen", "Only these events", "Pick from the list below."]
  ];
  return (
    <form
      className="webhook-events-editor"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(mode === "chosen" ? picked : mode);
      }}
    >
      <fieldset className="webhook-sites">
        <legend>Which alerts go here</legend>
        {choices.map(([value, label, hint]) => (
          <label key={value} title={hint}>
            <input
              checked={mode === value}
              name={`events-${webhook.id}`}
              onChange={() => setMode(value)}
              type="radio"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {mode === "chosen" && (
        <fieldset className="webhook-sites">
          <legend>Events</legend>
          {WEBHOOK_EVENTS.map((event) => (
            <label key={event} title={WEBHOOK_EVENT_DETAILS[event]?.[1] || event}>
              <input
                checked={picked.includes(event)}
                onChange={(change) =>
                  setPicked(change.target.checked ? [...picked, event] : picked.filter((item) => item !== event))
                }
                type="checkbox"
              />
              {WEBHOOK_EVENT_DETAILS[event]?.[0] || event}
            </label>
          ))}
        </fieldset>
      )}
      <div className="webhook-events-actions">
        <button className="app-button" disabled={busy || (mode === "chosen" && !picked.length)} type="submit">
          Save alerts
        </button>
        <button className="app-button-secondary" disabled={busy} onClick={onCancel} type="button">
          Cancel
        </button>
      </div>
    </form>
  );
}

export function EmailUpdatesCard() {
  const queryClient = useQueryClient();
  const preferences = useQuery({ queryKey: queryKeys.emailPreferences, queryFn: fetchEmailPreferences });
  const save = useMutation({
    mutationFn: saveEmailPreferences,
    onSuccess: (data) => queryClient.setQueryData(queryKeys.emailPreferences, data)
  });
  const pending = save.isPending ? save.variables || {} : {};
  const enabled = pending.auditEmails ?? Boolean(preferences.data?.auditEmails);
  const dueEnabled = pending.teamDueEmails ?? Boolean(preferences.data?.teamDueEmails);
  const lostEnabled = pending.lostLinkEmails ?? Boolean(preferences.data?.lostLinkEmails);
  const newEnabled = pending.newLinkEmails ?? Boolean(preferences.data?.newLinkEmails);
  const everyNewLink = (pending.newLinkScope ?? preferences.data?.newLinkScope) === "all";
  return (
    <section className="app-card email-updates" aria-labelledby="email-updates-title">
      <div className="app-card-head">
        <div>
          <h2 id="email-updates-title">
            Email updates <HelpLink article="monitoring-and-alerts" label="Monitoring and alerts" />
          </h2>
          {preferences.data?.auditEmails !== null && (
            <p className="app-card-subtle">
              Get an email when an audit finishes, after each weekly check, on Mondays with only the top three fixes for
              your site, and when a site goes down, a domain or certificate is about to expire, traffic drops or a
              connection breaks.
            </p>
          )}
        </div>
        {preferences.isSuccess && preferences.data?.auditEmails !== null && (
          <button
            aria-checked={enabled}
            aria-labelledby="email-updates-title"
            className={`app-switch${enabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ auditEmails: !enabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        )}
      </div>
      {preferences.isSuccess && preferences.data?.lostLinkEmails !== null && enabled && (
        <div className="email-updates-row">
          <div>
            <h3 id="lost-links-title">Lost links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds strong links to your site removed or made nofollow. Up to 10 a week per site.
            </p>
          </div>
          <button
            aria-checked={lostEnabled}
            aria-labelledby="lost-links-title"
            className={`app-switch${lostEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ lostLinkEmails: !lostEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && enabled && (
        <div className="email-updates-row">
          <div>
            <h3 id="new-links-title">New links</h3>
            <p className="app-card-subtle">
              When a scheduled audit finds new links to your site, from sites at least as strong as your typical linking
              site. Up to 20 a week per site.
            </p>
          </div>
          <button
            aria-checked={newEnabled}
            aria-labelledby="new-links-title"
            className={`app-switch${newEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ newLinkEmails: !newEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isSuccess && preferences.data?.newLinkEmails !== null && (
        <div className="email-updates-row">
          <div>
            <h3 id="every-new-link-title">Every new link</h3>
            <p className="app-card-subtle">
              Include weaker new links too, in emails, chat and webhooks. Useful for spotting spam bursts.
            </p>
          </div>
          <button
            aria-checked={everyNewLink}
            aria-labelledby="every-new-link-title"
            className={`app-switch${everyNewLink ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ newLinkScope: everyNewLink ? "strong" : "all" })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.data?.teammate && (
        <div className="email-updates-row">
          <div>
            <h3 id="team-due-title">Fixes due</h3>
            <p className="app-card-subtle">
              A daily email when a fix assigned to you is overdue or due soon, in any workspace you belong to.
            </p>
          </div>
          <button
            aria-checked={dueEnabled}
            aria-labelledby="team-due-title"
            className={`app-switch${dueEnabled ? " on" : ""}`}
            disabled={save.isPending}
            onClick={() => save.mutate({ teamDueEmails: !dueEnabled })}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </button>
        </div>
      )}
      {preferences.isPending && <SkeletonRows rows={1} label="Loading email settings" />}
      {preferences.isError && <LoadError message={preferences.error.message} onRetry={() => preferences.refetch()} />}
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </section>
  );
}

const units = (value) => Number(value || 0).toLocaleString("en-US");

function KeyCapCell({ busy, onSave, token }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const used = units(token.unitsThisMonth);
  const capped = Number(token.monthlyLimit || 0) > 0;
  const nearLimit = capped && token.unitsThisMonth >= token.monthlyLimit * 0.9;

  if (editing) {
    return (
      <form
        className="key-cap-form"
        onSubmit={async (event) => {
          event.preventDefault();
          const limit = value.trim() === "" ? null : Math.max(0, Math.floor(Number(value)));
          if (await onSave(token.id, limit)) setEditing(false);
        }}
      >
        <label className="visually-hidden" htmlFor={`key-cap-${token.id}`}>
          Monthly API units for {token.label || "this key"}
        </label>
        <input
          id={`key-cap-${token.id}`}
          inputMode="numeric"
          min="0"
          onChange={(event) => setValue(event.target.value)}
          placeholder="No cap"
          step="1"
          type="number"
          value={value}
        />
        <button className="app-button-secondary" disabled={busy} type="submit">
          Save
        </button>
        <button className="key-cap-link" disabled={busy} onClick={() => setEditing(false)} type="button">
          Cancel
        </button>
      </form>
    );
  }

  return (
    <span className="key-cap">
      <span className={nearLimit ? "key-cap-usage is-near" : "key-cap-usage"}>
        {capped ? (
          <>
            {used} of {units(token.monthlyLimit)}
          </>
        ) : (
          <>{used} units</>
        )}
      </span>
      <button
        className="key-cap-link"
        disabled={busy}
        onClick={() => {
          setValue(capped ? String(token.monthlyLimit) : "");
          setEditing(true);
        }}
        type="button"
      >
        {capped ? "Change cap" : "Set cap"}
      </button>
    </span>
  );
}

const DEVELOPER_TABS = [
  ["keys", "API keys"],
  ["webhooks", "Webhooks and chat"],
  ["widget", "Audit widget"],
  ["integrations", "Integrations"],
  ["docs", "Docs"]
];

function developerTabFromPath(pathname = "") {
  const key = pathname.replace(/^\/beta\/developers\/?/, "").split("/")[0];
  return DEVELOPER_TABS.some(([tab]) => tab === key) ? key : "keys";
}

function DeveloperTabs({ tab }) {
  const navigate = useNavigate();
  return (
    <div className="report-tabs settings-tabs" role="tablist" aria-label="Developers">
      {DEVELOPER_TABS.map(([key, label]) => (
        <button
          aria-controls="developers-panel"
          aria-selected={tab === key}
          key={key}
          onClick={() => navigate(`/beta/developers/${key}`)}
          role="tab"
          type="button"
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function QuickStart({ code }) {
  return (
    <section className="app-card" aria-labelledby="quick-start-title">
      <div className="app-card-head">
        <div>
          <h2 id="quick-start-title">Quick start</h2>
          <p className="app-card-subtle">Run an audit with your API key and get its ID back.</p>
        </div>
      </div>
      <CodeBlock code={code} />
      <ul className="api-endpoints" aria-label="Main endpoints">
        <li>
          <code>POST /v1/audits</code>
          <span>Run an audit</span>
        </li>
        <li>
          <code>GET /v1/audits/{"{audit_id}"}</code>
          <span>Check status and score</span>
        </li>
        <li>
          <code>GET /v1/audits/{"{audit_id}"}/issues</code>
          <span>List the problems found</span>
        </li>
        <li>
          <code>GET /v1/projects</code>
          <span>List your projects</span>
        </li>
      </ul>
      <p className="app-card-text">
        <a className="inline-link" href="/docs/api">
          Full API reference
        </a>{" "}
        ·{" "}
        <a className="inline-link" href="/docs/mcp">
          MCP server for AI agents
        </a>
      </p>
    </section>
  );
}

export function DeveloperApiPanel({
  apiTokenSecret,
  developerData,
  developerMessage,
  developerStatus,
  loadError,
  loading,
  onApiTokenCapSave,
  onApiTokenCreate,
  onApiTokenRevoke,
  onRetry,
  onWebhookCreate,
  onWebhookRevoke,
  onWebhookUpdate,
  onWebhookSitesChange,
  onWebhookRotate,
  onWebhookUrlChange,
  webhookSecret,
  webhookSiteOptions = [],
  webhookSites = [],
  webhookUrl
}) {
  const tab = developerTabFromPath(useLocation().pathname);
  const [creating, setCreating] = useState(false);
  const tokens = developerData?.tokens || [];
  const [keyExpiry, setKeyExpiry] = useState("365");
  const [keyAccess, setKeyAccess] = useState("read_write");
  const now = new Date().toISOString();
  const expired = (token) => Boolean(token.expiresAt) && token.expiresAt <= now;
  const liveKeys = tokens.filter((token) => !expired(token)).length;
  const webhooks = developerData?.webhooks || [];
  const busy = developerStatus === "loading";
  const [editingHook, setEditingHook] = useState("");
  const origin = typeof window === "undefined" ? "https://seofixkit.com" : window.location.origin;
  const quickStart = [
    `curl -X POST ${origin}/v1/audits \\`,
    `  -H "Authorization: Bearer YOUR_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"url": "https://example.com/"}'`
  ].join("\n");

  if (loadError && !developerData && (tab === "keys" || tab === "webhooks"))
    return (
      <>
        <DeveloperTabs tab={tab} />
        <LoadError message={loadError} onRetry={onRetry} />
      </>
    );

  return (
    <>
      <DeveloperTabs tab={tab} />
      {loadError && <LoadError message={loadError} onRetry={onRetry} />}
      <StatusMessage tone={developerStatus}>{developerMessage}</StatusMessage>
      <div
        className="settings-panel"
        id="developers-panel"
        role="tabpanel"
        aria-label={DEVELOPER_TABS.find(([key]) => key === tab)[1]}
      >
        {tab === "widget" && <AuditWidgetCard />}
        {tab === "integrations" && (
          <Suspense fallback={<SkeletonRows rows={2} label="Loading integrations" />}>
            <HighLevelCard />
            <section className="app-card" aria-labelledby="site-connections-title">
              <div className="app-card-head">
                <div>
                  <h2 id="site-connections-title">Site connections</h2>
                  <p className="app-card-subtle">Data sources and publishing, set up for each site.</p>
                </div>
              </div>
              <p className="app-card-text">
                Search Console, Analytics, Bing Webmaster Tools and your CMS connect from each site on the{" "}
                <Link className="inline-link" to="/beta/sites">
                  Sites
                </Link>{" "}
                page. GitHub pull requests connect from a report’s fixes.{" "}
                <a className="inline-link" href="/integrations">
                  See every integration
                </a>
              </p>
            </section>
          </Suspense>
        )}
        {tab === "docs" && <QuickStart code={quickStart} />}
        {tab === "keys" && (
          <section className="app-card" aria-labelledby="api-keys-title">
            <div className="app-card-head">
              <div>
                <h2 id="api-keys-title">
                  API keys <HelpLink article="api-keys" label="API keys" />
                </h2>
                <p className="app-card-subtle">
                  Run audits and read results from your own code or an AI agent. Each API or MCP call uses one unit; cap
                  a key to keep a script within budget.
                </p>
              </div>
            </div>
            <div className="developer-key-bar">
              {!loading && (
                <span className="app-progress-label">
                  {liveKeys} of {API_KEY_LIMIT} keys
                </span>
              )}
              {!creating && (
                <button
                  className="app-button"
                  disabled={busy || loading || liveKeys >= API_KEY_LIMIT}
                  onClick={() => setCreating(true)}
                  type="button"
                >
                  Create API key
                </button>
              )}
            </div>
            {creating && (
              <form
                className="settings-form developer-key-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  onApiTokenCreate(keyExpiry ? Number(keyExpiry) : null, keyAccess === "read_only");
                  setCreating(false);
                }}
              >
                <label htmlFor="api-key-access">Access</label>
                <select
                  disabled={busy || loading}
                  id="api-key-access"
                  onChange={(event) => setKeyAccess(event.target.value)}
                  value={keyAccess}
                >
                  <option value="read_write">Read and write</option>
                  <option value="read_only">Read only (can never apply fixes or change anything)</option>
                </select>
                <label htmlFor="api-key-expiry">Expires</label>
                <select
                  disabled={busy || loading}
                  id="api-key-expiry"
                  onChange={(event) => setKeyExpiry(event.target.value)}
                  value={keyExpiry}
                >
                  <option value="30">In 30 days</option>
                  <option value="90">In 90 days</option>
                  <option value="365">In 1 year</option>
                  <option value="">Never</option>
                </select>
                <div className="settings-form-actions">
                  <button className="app-button" disabled={busy || loading || liveKeys >= API_KEY_LIMIT} type="submit">
                    Create API key
                  </button>
                  <button className="text-button" onClick={() => setCreating(false)} type="button">
                    Cancel
                  </button>
                </div>
              </form>
            )}
            {apiTokenSecret && (
              <SecretBox title="Copy this key now. You won’t be able to see it again." value={apiTokenSecret} />
            )}
            {loading ? (
              <SkeletonRows rows={2} label="Loading API keys" />
            ) : tokens.length ? (
              <div className="app-table" role="table" aria-label="API keys">
                <div className="app-table-row app-table-headrow app-table-row-keys" role="row">
                  <span role="columnheader">Name</span>
                  <span role="columnheader">Key</span>
                  <span role="columnheader">Last used</span>
                  <span role="columnheader">This month</span>
                  <span role="columnheader">
                    <span className="visually-hidden">Actions</span>
                  </span>
                </div>
                {tokens.map((token) => (
                  <div className="app-table-row app-table-row-keys" role="row" key={token.id}>
                    <span role="cell" className="app-table-primary">
                      {token.label || "API key"}
                      <small className="app-table-muted"> {token.readOnly ? "Read only" : "Read and write"}</small>
                      {token.expiresAt && (
                        <small className="app-table-muted">
                          {" "}
                          {expired(token) ? "Expired" : "Expires"} {formatDate(token.expiresAt)}
                        </small>
                      )}
                    </span>
                    <span role="cell">
                      <code className="app-code">
                        {token.tokenPrefix
                          ? token.tokenPrefix.includes("...")
                            ? token.tokenPrefix.replace("...", "…")
                            : `${token.tokenPrefix}…`
                          : "hidden"}
                      </code>
                    </span>
                    <span role="cell" className="app-table-muted">
                      {token.lastUsedAt ? formatDate(token.lastUsedAt) : "Never"}
                    </span>
                    <span role="cell">
                      <KeyCapCell busy={busy} onSave={onApiTokenCapSave} token={token} />
                    </span>
                    <span role="cell" className="app-table-action">
                      <ConfirmButton
                        confirmLabel="Revoke key"
                        disabled={busy}
                        label="Revoke"
                        onConfirm={() => onApiTokenRevoke(token.id)}
                      />
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="lock">No API keys yet. Create one to run audits from your own code.</EmptyState>
            )}
          </section>
        )}
        {tab === "keys" && !loading && !tokens.length && <QuickStart code={quickStart} />}

        {tab === "webhooks" && (
          <section className="app-card" aria-labelledby="webhooks-title">
            <div className="app-card-head">
              <div>
                <h2 id="webhooks-title">
                  Alerts and webhooks <HelpLink article="webhooks" label="Webhooks" />
                </h2>
                <p className="app-card-subtle">
                  Paste a Slack, Microsoft Teams (Workflows), Discord or Google Chat webhook URL to get a message in a
                  channel when an audit finishes, a page turns noindex or breaks, a rerun confirms a fix, or a fixed
                  problem comes back. Any other HTTPS URL gets a signed JSON request instead.
                </p>
              </div>
            </div>
            <form className="developer-webhook-form" onSubmit={onWebhookCreate}>
              <label htmlFor="webhook-url">Chat webhook or endpoint URL</label>
              <div className="audit-row">
                <input
                  autoCapitalize="none"
                  autoComplete="off"
                  id="webhook-url"
                  inputMode="url"
                  onChange={(event) => onWebhookUrlChange(event.target.value)}
                  placeholder="https://hooks.slack.com/services/…"
                  required
                  spellCheck={false}
                  type="url"
                  value={webhookUrl}
                />
                <button disabled={busy || loading} type="submit">
                  Add
                </button>
              </div>
              {webhookSiteOptions.length > 1 && (
                <fieldset className="webhook-sites">
                  <legend>Only for these sites</legend>
                  {webhookSiteOptions.map((host) => (
                    <label key={host}>
                      <input
                        checked={webhookSites.includes(host)}
                        onChange={(event) =>
                          onWebhookSitesChange(
                            event.target.checked
                              ? [...webhookSites, host]
                              : webhookSites.filter((item) => item !== host)
                          )
                        }
                        type="checkbox"
                      />
                      {host}
                    </label>
                  ))}
                  <p className="webhook-sites-hint">
                    {!webhookSites.length
                      ? "Leave all off to get alerts for every site."
                      : webhookSites.length === 1
                        ? "Only alerts about this site go to this channel."
                        : "Only alerts about these sites go to this channel."}
                  </p>
                </fieldset>
              )}
            </form>
            {webhookSecret && (
              <SecretBox
                title="Signing secret. Copy it now. You won’t be able to see it again."
                value={webhookSecret}
              />
            )}
            {loading ? (
              <SkeletonRows rows={1} label="Loading webhooks" />
            ) : webhooks.length ? (
              <div className="app-table" role="table" aria-label="Webhook endpoints">
                {webhooks.map((webhook) => (
                  <div className="app-table-row app-table-row-hooks" role="row" key={webhook.id}>
                    <span role="cell" className="app-table-primary">
                      {CHAT_CHANNELS[webhook.kind] || webhook.url}
                      <span className="webhook-row-sites">
                        {webhook.sites?.length ? `Sites: ${webhook.sites.join(", ")}` : "All sites"}
                      </span>
                    </span>
                    <span role="cell" className="app-table-muted">
                      {webhookEventsSummary(webhook)}
                      {webhook.lastDeliveryStatus ? <> · last delivery: {webhook.lastDeliveryStatus}</> : ""}
                    </span>
                    <span role="cell" className="app-table-action">
                      <button
                        aria-expanded={editingHook === webhook.id}
                        className="text-button"
                        disabled={busy}
                        onClick={() => setEditingHook(editingHook === webhook.id ? "" : webhook.id)}
                        type="button"
                      >
                        Edit alerts
                      </button>
                      {webhook.kind === "webhook" && onWebhookRotate && (
                        <ConfirmButton
                          confirmLabel="Replace secret"
                          disabled={busy}
                          label="New secret"
                          onConfirm={() => onWebhookRotate(webhook.id)}
                        />
                      )}
                      <ConfirmButton
                        confirmLabel="Remove endpoint"
                        disabled={busy}
                        label="Remove"
                        onConfirm={() => onWebhookRevoke(webhook.id)}
                      />
                    </span>
                    {editingHook === webhook.id && (
                      <WebhookEventsEditor
                        busy={busy}
                        onCancel={() => setEditingHook("")}
                        onSave={async (events) => {
                          if (await onWebhookUpdate?.(webhook.id, { events })) setEditingHook("");
                        }}
                        webhook={webhook}
                      />
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState icon="plug">
                No alerts yet. Add a Slack, Teams, Discord or Google Chat webhook URL above to get alerts in a channel.
              </EmptyState>
            )}
          </section>
        )}
      </div>
    </>
  );
}
