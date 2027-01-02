import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { ClickRow } from "../../components/look/ClickRow.jsx";
import { PageFailed, PagerButtons } from "../../components/look/PagerButtons.jsx";
import { useNavigate } from "../../lib/router-hooks.js";
import { useArrivalHeading } from "../../lib/use-arrival-heading.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { useBatchedPage, useUrlPage, useUrlSort } from "../../lib/use-url-list.js";
import { EmptyState, NoMatches } from "../../components/look/Look.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import { StaleNotice } from "../../components/look/RefreshStateNew.jsx";
import { useRefreshing } from "../../lib/use-refreshing.js";
import { Icon } from "../../components/Icon.jsx";
import { shortDate, shortDateTime } from "../../lib/look-date.js";
import { safeHostnameLabel } from "../../lib/format.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchReportsPage } from "../../lib/requests.js";
import { auditJobDetail, statusLabel } from "../../lib/labels.js";
import { reportsKeptFor } from "../../lib/reports-kept.js";
import { fillAuditUrl } from "../../lib/audit-prefill.js";
import { SortHead } from "../../components/look/SortHead.jsx";
import "./reports-new.css";
import { useSelectedTabFocus } from "../../lib/use-selected-tab-focus.js";
import { holdsTerm, searchTerm } from "../../../shared/quoted-value.js";

const ACTIVE = new Set(["queued", "running"]);
const PAGE_SIZE = 25;

function siteParts(item) {
  try {
    const url = new URL(item.url);
    return { host: url.hostname, path: url.pathname === "/" ? "" : url.pathname };
  } catch {
    return { host: item.targetHost || safeHostnameLabel(item.url) || "Report", path: "" };
  }
}

const count = (value) => Number(value || 0).toLocaleString("en-US");

function changeText(value) {
  if (value == null || !Number.isFinite(Number(value))) return "–";
  const change = Number(value);
  if (change > 0) return `+${change}`;
  return change < 0 ? `−${Math.abs(change)}` : "0";
}

/** @param {unknown} value
 * @returns {string} the change as the phone row says it, with its label, or "" when there is nothing to compare */
function changeLine(value) {
  const text = changeText(value);
  if (text === "–") return "";
  return text === "0" ? "No change" : `Change ${text}`;
}

function moveFocus(event, scope) {
  const step = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[event.key];
  if (!step || event.metaKey || event.ctrlKey || event.altKey) return;
  const links = [...(scope.current?.querySelectorAll("tbody [data-row-link]") || [])];
  const index = links.indexOf(/** @type {Element} */ (document.activeElement));
  if (index < 0) return;
  event.preventDefault();
  const next = links[Math.min(links.length - 1, Math.max(0, index + step))];
  /** @type {HTMLElement} */ (next).focus();
}

const SORTS = {
  score: (item) => (item.notScored ? -1 : Number(item.score ?? -1)),
  change: (item) => (item.scoreChange == null ? -999 : Number(item.scoreChange)),
  date: (item) => Date.parse(item.createdAt || item.savedAt || item.generatedAt || "") || 0
};

const SORT_KEYS = /** @type {(keyof typeof SORTS)[]} */ (Object.keys(SORTS));
const SORT_FIRST = /** @type {{ key: keyof typeof SORTS, dir: "asc" | "desc" }} */ ({ key: "date", dir: "desc" });

const nameOf = (item) => {
  const { host, path } = siteParts(item);
  return `${host}${path}`;
};
/** @description Rows that tie on the sorted column read A to Z by site, so the order never looks reversed. */
const byName = (a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true, sensitivity: "base" });

/** @description The day, and on wide screens the time too, so same-day rows show why they sit in that order. */
function ReportDate({ value }) {
  const stamp = shortDateTime(value);
  if (!stamp) return null;
  const cut = stamp.lastIndexOf(", ");
  const [day, time] = cut < 0 ? [stamp, ""] : [stamp.slice(0, cut), stamp.slice(cut + 2)];
  return (
    <time dateTime={new Date(value).toISOString()} title={stamp}>
      {day}
      {time && (
        <span className="rl-time">
          <span className="rl-sep">, </span>
          {time}
        </span>
      )}
    </time>
  );
}

