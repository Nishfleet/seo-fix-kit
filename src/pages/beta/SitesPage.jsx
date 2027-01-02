import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Fragment, lazy, Suspense, useEffect, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useLocation, useNavigate } from "../../lib/router-hooks.js";
import { useArrivalHeading } from "../../lib/use-arrival-heading.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { useSelectedTabFocus } from "../../lib/use-selected-tab-focus.js";
import { toast } from "../../lib/toast.js";
import StatusMessage from "../../StatusMessage.jsx";
import { PageHeader } from "../../components/AppShell.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { LoadingAuditState } from "../../components/AuditStates.jsx";
import { sitesList } from "../../lib/list-pages.js";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { formatDate, formatShortDate, hostKey } from "../../lib/format.js";
import { siteEntries } from "../../lib/site-entries.js";
import { auditScheduleDetail, expiryDetail, keyPageDetail, uptimeDetail } from "../../lib/labels.js";
import { queryClient, queryKeys } from "../../lib/queries.js";
import { fetchReport, fetchReportsPage } from "../../lib/requests.js";
import { scoreClass } from "../../lib/score-tone.js";
import { pagesOf } from "../../lib/crawl-map.js";
import { sitePath } from "../../lib/site-paths.js";
import { hostParts, isNewLook, useNewLook } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";

