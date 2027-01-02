import { useInfiniteQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Link } from "../../lib/router.jsx";
import "../billing/settings.css";
import { PageHeader } from "../../components/AppShell.jsx";
import { LoadingAuditState } from "../../components/AuditStates.jsx";
import { reportsList } from "../../lib/list-pages.js";
import { Badge, EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { formatDate, safeHostnameLabel } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchReportsPage } from "../../lib/requests.js";
import { statusLabel, auditJobDetail } from "../../lib/labels.js";
import { HelpLink } from "../../components/HelpLink.jsx";
import { useNewLook } from "../../lib/new-look.js";

const MyFixes = lazy(() => import("./MyFixes.jsx"));

const ReportsListNew = reportsList.Component;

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
    return (
      <EmptyState art="report" icon="file">
        No reports yet. Run your first audit to see problems here.
      </EmptyState>
    );
  }
  const rowClass = detailed ? "app-table-row app-table-row-reports" : "app-table-row";
  return (
    <div className="app-table" role="table" aria-label="Reports">
      <div className={`${rowClass} app-table-headrow`} role="row">
        <span role="columnheader">Page</span>
        <span role="columnheader">Score</span>
        {detailed && (
          <span role="columnheader" className="app-table-fact">
            Pages
          </span>
        )}
        {detailed && <span role="columnheader">Problems</span>}
        <span role="columnheader" className="app-table-fact">
          Date
        </span>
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
            <span role="cell" className="app-table-num app-table-fact" data-label="Pages">
              {Number(item.pagesScanned || 0).toLocaleString("en-US")}
            </span>
          )}
          {detailed && (
            <span role="cell" className="app-table-num">
              {item.toFixPending ? "–" : Number(item.toFix ?? item.totalFindings ?? 0).toLocaleString("en-US")}
            </span>
          )}
          <span role="cell" className="app-table-muted app-table-fact">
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

const JOB_TONES = { queued: "neutral", running: "info", failed: "bad", completed: "good" };

function jobsHeading(jobs) {
  const active = jobs.filter((job) => job.status === "queued" || job.status === "running").length;
  if (active === jobs.length) return "In progress";
  return active ? "Recent audits" : "Didn’t finish";
}

export function ReportsPage(props) {
  const newLook = useNewLook();
  if (!newLook) return <ReportsPageToday {...props} />;
  return (
    <Suspense
      fallback={
        <LoadingAuditState
          page
          message="Loading reports…"
          shape={{ shape: "table", title: "Reports", described: true }}
        />
      }
    >
      <ReportsListNew
        {...props}
        myFixes={
          <Suspense fallback={null}>
            <MyFixes />
          </Suspense>
        }
      />
    </Suspense>
  );
}

function ReportsPageToday({ accountData, message, status, onRetry }) {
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
            Run an audit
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
                <span role="cell" className="app-table-muted app-table-fact">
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
        <section className="app-card app-card-plain" aria-labelledby="all-reports-title">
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
            <BusyButton
              className="app-button-secondary app-load-more"
              disabled={reportPages.isFetchingNextPage}
              onClick={() => reportPages.fetchNextPage()}
              type="button"
            >
              {reportPages.isFetchingNextPage ? "Loading…" : "Show older reports"}
            </BusyButton>
          )}
        </section>
      )}
      {loaded && (
        <section className="app-card app-card-plain" aria-labelledby="fix-packs-title">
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
                <span role="columnheader" className="app-table-fact">
                  Updated
                </span>
              </div>
              {fixRequests.map((request) => (
                <div className="app-table-row app-table-linkrow" role="row" key={request.id}>
                  <span role="cell" className="app-table-primary">
                    <Link className="app-table-rowlink" to={request.reportPath || "/beta/billing"}>
                      {request.targetHost || request.targetUrl || "Fix Pack"}
                    </Link>
                  </span>
                  <span role="cell">{request.statusLabel || statusLabel(request.status)}</span>
                  <span role="cell" className="app-table-muted app-table-fact" data-label="Updated">
                    {formatDate(request.updatedAt || request.createdAt)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState art="files" icon="wrench">
              No Fix Packs yet. You can buy one from the To fix tab of any report.
            </EmptyState>
          )}
        </section>
      )}
    </div>
  );
}