function ReportTable({ reports, jobs, navigate, sort, onSort, waiting, listStart }) {
  const [why, setWhy] = useState(/** @type {string[]} */ ([]));
  const toggleWhy = (id) => setWhy((open) => (open.includes(id) ? open.filter((item) => item !== id) : [...open, id]));
  const jobsLast = sort.key !== "date" || sort.dir === "asc";
  const jobRows = jobs.flatMap((job) => {
    const active = ACTIVE.has(job.status);
    const open = why.includes(job.id);
    const whyButton = (
      <button
        aria-controls={`why-${job.id}`}
        aria-expanded={open}
        className="rl-why"
        onClick={() => toggleWhy(job.id)}
        type="button"
      >
        Didn’t finish <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
    );
    const row = (
      <tr className="rl-job" key={job.id}>
        <td className="rl-site">
          <span className="rl-host">{job.targetHost || safeHostnameLabel(job.targetUrl)}</span>
          <span
            className={active ? "rl-job-sub" : "rl-job-sub rl-job-failed"}
            data-label={active ? auditJobDetail(job) : undefined}
          >
            {active ? "Running" : whyButton}
          </span>
        </td>
        <td className="rl-score" />
        <td className="rl-wide rl-job-detail" colSpan={3}>
          {active ? (
            <span className="rl-job-text">
              <span aria-hidden="true" className="rl-pulse" />
              <span className="rl-job-line">{auditJobDetail(job)}</span>
            </span>
          ) : (
            <span className="rl-job-text rl-job-failed">{whyButton}</span>
          )}
        </td>
        <td className="rl-date">
          {active ? (
            "Now"
          ) : (
            <button
              className="rl-text-link"
              onClick={() => {
                navigate("/beta#new-audit");
                fillAuditUrl(job.targetUrl || job.targetHost);
              }}
              type="button"
            >
              Run again
            </button>
          )}
        </td>
      </tr>
    );
    if (active || !open) return [row];
    return [
      row,
      <tr className="rl-job-reason" id={`why-${job.id}`} key={`${job.id}-why`}>
        <td className="rl-wide" colSpan={6}>
          {auditJobDetail(job)}
        </td>
        <td className="rl-narrow" colSpan={3}>
          {auditJobDetail(job)}
        </td>
      </tr>
    ];
  });
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      aria-busy={waiting || undefined}
      className="rl-scroll"
      onKeyDown={(event) => moveFocus(event, listStart)}
      ref={listStart}
      role="group"
      aria-label="Current page"
      data-paged-list=""
      tabIndex={-1}
    >
      <table aria-label="Reports" className="nl-table rl-table">
        <thead>
          <tr>
            <th className="rl-site-col" scope="col">
              Site
            </th>
            <SortHead className="nl-num rl-score" field="score" label="Score" onSort={onSort} sort={sort} />
            <SortHead className="nl-num rl-wide rl-change" field="change" label="Change" onSort={onSort} sort={sort} />
            <th className="nl-num rl-wide" scope="col">
              Pages
            </th>
            <th className="nl-num rl-wide" scope="col">
              To fix
            </th>
            <SortHead className="rl-date" field="date" label="Date" onSort={onSort} sort={sort} />
          </tr>
        </thead>
        <tbody>
          {!jobsLast && jobRows}
          {reports.map((item) => {
            const { host, path } = siteParts(item);
            const change = Number(item.scoreChange);
            return (
              <ClickRow className="rl-row" key={item.id} onOpen={() => navigate(item.reportPath)}>
                <td className="rl-site">
                  <Link className="rl-link nl-host-line" data-row-link="" title={`${host}${path}`} to={item.reportPath}>
                    <span className="rl-host nl-host-cell">{host}</span>
                    {path && <span className="rl-path nl-host-meta">{path}</span>}
                  </Link>
                  <span className="rl-sub">
                    {changeLine(item.scoreChange) && (
                      <>
                        <span className={change < 0 ? "nl-bad" : undefined}>{changeLine(item.scoreChange)}</span>
                        {" · "}
                      </>
                    )}
                    {`${item.notScored || item.toFixPending ? "–" : count(item.toFix ?? item.totalFindings)} to fix`}
                  </span>
                </td>
                <td className="nl-num rl-score">
                  {item.notScored ? <span className="rl-not-scored">Not scored</span> : (item.score ?? "–")}
                </td>
                <td className={`nl-num rl-wide${change < 0 ? " nl-bad" : ""}`}>{changeText(item.scoreChange)}</td>
                <td className="nl-num rl-wide">{count(item.pagesScanned)}</td>
                <td className="nl-num rl-wide">
                  {item.notScored || item.toFixPending ? "–" : count(item.toFix ?? item.totalFindings)}
                </td>
                <td className="rl-date">
                  <ReportDate value={item.createdAt || item.savedAt || item.generatedAt} />
                </td>
              </ClickRow>
            );
          })}
          {jobsLast && jobRows}
        </tbody>
      </table>
    </div>
  );
}