import { Sparkline } from "../../components/Sparkline.jsx";
import Sentence from "../../components/Sentence.jsx";
import { EmptyState as LookEmptyState } from "../../components/look/Look.jsx";
import "./sites.css";
import "./sites-new.css";
import { BusyButton } from "../../components/BusyButton.jsx";
import { ClientRecipientsLine } from "./ClientRecipientsLine.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const EmptyArt = lazy(() => import("../../components/look/EmptyArt.jsx"));
const SiteConnections = lazy(() =>
  import("./SiteConnections.jsx").then((module) => ({ default: module.SiteConnections }))
);
const GoogleDataCard = lazy(() =>
  import("./GoogleDataCard.jsx").then((module) => ({ default: module.GoogleDataCard }))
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
const loadSitesNew = () => import("./SitesNew.jsx");
const SiteReportsNew = lazy(() => loadSitesNew().then((module) => ({ default: module.SiteReportsNew })));
const SiteTableLoading = lazy(() => loadSitesNew().then((module) => ({ default: module.SiteTableLoading })));
const SitePagesNew = lazy(() => loadSitesNew().then((module) => ({ default: module.SitePagesNew })));
const SiteNoAuditNew = lazy(() => loadSitesNew().then((module) => ({ default: module.SiteNoAuditNew })));
const SitesListNew = sitesList.Component;
const SiteOverviewNew = lazy(() => loadSitesNew().then((module) => ({ default: module.SiteOverviewNew })));
const StaleNoticeNew = lazy(() => loadSitesNew().then((module) => ({ default: module.StaleNotice })));
const CrawlMap = lazy(() => import("./CrawlMap.jsx").then((module) => ({ default: module.CrawlMap })));
const BulkSites = lazy(() => import("./BulkSites.jsx").then((module) => ({ default: module.BulkSites })));
const MicrosoftAdsCard = lazy(() =>
  import("./MicrosoftAdsCard.jsx").then((module) => ({ default: module.MicrosoftAdsCard }))
);
const OpenaiAdsCard = lazy(() => import("./OpenaiAdsCard.jsx").then((module) => ({ default: module.OpenaiAdsCard })));
const loadSparkNotes = () => import("./SparkNotes.jsx");
const SparkNotes = lazy(loadSparkNotes);
const SparkNotesBody = lazy(() => loadSparkNotes().then((module) => ({ default: module.SparkNotesBody })));
const TrendNoteMarkers = lazy(() => loadSparkNotes().then((module) => ({ default: module.TrendNoteMarkers })));

/** @param {{ notes: any[] }} props @returns {import("react").ReactNode} the trend's notes as a closed disclosure whose
 *   summary line draws with the card, so the card keeps its height while the list's module loads */
function SparkNotesList({ notes }) {
  return (
    <details className="spark-notes-details">
      <summary>{notes.length === 1 ? "1 note on this trend" : <>{notes.length} notes on this trend</>}</summary>
      <Suspense fallback={null}>
        <SparkNotesBody notes={notes} />
      </Suspense>
    </details>
  );
}

const TABS = [
  ["overview", "Overview"],
  ["reports", "Reports"],
  ["pages", "Pages"],
  ["connections", "Connections"],
  ["settings", "Settings"]
];
const TAB_KEYS = TABS.map(([key]) => key);
const LIST_PARAMS = ["q", "sort", "page"];

const reportIdOf = (path) => String(path || "").match(/^\/beta\/reports\/([^/?#]+)/)?.[1] || "";

function scheduleFor(schedules, host) {
  return schedules.find((schedule) => hostKey(schedule.targetHost || schedule.targetUrl) === hostKey(host));
}

function auditedOnly(accountData, host) {
  const progress = (accountData?.progress || []).find((row) => hostKey(row.host) === host);
  return progress ? { host: progress.host, progress } : undefined;
}

function statusLine(entry, monitoringLocked, formatDay = formatShortDate, newLook = false) {
  if (entry.site && entry.site.status !== "verified") return "Not verified yet";
  if (!entry.site && !entry.schedule) return "Audited, not verified yet";
  if (entry.schedule) {
    const next = entry.schedule.nextRunAt || entry.progress?.nextCheckAt;
    if (entry.schedule.overLimit) return "Weekly check paused: over your plan’s limit";
    if (newLook && !entry.progress && !entry.schedule.lastRunAt)
      return next ? `No audit yet · first weekly check on ${formatDay(next)}` : "No audit yet";
    return next ? `Checked weekly · next on ${formatDay(next)}` : "Checked weekly";
  }
  return monitoringLocked ? "Weekly checks come with Pro" : "Weekly checks are off";
}

/** @param {{ asked: number, isFounder: boolean, onClose?: () => void, fieldRef: import("react").MutableRefObject<any>, onSiteClaim: any, onSiteHostChange: (value: string) => void, siteHost: string, siteMessage: any, siteStatus: string }} props */
function AddSite({
  asked,
  isFounder,
  onClose,
  fieldRef,
  onSiteClaim,
  onSiteHostChange,
  siteHost,
  siteMessage,
  siteStatus
}) {
  const [mode, setMode] = useState("one");
  const [seen, setSeen] = useState(asked);
  if (asked !== seen) {
    setSeen(asked);
    setMode("one");
  }
  const checks = useFieldErrors();
  useEffect(() => {
    if (asked) focusInPlace(fieldRef.current);
  }, [asked, fieldRef]);
  return (
    <section className="app-card sites-add" aria-labelledby="add-site-title">
      <div className="app-card-head">
        <h2 id="add-site-title">
          Add a site <HelpLink article="verify-site" label="Verify your site" />
        </h2>
        {onClose && (
          <button className="text-button sites-add-cancel" onClick={onClose} type="button">
            Cancel
          </button>
        )}
      </div>
      <div className="sites-add-choice nl-seg" role="radiogroup" aria-label="How many sites">
        {[
          ["one", "One site"],
          ["many", "Add many sites at once"]
        ].map(([key, label]) => (
          <button
            aria-checked={mode === key}
            className={mode === key ? "active" : ""}
            key={key}
            onClick={() => setMode(key)}
            role="radio"
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "one" ? (
        <form
          {...checks.formProps}
          className="site-claim-form"
          onSubmit={checks.guard(async (event) => {
            const refused = await onSiteClaim(event);
            if (refused) checks.setError("site-host", refused);
          })}
        >
          <p className="app-card-text">
            Enter your domain. We’ll give you a tag to paste into your homepage (or a DNS record) that shows you own it.
            {isFounder ? " Founder accounts can audit any site without verifying." : ""}
          </p>
          <label htmlFor="site-host">Domain</label>
          <div className="audit-row">
            <div className="audit-field">
              <input
                {...checks.fieldProps("site-host", "Domain")}
                autoCapitalize="none"
                autoComplete="off"
                inputMode="url"
                onChange={(event) => onSiteHostChange(event.target.value)}
                placeholder="example.com"
                ref={fieldRef}
                required
                spellCheck={false}
                type="text"
                value={siteHost}
              />
              {checks.errorFor("site-host")}
            </div>
            <BusyButton busy={siteStatus === "loading"} type="submit">
              {siteStatus === "loading" ? "Adding…" : "Add site"}
            </BusyButton>
          </div>
          <StatusMessage tone={siteStatus}>{siteMessage}</StatusMessage>
        </form>
      ) : (
        <Suspense fallback={<SkeletonRows rows={1} label="Loading" />}>
          <BulkSites />
        </Suspense>
      )}
    </section>
  );
}

function SitesList(props) {
  const { accountData, message, onRetry, onScheduleAll, scheduleMessage, scheduleStatus, siteStatus, status } = props;
  const location = useLocation();
  const heading = useArrivalHeading();
  const loaded = Boolean(accountData);
  const sites = accountData?.sites || [];
  const schedules = accountData?.schedules || [];
  const monitoring = accountData?.monitoring || {};
  const monitoringLocked = monitoring.status === "plan_required" || monitoring.limit === 0;
  const entries = siteEntries(accountData);
  const [addOpen, setAddOpen] = useState(false);
  const [asked, setAsked] = useState(0);
  const navigate = useNavigate();
  const wantsAdd = location.hash === "#add-site";
  const taking = wantsAdd && loaded;
  const [took, setTook] = useState(false);
  if (taking !== took) {
    setTook(taking);
    if (taking) {
      setAddOpen(true);
      setAsked((times) => times + 1);
    }
  }
  useEffect(() => {
    if (taking) navigate(location.pathname + location.search, { replace: true });
  }, [taking, location.pathname, location.search, navigate]);
  const showAdd = addOpen || (loaded && !entries.length);
  const closable = loaded && entries.length > 0;
  const { openerProps, region, field } = useInPlaceForm(addOpen && closable, setAddOpen);
  const addButton =
    closable && !showAdd ? (
      <button {...openerProps} className="app-button" onClick={() => setAddOpen(true)} type="button">
        Add a site
      </button>
    ) : null;
  const addPanel = showAdd ? (
    <div onFocusCapture={() => setAddOpen(true)} ref={region}>
      <AddSite
        {...props}
        asked={asked}
        fieldRef={field}
        isFounder={accountData?.owner?.accessMode === "founder-override"}
        onClose={closable ? () => setAddOpen(false) : undefined}
      />
    </div>
  ) : null;
  const unmonitored = sites.filter((site) => site.status === "verified" && !scheduleFor(schedules, site.host));
  const accountsOpen = loaded && /[?&](google|bing|microsoft|openai)=/.test(location.search);
  const newLook = useNewLook();
  const overLimit = schedules.filter((schedule) => schedule.overLimit);
  const weeklyUsed = forCount(
    monitoring.limit ?? 5,
    `${schedules.length - overLimit.length} of 1 weekly check used`,
    `${schedules.length - overLimit.length} of ${monitoring.limit ?? 5} weekly checks used`
  );
  if (newLook) {
    return (
      <Suspense
        fallback={
          <LoadingAuditState
            page
            message="Loading your sites…"
            shape={{ shape: "table", title: "Sites", described: true }}
          />
        }
      >
        <SitesListNew
          accounts={
            <details className="sites-accounts" open={accountsOpen || undefined}>
              <summary>Connected accounts</summary>
              <p className="app-card-subtle">Google, Bing and ad accounts you connect are shared by all your sites.</p>
              <Suspense fallback={null}>
                <GoogleDataCard sites={sites} />
                <BingWebmasterCard />
                <MicrosoftAdsCard />
                <OpenaiAdsCard />
              </Suspense>
            </details>
          }
          addButton={addButton}
          addPanel={addPanel}
          entries={entries}
          error={status === "error" && !loaded ? <LoadError message={message} onRetry={onRetry} /> : null}
          onRetry={onRetry}
          stale={status === "error" && loaded}
          loaded={loaded}
          notices={
            <>
              {!showAdd && <StatusMessage tone={siteStatus}>{props.siteMessage}</StatusMessage>}
              {unmonitored.length > 1 && !monitoringLocked && (
                <BusyButton
                  className="text-button sites-all"
                  disabled={scheduleStatus === "loading"}
                  onClick={() => onScheduleAll(unmonitored.map((site) => `https://${site.host}/`))}
                  type="button"
                >
                  Turn on weekly checks for all verified sites
                </BusyButton>
              )}
              <StatusMessage tone={scheduleStatus}>{scheduleMessage}</StatusMessage>
            </>
          }
          status={status}
          monitoringLocked={monitoringLocked}
          weeklyUsed={loaded && !monitoringLocked ? weeklyUsed : ""}
          weeklyOver={loaded && !monitoringLocked ? overLimit.map((schedule) => schedule.targetHost) : []}
        />
      </Suspense>
    );
  }
  return (
    <div className="app-page app-sites">
      <PageHeader
        title="Sites"
        description="Each site you own, its score and its weekly check. Open one to see every page."
        actions={addButton}
        headingRef={heading}
      />
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}
      {addPanel}
      {!showAdd && <StatusMessage tone={siteStatus}>{props.siteMessage}</StatusMessage>}
      <section className="sites-list-section" aria-labelledby="your-sites-title">
        <div className="sites-section-head">
          <h2 id="your-sites-title">Your sites</h2>
          {loaded && !monitoringLocked && <span className="app-progress-label">{weeklyUsed}</span>}
        </div>
        {unmonitored.length > 1 && !monitoringLocked && (
          <BusyButton
            className="text-button sites-all"
            disabled={scheduleStatus === "loading"}
            onClick={() => onScheduleAll(unmonitored.map((site) => `https://${site.host}/`))}
            type="button"
          >
            Turn on weekly checks for all verified sites
          </BusyButton>
        )}
        <StatusMessage tone={scheduleStatus}>{scheduleMessage}</StatusMessage>
        {!loaded ? (
          status === "error" ? (
            <p className="app-empty">Your sites will show here once this page loads.</p>
          ) : (
            <SkeletonRows rows={2} label="Loading your sites" />
          )
        ) : entries.length ? (
          <ul className="sites-list">
            {entries.map((entry) => {
              const score = entry.progress?.scoreNow;
              const checked = entry.progress?.latestAt;
              return (
                <li key={hostKey(entry.host)}>
                  <Link className="sites-row" to={sitePath(entry.host)}>
                    <span className="sites-row-main">
                      <h3>{entry.host}</h3>
                      <span>{statusLine(entry, monitoringLocked)}</span>
                    </span>
                    <span className="sites-row-checked">
                      {checked ? `Last audit ${formatShortDate(checked)}` : "No audit yet"}
                    </span>
                    <span className={scoreClass(score, "sites-row-score")}>
                      {score === undefined || score === null ? "–" : score}
                      <span className="visually-hidden"> score</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState art="site" icon="browser">
            No sites yet. Add your first one above.
          </EmptyState>
        )}
        {monitoring.status !== "active" && (
          <p className="app-footnote">
            {monitoring.message || "Weekly checks are free for verified sites during the beta."}
          </p>
        )}
      </section>
      <details className="sites-accounts" open={accountsOpen || undefined}>
        <summary>Connected accounts</summary>
        <p className="app-card-subtle">Google, Bing and ad accounts you connect are shared by all your sites.</p>
        <Suspense fallback={null}>
          <GoogleDataCard sites={sites} />
          <BingWebmasterCard />
          <MicrosoftAdsCard />
          <OpenaiAdsCard />
        </Suspense>
      </details>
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

function Verification({ site }) {
  return (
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
  );
}

function scheduleLine(monitor, formatDay = formatDate) {
  if (monitor.lastRunAt || !monitor.nextRunAt) return auditScheduleDetail(monitor, formatDay);
  return `Next check ${formatDay(monitor.nextRunAt)}.`;
}

function SourceRow({ title, detail, state = null, children }) {
  return (
    <details className="site-source">
      <summary>
        <strong>{title}</strong>
        <span className="site-source-detail">{detail}</span>
        {state && <span className={`site-source-state${state.on ? " on" : ""}`}>{state.label}</span>}
      </summary>
      <Suspense fallback={<SkeletonRows rows={1} label={`Loading ${title}`} />}>{children}</Suspense>
    </details>
  );
}

function useReport(path) {
  const id = reportIdOf(path);
  return useQuery({ queryKey: queryKeys.report(id), queryFn: () => fetchReport(id), enabled: Boolean(id) });
}

const latestReportError = (latest) =>
  latest.isError && !latest.data ? (
    <LoadError
      error={isNewLook() ? latest.error : undefined}
      message="The latest report didn’t load."
      onRetry={() => latest.refetch()}
    />
  ) : null;

function useSiteReports(host, enabled) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.reports, "site", host],
    queryFn: ({ pageParam }) => fetchReportsPage(pageParam, host),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined,
    enabled: Boolean(enabled && host)
  });
}

function SiteOverview({ entry, onRunAudit }) {
  const progress = entry.progress;
  const points = progress?.points || [];
  const withReports = points.filter((point) => point.reportPath);
  const latestPath = progress?.reportPath || "";
  const previousPath = withReports.length > 1 ? withReports[withReports.length - 2].reportPath : "";
  const latest = useReport(latestPath);
  const previous = useReport(previousPath);
  const newLook = useNewLook();
  const latestFailed = latestReportError(latest);
  if (newLook) {
    const pagesNow = pagesOf(latest.data);
    const pagesBefore = previous.data ? pagesOf(previous.data) : [];
    return (
      <Suspense fallback={<SkeletonRows rows={3} label="Loading this site" />}>
        <SiteOverviewNew
          latestPath={latestPath}
          mapPages={pagesNow}
          mapPrevious={pagesBefore.length ? pagesBefore : null}
          loadingPages={latest.isLoading}
          mapError={latestFailed}
          onRunAudit={onRunAudit}
          report={latest.data}
          markers={
            progress?.notes?.length > 0 ? (
              <Suspense fallback={null}>
                <TrendNoteMarkers notes={progress.notes} points={points} step={0.04} />
              </Suspense>
            ) : null
          }
          notes={progress?.notes?.length > 0 ? <SparkNotesList notes={progress.notes} /> : null}
          progress={progress}
        />
      </Suspense>
    );
  }
  if (!progress) {
    return (
      <EmptyState art="first-check" icon="file">
        No audit of this site yet. Run one to see its score and every page here.
      </EmptyState>
    );
  }
  const problems = Number(progress.issuesNow) || 0;
  const latestPoint = points[points.length - 1];
  const pages = pagesOf(latest.data);
  const before = previous.data ? pagesOf(previous.data) : [];
  return (
    <>
      <section className="site-score" aria-label="Score">
        <div className="site-score-number">
          <strong>{progress.scoreNow}</strong>
          {progress.checks > 1 && (
            <span
              className={`progress-change ${progress.scoreChange > 0 ? "good" : progress.scoreChange < 0 ? "bad" : ""}`}
            >
              {progress.scoreChange > 0 ? "+" : progress.scoreChange < 0 ? "−" : "±"}
              {Math.abs(progress.scoreChange)} since {formatShortDate(progress.since)}
            </span>
          )}
          {progress.checks > 1 && (
            <div className={progress.notes?.length ? "site-spark spark-notes-wrap" : "site-spark"}>
              <Sparkline points={points} />
              {progress.notes?.length > 0 && (
                <Suspense fallback={null}>
                  <SparkNotes notes={progress.notes} points={points} />
                </Suspense>
              )}
            </div>
          )}
        </div>
        <p className="site-score-line">
          <strong>{problems === 1 ? "1 problem" : `${problems.toLocaleString("en-US")} problems`}</strong> in the{" "}
          {formatShortDate(latestPoint?.createdAt)} audit.
        </p>
        {latestPath && (
          <Link className="app-button-secondary" to={latestPath}>
            Open the report →
          </Link>
        )}
      </section>
      {progress.notes?.length > 0 && <SparkNotesList notes={progress.notes} />}
      {latest.isLoading ? (
        <SkeletonRows rows={3} label="Loading every page" />
      ) : latestFailed ? (
        latestFailed
      ) : pages.length ? (
        <Suspense fallback={<SkeletonRows rows={3} label="Loading every page" />}>
          <CrawlMap pages={pages} previous={before.length ? before : null} />
        </Suspense>
      ) : null}
    </>
  );
}

function SiteReports({ entry }) {
  const newLook = useNewLook();
  const day = newLook ? shortDate : formatDate;
  const points = [...(entry.progress?.points || [])].reverse();
  if (!points.length)
    return (
      <EmptyState art="report" icon="file">
        No reports for this site yet.
      </EmptyState>
    );
  return (
    <>
      <div className="app-table" role="table" aria-label="Reports for this site">
        <div className="app-table-row app-table-headrow site-reports-row" role="row">
          <span role="columnheader">Date</span>
          <span role="columnheader">Score</span>
          <span role="columnheader">Problems</span>
        </div>
        {points.map((point) => (
          <div className="app-table-row app-table-linkrow site-reports-row" role="row" key={point.createdAt}>
            <span role="cell" className="app-table-primary">
              {point.reportPath ? (
                <Link className="app-table-rowlink" to={point.reportPath}>
                  {day(point.createdAt)}
                </Link>
              ) : (
                day(point.createdAt)
              )}
            </span>
            <span role="cell" className={newLook ? "app-table-num" : scoreClass(point.score, "app-table-num")}>
              {point.score}
            </span>
            <span role="cell" className="app-table-num">
              {Number(point.issues || 0).toLocaleString("en-US")}
            </span>
          </div>
        ))}
      </div>
      <p className="app-footnote">
        Reports of other pages on this site are under <Link to="/beta/reports">Reports</Link>.
      </p>
    </>
  );
}

function SitePages({ entry }) {
  const latestPath = entry.progress?.reportPath || "";
  const latest = useReport(latestPath);
  const newLook = useNewLook();
  if (!latestPath)
    return (
      <EmptyState art="first-check" icon="file">
        Run an audit to list this site’s pages.
      </EmptyState>
    );
  if (latest.isLoading) {
    const bars = <SkeletonRows rows={4} label="Loading pages" />;
    if (!newLook) return bars;
    return (
      <Suspense fallback={bars}>
        <SiteTableLoading view="pages" />
      </Suspense>
    );
  }
  const latestFailed = latestReportError(latest);
  if (latestFailed) return latestFailed;
  const pages = pagesOf(latest.data)
    .map((page) => ({ ...page, problems: (page.critical || 0) + (page.warnings || 0) + (page.notices || 0) }))
    .sort((a, b) => b.critical - a.critical || b.problems - a.problems || String(a.url).localeCompare(b.url));
  if (!pages.length) {
    return (
      <EmptyState art="report" icon="file">
        The page list is in <Link to={`${latestPath}#pages`}>the latest report</Link>.
      </EmptyState>
    );
  }
  if (newLook) {
    return (
      <Suspense fallback={<SkeletonRows rows={4} label="Loading pages" />}>
        <SitePagesNew latestPath={latestPath} pages={pages} />
      </Suspense>
    );
  }
  const shown = pages.slice(0, 100);
  return (
    <>
      <div className="app-table" role="table" aria-label="Pages in the latest audit">
        <div className="app-table-row app-table-headrow site-pages-row" role="row">
          <span role="columnheader">Page</span>
          <span role="columnheader">Critical</span>
          <span role="columnheader">Problems</span>
        </div>
        {shown.map((page) => (
          <div className="app-table-row site-pages-row" role="row" key={page.url}>
            <span role="cell" className="app-table-primary site-pages-path">
              {page.path || page.url}
            </span>
            <span role="cell" className="app-table-num">
              {page.critical || 0}
            </span>
            <span role="cell" className="app-table-num">
              {page.problems}
            </span>
          </div>
        ))}
      </div>
      <p className="app-footnote">
        {pages.length > shown.length
          ? `Showing the ${shown.length} ${forCount(shown.length, "page", "pages")} with the most problems of ${pages.length.toLocaleString("en-US")}. `
          : ""}
        <Link to={`${latestPath}#pages`}>Open every page in the report</Link>
      </p>
    </>
  );
}

function SiteSettings({ entry, accountData, ...props }) {
  const { onScheduleCreate, onScheduleDelete, onSiteRemove, onSiteVerify, scheduleMessage, scheduleStatus } = props;
  const { siteMessage, siteStatus } = props;
  const navigate = useNavigate();
  const newLook = useNewLook();
  const monitoring = accountData?.monitoring || {};
  const monitoringLocked = monitoring.status === "plan_required" || monitoring.limit === 0;
  const uptimeIncluded = Boolean(accountData?.uptimeAlerts?.included);
  const agencyExtras = Boolean(accountData?.agencyExtras);
  const site = entry.site;
  const verified = !site || site.status === "verified";
  const monitor = entry.schedule;
  const [removing, setRemoving] = useState(false);
  const siteList = site ? [site] : [];
  return (
    <>
      <section className="site-setting" aria-labelledby="weekly-title">
        <h2 id="weekly-title">Weekly checks</h2>
        {verified && monitor ? (
          <>
            <p>
              {monitor.overLimit ? (
                "Weekly check paused: over your plan’s limit. Upgrade your plan or pause weekly checks on another site."
              ) : (
                <>
                  {`Checked ${monitor.cadenceLabel?.toLowerCase() || "weekly"}.`}{" "}
                  {monitor.maxPages > 1 || site
                    ? scheduleLine(monitor, newLook ? shortDate : formatDate)
                    : `Checks ${monitor.targetUrl} every week.`}
                </>
              )}
            </p>
            <p className="site-setting-note">{uptimeDetail(monitor, uptimeIncluded)}</p>
            <p className="site-setting-note">{keyPageDetail(monitor, accountData?.keyPageWatch)}</p>
            {expiryDetail(monitor) && <p className="site-setting-note">{expiryDetail(monitor)}</p>}
            {agencyExtras && (
              <Suspense
                fallback={
                  <div className="client-recipients">
                    <ClientRecipientsLine schedule={monitor} />
                  </div>
                }
              >
                <ClientReportRecipients schedule={monitor} />
              </Suspense>
            )}
            <BusyButton
              ref={handOnFocus}
              className="app-button-secondary"
              disabled={scheduleStatus === "loading"}
              onClick={() => onScheduleDelete(monitor.id)}
              type="button"
            >
              Pause weekly checks
            </BusyButton>
          </>
        ) : !verified ? (
          <p>Verify the site first, then turn on weekly checks.</p>
        ) : monitoringLocked ? (
          <>
            <p>Weekly checks come with Pro and Agency Workspace.</p>
            <Link className="app-button-secondary" to="/beta/billing">
              Get weekly checks with Pro
            </Link>
          </>
        ) : (
          <>
            <p>We rerun the audit every week and show what’s fixed, still open or new.</p>
            <BusyButton
              className="app-button-secondary"
              disabled={scheduleStatus === "loading"}
              onClick={() => onScheduleCreate(`https://${entry.host}/`)}
              type="button"
            >
              Turn on weekly checks
            </BusyButton>
          </>
        )}
        <StatusMessage tone={scheduleStatus}>{scheduleMessage}</StatusMessage>
        {site && verified && (
          <SourceRow title="Large crawl" detail="Every page of a big site, in the background">
            <LargeCrawlCard sites={siteList} />
          </SourceRow>
        )}
      </section>
      {site && !verified && (
        <section className="site-setting" aria-labelledby="verify-title">
          <h2 id="verify-title">Verify that you own it</h2>
          <p>Add one of these to your site, then click Verify. Most people use the homepage tag.</p>
          <Verification site={site} />
          <BusyButton
            className="app-button-secondary"
            disabled={siteStatus === "loading"}
            onClick={() => {
              setRemoving(false);
              onSiteVerify(site.id);
            }}
            type="button"
          >
            Verify
          </BusyButton>
          {!removing && <StatusMessage tone={siteStatus}>{siteMessage}</StatusMessage>}
        </section>
      )}
      {site && onSiteRemove && (
        <section className="site-setting site-remove" aria-labelledby="remove-title">
          <h2 id="remove-title">Remove this site</h2>
          <p>Stops its weekly checks and tracking. Its reports stay under Reports.</p>
          <ConfirmButton
            confirmLabel={`Remove ${site.host} and stop its tracking`}
            disabled={siteStatus === "loading"}
            label="Remove"
            onConfirm={async () => {
              setRemoving(true);
              if ((await onSiteRemove(site.host)) === false) return;
              navigate("/beta/sites", { state: { focusHeading: true } });
              toast(`${site.host} removed.`);
            }}
          />
          {removing && <StatusMessage tone={siteStatus}>{siteMessage}</StatusMessage>}
        </section>
      )}
    </>
  );
}

function SitePage({ host, ...props }) {
  const { accountData, message, onRetry, onRunAudit, onSiteVerify, siteStatus, status } = props;
  const [tab, setTab] = useUrlState("#", "overview", { push: true, resets: LIST_PARAMS, values: TAB_KEYS });
  const heading = useArrivalHeading();
  const loaded = Boolean(accountData);
  const entry = siteEntries(accountData).find((item) => hostKey(item.host) === host) || auditedOnly(accountData, host);
  const monitoringLocked = accountData?.monitoring?.status === "plan_required" || accountData?.monitoring?.limit === 0;
  const unverified = entry?.site && entry.site.status !== "verified";
  const newLook = useNewLook();
  const siteReports = useSiteReports(entry ? hostKey(entry.host) : "", newLook && Boolean(entry) && !unverified);
  const tabs = newLook && unverified ? TABS.filter(([key]) => key === "overview" || key === "settings") : TABS;
  const current = tabs.some(([key]) => key === tab) ? tab : "overview";
  const tabList = useSelectedTabFocus(current);
  const reportTotal = siteReports.data?.pages[0]?.total;
  const counts = {
    reports: newLook && reportTotal != null ? Number(reportTotal) : entry?.progress?.points?.length || 0
  };
  const runAudit = entry ? () => onRunAudit(`https://${hostKey(entry.host)}/`) : undefined;
  const noAudit = newLook && entry && !unverified && !entry.progress;
  const select = (key, focus = false) => {
    setTab(key);
    if (focus) document.getElementById(`site-tab-${key}`)?.focus();
  };
  const onKeyDown = (event) => {
    const keys = tabs.map(([key]) => key);
    const index = keys.indexOf(current);
    if (event.key === "ArrowRight") select(keys[(index + 1) % keys.length], true);
    else if (event.key === "ArrowLeft") select(keys[(index - 1 + keys.length) % keys.length], true);
    else if (event.key === "Home") select(keys[0], true);
    else if (event.key === "End") select(keys[keys.length - 1], true);
    else return;
    event.preventDefault();
  };
  return (
    <div className="app-page app-site nl-page">
      <nav className="site-crumbs" aria-label="Breadcrumb">
        <Link to="/beta/sites">Sites</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">{entry?.host || host}</span>
      </nav>
      <PageHeader
        headingRef={heading}
        title={
          newLook ? (
            <span className="nl-site-host">
              <span className="nl-visually-hidden">{entry?.host || host}</span>
              <span aria-hidden="true">
                {hostParts(entry?.host || host).map((part, index) => (
                  <Fragment key={index}>
                    {index > 0 && <wbr />}
                    <span className={part.length > 24 ? "is-long" : undefined}>{part}</span>
                  </Fragment>
                ))}
              </span>
            </span>
          ) : (
            entry?.host || host
          )
        }
        description={entry ? statusLine(entry, monitoringLocked, newLook ? shortDate : formatShortDate, newLook) : ""}
        actions={
          entry ? (
            unverified ? (
              <BusyButton
                className="app-button"
                disabled={siteStatus === "loading"}
                onClick={() => onSiteVerify(entry.site.id)}
                type="button"
              >
                Verify
              </BusyButton>
            ) : noAudit ? null : (
              <button className="app-button" onClick={runAudit} type="button">
                Run an audit
              </button>
            )
          ) : null
        }
      />
      {status === "error" &&
        (newLook && loaded ? (
          <Suspense fallback={null}>
            <StaleNoticeNew at={queryClient.getQueryState(queryKeys.account)?.dataUpdatedAt || 0} onRetry={onRetry} />
          </Suspense>
        ) : (
          <LoadError message={message} onRetry={onRetry} />
        ))}
      {!loaded ? (
        status === "error" ? null : (
          <SkeletonRows rows={3} label="Loading this site" />
        )
      ) : !entry && newLook ? (
        <LookEmptyState
          action={
            <Link className="app-button-secondary" to="/beta/sites">
              See your sites
            </Link>
          }
          art="site"
          text={`Add ${host} on the Sites page to see its score and pages here.`}
          title="Not one of your sites"
        />
      ) : !entry ? (
        <EmptyState art="site" icon="browser">
          <Sentence
            text="{0} isn’t one of your sites. {1} or add it there."
            values={[
              host,
              <Link key="l" to="/beta/sites">
                See your sites
              </Link>
            ]}
          />
        </EmptyState>
      ) : (
        <>
          {newLook && unverified && current !== "settings" && (
            <StatusMessage tone={props.siteStatus}>{props.siteMessage}</StatusMessage>
          )}
          <div className="report-tabs" ref={tabList} role="tablist" aria-label="Site sections">
            {tabs.map(([key, label]) => (
              <button
                aria-controls={`site-panel-${key}`}
                aria-selected={current === key}
                id={`site-tab-${key}`}
                key={key}
                onClick={() => select(key)}
                onKeyDown={onKeyDown}
                role="tab"
                tabIndex={current === key ? 0 : -1}
                type="button"
              >
                {label}
                {key === "reports" && (newLook || counts.reports > 0) && (
                  <span className={newLook ? "report-tab-count nl-tab-count" : "report-tab-count"}>
                    {counts.reports > 0 || noAudit || reportTotal != null ? counts.reports : null}
                  </span>
                )}
              </button>
            ))}
          </div>
          {newLook && unverified && (
            <p className="nl-caption nl-site-unverified-note">
              Reports, pages and connections open here once you verify the site.
            </p>
          )}
          <div
            aria-labelledby={`site-tab-${current}`}
            className="site-panel"
            id={`site-panel-${current}`}
            role="tabpanel"
          >
            {current === "overview" &&
              (unverified ? (
                <section className="site-setting" aria-labelledby="verify-first-title">
                  <h2 id="verify-first-title">Verify that you own it</h2>
                  {newLook && (
                    <span aria-hidden="true" className="nl-site-verify-art">
                      <Suspense fallback={null}>
                        <EmptyArt kind="site" />
                      </Suspense>
                    </span>
                  )}
                  <p>Add one of these to your site, then click Verify. Most people use the homepage tag.</p>
                  <Verification site={entry.site} />
                  {!newLook && <StatusMessage tone={props.siteStatus}>{props.siteMessage}</StatusMessage>}
                </section>
              ) : (
                <SiteOverview entry={entry} onRunAudit={runAudit} />
              ))}
            {current === "reports" &&
              (newLook ? (
                <Suspense fallback={<SkeletonRows rows={3} label="Loading this site’s reports" />}>
                  <SiteReportsNew reports={siteReports} />
                </Suspense>
              ) : (
                <SiteReports entry={entry} />
              ))}
            {current === "pages" &&
              (noAudit ? (
                <Suspense fallback={<SkeletonRows rows={3} label="Loading pages" />}>
                  <SiteNoAuditNew onRunAudit={runAudit} />
                </Suspense>
              ) : (
                <SitePages entry={entry} />
              ))}
            {current === "connections" && (
              <Suspense fallback={<SkeletonRows rows={3} label="Loading connections" />}>
                <SiteConnections entry={entry} reportId={reportIdOf(entry.progress?.reportPath)} />
              </Suspense>
            )}
            {current === "settings" && <SiteSettings accountData={accountData} entry={entry} {...props} />}
          </div>
        </>
      )}
    </div>
  );
}

export function SitesPage({ host = "", ...props }) {
  return host ? <SitePage host={host} {...props} /> : <SitesList {...props} />;
}