function LoadingTable() {
  return (
    <div aria-busy="true" aria-label="Loading reports" className="rl-scroll" role="status">
      <table aria-hidden="true" className="nl-table rl-table">
        <thead>
          <tr>
            <th className="rl-site-col">Site</th>
            <th className="nl-num rl-score">Score</th>
            <th className="nl-num rl-wide rl-change">Change</th>
            <th className="nl-num rl-wide">Pages</th>
            <th className="nl-num rl-wide">To fix</th>
            <th className="rl-date">Date</th>
          </tr>
        </thead>
        <tbody>
          {[46, 34, 52, 40, 30, 44].map((width) => (
            <tr key={width}>
              <td>
                <span className="rl-bar" style={{ width: `${width}%` }} />
                <span className="rl-bar rl-bar-sub" />
              </td>
              <td className="nl-num rl-score">
                <span className="rl-bar rl-bar-short" />
              </td>
              <td className="nl-num rl-wide">
                <span className="rl-bar rl-bar-short" />
              </td>
              <td className="nl-num rl-wide">
                <span className="rl-bar rl-bar-short" />
              </td>
              <td className="nl-num rl-wide">
                <span className="rl-bar rl-bar-short" />
              </td>
              <td className="rl-date">
                <span className="rl-bar rl-bar-date" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FixPackTable({ requests }) {
  if (!requests.length) {
    return (
      <EmptyState
        action={
          <a className="rl-text-link" href="/docs/fix-files">
            How fix packs work
          </a>
        }
        art="files"
        minHeight={200}
        text="Buy one from the To fix tab of any report. We fix the problems and send the files back."
        title="No fix packs yet"
      />
    );
  }
  return (
    <div className="rl-scroll">
      <table aria-label="Fix packs" className="nl-table rl-table">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th scope="col">Status</th>
            <th className="rl-date" scope="col">
              Updated
            </th>
          </tr>
        </thead>
        <tbody>
          {requests.map((request) => (
            <tr key={request.id}>
              <td className="rl-site">
                <Link className="rl-link" to={request.reportPath || "/beta/billing"}>
                  <span className="rl-host">{request.targetHost || request.targetUrl || "Fix pack"}</span>
                </Link>
              </td>
              <td>{request.statusLabel || statusLabel(request.status)}</td>
              <td className="rl-date">{shortDate(request.updatedAt || request.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function matches(item, words) {
  if (!words) return true;
  const { host, path } = siteParts(item);
  return holdsTerm(`${host}${path}`.toLowerCase(), words);
}

export default function ReportsListNew({ accountData, status, message, onRetry, myFixes }) {
  const navigate = useNavigate();
  const heading = useArrivalHeading();
  const [tab, setTab] = useUrlState("tab", "all", { push: true, resets: ["page"] });
  const [query, setQuery] = useUrlState("q", "", { resets: ["page"] });
  const searchBox = useRef(/** @type {HTMLInputElement | null} */ (null));
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const searchRow = useRef(/** @type {HTMLLabelElement | null} */ (null));
  const [sort, setSort] = useUrlSort(SORT_FIRST, SORT_KEYS);
  const [page, setPage] = useUrlPage();
  const onSort = (key) => {
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }
    );
  };
  const reportPages = useInfiniteQuery({
    queryKey: queryKeys.reports,
    queryFn: ({ pageParam }) => fetchReportsPage(pageParam),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.nextCursor || undefined
  });
  const loaded = Boolean(accountData) && !reportPages.isPending;
  const account = useQuery({ queryKey: queryKeys.account, enabled: false });
  const refreshing = useRefreshing(
    (Boolean(reportPages.data) && reportPages.isFetching && !reportPages.isFetchingNextPage) ||
      (Boolean(accountData) && account.isFetching)
  );
  const listStale = reportPages.isRefetchError;
  const accountStale = status === "error" && Boolean(accountData);
  const reports = reportPages.data
    ? reportPages.data.pages.flatMap((page) => page.reports || [])
    : accountData?.recentReports || [];
  const total = Number(reportPages.data?.pages[0]?.total ?? reports.length);
  const jobs = (accountData?.recentAuditJobs || []).filter((job) => !job.reportPath).slice(0, 5);
  const running = jobs.filter((job) => ACTIVE.has(job.status));
  const fixRequests = accountData?.fixRequests || [];
  const words = searchTerm(query).toLowerCase();
  const shown = reports
    .filter((item) => matches(item, words))
    .sort((a, b) => {
      const value = SORTS[sort.key];
      return (sort.dir === "desc" ? value(b) - value(a) : value(a) - value(b)) || byName(a, b);
    });
  const listed = words ? shown.length : total;
  const first = Math.min(page, Math.max(0, Math.ceil(listed / PAGE_SIZE) - 1)) * PAGE_SIZE;
  const short = !words && first + PAGE_SIZE > reports.length;
  const needAll = Boolean(words) || sort.key !== "date" || sort.dir !== "desc";
  const paged = useBatchedPage(reportPages, { first, size: PAGE_SIZE, short, every: needAll, setPage });
  const { failed, fetching, rowsFrom } = paged;
  const pageRows = shown.slice(rowsFrom, rowsFrom + PAGE_SIZE);
  const shownJobs = (tab === "running" ? running : jobs).filter(
    (job) => !words || holdsTerm(String(job.targetHost || job.targetUrl).toLowerCase(), words)
  );
  const empty = loaded && !reports.length && !jobs.length;
  const tabs = [
    { id: "all", label: "All", count: total },
    ...(running.length ? [{ id: "running", label: "Running", count: running.length }] : []),
    { id: "fixpacks", label: "Fix packs", count: fixRequests.length }
  ];
  const current = tabs.some((item) => item.id === tab) ? tab : "all";
  const tabList = useSelectedTabFocus(current);
  const runButton = (
    <Link className="app-button" to="/beta#new-audit">
      Run an audit
    </Link>
  );

  return (
    <div className="app-page nl-page rl-page">
      <header className="rl-head">
        <h1 className="nl-title" ref={heading} tabIndex={-1}>
          Reports
        </h1>
        <div className="rl-head-actions">
          <span aria-live="polite" className="nl-caption nl-refreshing">
            {refreshing ? "Updating…" : ""}
          </span>
          {!empty && runButton}
        </div>
      </header>
      {status === "error" && !accountData && <LoadError message={message} onRetry={onRetry} />}
      {(listStale || accountStale) && (
        <StaleNotice
          at={listStale ? reportPages.dataUpdatedAt : account.dataUpdatedAt}
          onRetry={() => (listStale ? reportPages.refetch() : onRetry())}
        />
      )}
      {myFixes}
      {empty ? (
        <EmptyState
          action={runButton}
          art="report"
          size="page"
          text="Paste any URL. You get a score, every problem ranked by how much it costs you, and the fix for each."
          title="Run your first audit"
        />
      ) : (
        <>
          <div aria-label="Reports" className="nl-tabs rl-tabs" ref={tabList} role="tablist">
            {tabs.map((item) => (
              <button
                aria-controls="reports-panel"
                aria-selected={current === item.id}
                id={`reports-tab-${item.id}`}
                key={item.id}
                onClick={() => setTab(item.id)}
                role="tab"
                type="button"
              >
                {item.label}
                <span className="rl-count">{loaded ? count(item.count) : ""}</span>
              </button>
            ))}
          </div>
          <div aria-labelledby={`reports-tab-${current}`} id="reports-panel" role="tabpanel">
            {current === "fixpacks" ? (
              <FixPackTable requests={fixRequests} />
            ) : (
              <>
                {current === "all" && (
                  <label className="rl-search" ref={searchRow}>
                    <Icon name="search" size={16} />
                    <span className="nl-visually-hidden">Search reports</span>
                    <input
                      onChange={(event) => setQuery(event.target.value)}
                      ref={searchBox}
                      placeholder="Search by site or page"
                      type="search"
                      value={query}
                    />
                  </label>
                )}
                {reportPages.isError &&
                  !reportPages.isRefetchError &&
                  (!reportPages.isFetchNextPageError || (needAll && !failed)) && (
                    <LoadError
                      error={reportPages.error}
                      message="The full list didn’t load, so only your newest reports are showing."
                      onRetry={() => reportPages.refetch()}
                      retryLabel="Reload reports"
                    />
                  )}
                {!loaded || (fetching && !paged.drawn) ? (
                  <LoadingTable />
                ) : failed && !paged.drawn ? null : words && !shown.length && !shownJobs.length ? (
                  <NoMatches
                    actions={
                      <button
                        className="rl-text-link"
                        onClick={() => {
                          setQuery("");
                          searchBox.current?.focus();
                        }}
                        type="button"
                      >
                        Clear search
                      </button>
                    }
                    title={`No reports match “${query.trim()}”${reportPages.hasNextPage ? " in the reports shown" : ""}.`}
                  />
                ) : (
                  <ReportTable
                    jobs={rowsFrom === 0 ? shownJobs : []}
                    navigate={navigate}
                    onSort={onSort}
                    reports={current === "running" ? [] : pageRows}
                    sort={sort}
                    listStart={listStart}
                    waiting={fetching}
                  />
                )}
                {loaded && current === "all" && (
                  <footer className="rl-foot">
                    <span>{reportsKeptFor(reports)}</span>
                    {Boolean(reports.length) && (
                      <span className="rl-pages">
                        <span aria-live="polite" className="rl-range">
                          {fetching
                            ? "Loading…"
                            : failed && !paged.drawn
                              ? ""
                              : !pageRows.length
                                ? `0 of ${count(total)} ${total === 1 ? "report" : "reports"}`
                                : words && listed <= PAGE_SIZE
                                  ? `${count(shown.length)} of ${count(total)} ${total === 1 ? "report" : "reports"}`
                                  : `${count(rowsFrom + 1)} – ${count(rowsFrom + pageRows.length)} of ${count(listed)} ${words ? "matching reports" : "reports"}`}
                        </span>
                        {listed > PAGE_SIZE && (
                          <PagerButtons
                            canNext={failed || (first + PAGE_SIZE < listed && !fetching)}
                            canPrevious={first > 0}
                            className="rl-pager"
                            drawn={rowsFrom}
                            listStart={listStart}
                            blockStart={searchRow}
                            onNext={paged.next}
                            onPrevious={paged.previous}
                          />
                        )}
                      </span>
                    )}
                  </footer>
                )}
                {failed && current === "all" && (
                  <PageFailed error={reportPages.error} onRetry={() => reportPages.fetchNextPage()} />
                )}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}
