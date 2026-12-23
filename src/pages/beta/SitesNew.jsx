import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { useNavigate } from "../../lib/router-hooks.js";
import { Card, Columns, EmptyState, Figure, LoadingState, NoMatches, Panel } from "../../components/look/Look.jsx";
import { SortHead } from "../../components/look/SortHead.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import { StaleNotice } from "../../components/look/RefreshStateNew.jsx";
import { useRefreshing } from "../../lib/use-refreshing.js";
import { Icon } from "../../components/Icon.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { fixNextList, openFindings, problemGroups } from "../../../shared/fix-order.js";
import { lastCheckChange, toFixOf, TREND_CHECKS, trendWait } from "../../lib/home-summary.js";
import { shortDate } from "../../lib/look-date.js";
import { sitePath } from "../../lib/site-paths.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSummary } from "../../lib/requests.js";
import "./home-new.css";
import "./reports-new.css";
import "./sites-new.css";

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");
const PAGE_SIZE = 25;
const count = (value) => Number(value || 0).toLocaleString("en-GB");

/** @param {{ label: string, placeholder: string, value: string, onChange: (value: string) => void }} props */
function ListSearch({ label, placeholder, value, onChange }) {
  return (
    <label className="rl-search nl-list-search">
      <Icon name="search" size={16} />
      <span className="nl-visually-hidden">{label}</span>
      <input onChange={(event) => onChange(event.target.value)} placeholder={placeholder} type="search" value={value} />
    </label>
  );
}

const firstOnPage = (page, total) => Math.min(page, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)) * PAGE_SIZE;

/** @param {{ first: number, shown: number, total: number, noun: string, onPage: (page: number) => void, more?: boolean }} props */
function ListPager({ first, shown, total, noun, onPage, more = false }) {
  if (total <= PAGE_SIZE && !more) return null;
  return (
    <footer className="rl-foot nl-list-foot">
      <span aria-live="polite" className="rl-range">
        {`${count(first + 1)} – ${count(first + shown)} of ${count(total)} ${noun}`}
      </span>
      <span className="nl-list-pager">
        <button
          className="app-button-secondary"
          disabled={first === 0}
          onClick={() => onPage(first / PAGE_SIZE - 1)}
          type="button"
        >
          Previous
        </button>
        <button
          className="app-button-secondary"
          disabled={first + PAGE_SIZE >= total && !more}
          onClick={() => onPage(first / PAGE_SIZE + 1)}
          type="button"
        >
          Next
        </button>
      </span>
    </footer>
  );
}

const SITE_SORTS = {
  host: (entry) => String(entry.host),
  score: (entry) => Number(entry.progress?.scoreNow ?? 0),
  change: (entry) => (entry.progress ? (lastCheckChange(entry.progress) ?? 0) : 0),
  toFix: (entry) => (entry.progress ? toFixOf(entry.progress) : 0)
};

/** @param {any[]} entries
 * @param {{ key: keyof typeof SITE_SORTS, dir: "asc" | "desc" }} sort
 * @returns {any[]} audited sites in the order the sorted column says, then sites with no audit yet, then sites still
 * to verify. Name breaks ties. */
function siteOrder(entries, sort) {
  const rank = (entry) => (entry.site && entry.site.status !== "verified" ? 2 : entry.progress ? 0 : 1);
  const value = SITE_SORTS[sort.key];
  const flip = sort.dir === "desc" ? -1 : 1;
  const compare = (a, b) => {
    const left = value(a);
    const right = value(b);
    return typeof left === "string" ? left.localeCompare(String(right)) : Number(left) - Number(right);
  };
  return [...entries].sort(
    (a, b) => rank(a) - rank(b) || flip * compare(a, b) || String(a.host).localeCompare(String(b.host))
  );
}

/** @param {string[]} unsorted
 * @returns {string} the hosts in name order (client2 before client10), so the list reads the same on every load */
function hostList(unsorted) {
  const hosts = [...unsorted].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (hosts.length <= 3) return hosts.length > 1 ? `${hosts.slice(0, -1).join(", ")} and ${hosts.at(-1)}` : hosts[0];
  return `${hosts.slice(0, 2).join(", ")} and ${hosts.length - 2} more`;
}

const plural = (value, word) => `${Number(value || 0).toLocaleString("en-GB")} ${word}${value === 1 ? "" : "s"}`;

/** @returns {string} a site row's short status line: verification, the weekly check (paused past the plan's limit) or why there is none */
function shortStatus(entry, monitoringLocked, pausedHosts) {
  if (entry.site && entry.site.status !== "verified") return "Not verified yet";
  if (!entry.schedule) return monitoringLocked ? "Weekly checks come with Pro" : "Weekly checks are off";
  if (pausedHosts.includes(entry.schedule.targetHost)) return "Paused, over plan limit";
  const next = entry.schedule.nextRunAt || entry.progress?.nextCheckAt;
  if (!entry.progress && !entry.schedule.lastRunAt) return next ? `First check ${shortDate(next)}` : "First check soon";
  return next ? `Weekly, next ${shortDate(next)}` : "Weekly";
}

/** @param {{
 *   entries: any[], loaded: boolean, status: string, error: import("react").ReactNode, monitoringLocked: boolean,
 *   addButton: import("react").ReactNode, addPanel: import("react").ReactNode, notices: import("react").ReactNode,
 *   accounts: import("react").ReactNode, weeklyUsed: string, weeklyOver?: string[], stale?: boolean,
 *   onRetry?: () => unknown
 * }} props
 */
export function SitesListNew({
  entries,
  stale = false,
  onRetry,
  loaded,
  status,
  error,
  monitoringLocked,
  addButton,
  addPanel,
  notices,
  accounts,
  weeklyUsed,
  weeklyOver = []
}) {
  const statusFor = (entry) => shortStatus(entry, monitoringLocked, weeklyOver);
  const navigate = useNavigate();
  const account = useQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummary, enabled: loaded });
  const refreshing = useRefreshing(account.isFetching && loaded);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState(
    /** @type {{ key: keyof typeof SITE_SORTS, dir: "asc" | "desc" }} */ ({ key: "score", dir: "asc" })
  );
  const onSort = (key) => {
    setPage(0);
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "host" || key === "score" || key === "change" ? "asc" : "desc" }
    );
  };
  const words = query.trim().toLowerCase();
  const found = siteOrder(entries, sort).filter((entry) => !words || String(entry.host).toLowerCase().includes(words));
  const first = firstOnPage(page, found.length);
  const onQuery = (value) => {
    setQuery(value);
    setPage(0);
  };
  const scored = entries.filter((entry) => entry.progress);
  const problems = scored.reduce((sum, entry) => sum + toFixOf(entry.progress), 0);
  const checked = entries.filter((entry) => !entry.schedule || !weeklyOver.includes(entry.schedule.targetHost));
  const weekly = checked.filter((entry) => entry.schedule).length;
  const nextDays = [
    ...new Set(
      checked
        .map((entry) => entry.schedule?.nextRunAt || entry.progress?.nextCheckAt)
        .filter(Boolean)
        .map((value) => shortDate(value))
    )
  ];
  const sharedNext = nextDays.length === 1 ? nextDays[0] : "";
  return (
    <div className="app-page nl-page nl-sites">
      <header className="nl-home-head">
        <div>
          <h1 className="nl-title">Sites</h1>
          <p className="nl-lede">
            {loaded && entries.length
              ? [
                  plural(entries.length, "site"),
                  `${count(problems)} to fix`,
                  sharedNext ? `next check ${sharedNext}` : weekly ? `${weekly} checked weekly` : "",
                  refreshing ? "updating…" : ""
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Each site you own, its score and its weekly check."}
          </p>
        </div>
        {addButton}
      </header>
      {error}
      {stale && <StaleNotice at={account.dataUpdatedAt} onRetry={onRetry} />}
      {addPanel}
      {notices}
      {weeklyOver.length > 0 && (
        <div className="nl-sites-over" role="status">
          <p className="nl-sites-over-title">{weeklyUsed}</p>
          <p>
            {`${weeklyOver.length === 1 ? "The site added last isn’t" : `The ${weeklyOver.length} sites added last aren’t`} checked each week: ${hostList(weeklyOver)}. Upgrade your plan or turn off weekly checks on ${weeklyOver.length === 1 ? "another site" : `${weeklyOver.length} other sites`} to check ${weeklyOver.length === 1 ? "it" : "them"} again.`}
          </p>
        </div>
      )}
      {!loaded ? (
        status === "error" ? null : (
          <Panel label="Loading your sites">
            <Card>
              <LoadingState label="Loading your sites" rows={3} />
            </Card>
          </Panel>
        )
      ) : !entries.length ? (
        addPanel ? null : (
          <Panel>
            <Card>
              <EmptyState
                minHeight={200}
                text="Add your first site above. Its first check runs straight away."
                title="No sites yet"
              />
            </Card>
          </Panel>
        )
      ) : (
        <>
          {entries.length > PAGE_SIZE && (
            <ListSearch label="Search sites" onChange={onQuery} placeholder="Search by domain" value={query} />
          )}
          {words && !found.length ? (
            <NoMatches
              actions={
                <button className="rl-text-link" onClick={() => onQuery("")} type="button">
                  Clear search
                </button>
              }
              title={`No sites match “${query.trim()}”.`}
            />
          ) : (
            <div className="nl-table-wrap">
              <table className="nl-table nl-sites-table">
                <colgroup>
                  <col />
                  <col className="nl-sites-col-num" />
                  <col className="nl-sites-col-num" />
                  <col className="nl-sites-col-trend nl-wide-only" />
                  <col className="nl-sites-col-num" />
                  <col className="nl-sites-col-check nl-wide-only" />
                </colgroup>
                <thead>
                  <tr>
                    <SortHead field="host" label="Site" onSort={onSort} sort={sort} />
                    <SortHead className="nl-num" field="score" label="Score" onSort={onSort} sort={sort} />
                    <SortHead className="nl-num" field="change" label="Change" onSort={onSort} sort={sort} />
                    <th className="nl-wide-only" scope="col">
                      Trend
                    </th>
                    <SortHead className="nl-num" field="toFix" label="To fix" onSort={onSort} sort={sort} />
                    <th className="nl-wide-only" scope="col">
                      Weekly check
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {found.slice(first, first + PAGE_SIZE).map((entry) => {
                    const progress = entry.progress;
                    const change = progress ? lastCheckChange(progress) : null;
                    const unverified = entry.site && entry.site.status !== "verified";
                    const verify = unverified ? (
                      <Link className="nl-sites-verify" to={sitePath(entry.host)}>
                        Verify
                      </Link>
                    ) : null;
                    return (
                      <tr className="nl-click-row" key={entry.host} onClick={() => navigate(sitePath(entry.host))}>
                        <td className="nl-sites-name">
                          <Link className="nl-home-site nl-host-cell" title={entry.host} to={sitePath(entry.host)}>
                            {entry.host}
                          </Link>
                          <span className="nl-caption nl-sites-sub">
                            {statusFor(entry)}
                            {verify && " · "}
                            {verify}
                          </span>
                        </td>
                        <td className="nl-num">{progress ? progress.scoreNow : "–"}</td>
                        <td className={`nl-num${change != null && change < 0 ? " nl-bad" : ""}`}>
                          {change == null ? "–" : signed(change)}
                        </td>
                        <td className="nl-wide-only">
                          {(progress?.points || []).length >= TREND_CHECKS ? (
                            <TrendLine values={progress.points.map((point) => Number(point.score))} />
                          ) : (
                            <span className="nl-zero">–</span>
                          )}
                        </td>
                        <td className="nl-num">{progress ? toFixOf(progress).toLocaleString("en-GB") : "–"}</td>
                        <td
                          className={`nl-wide-only nl-caption${weeklyOver.includes(entry.schedule?.targetHost) ? " nl-sites-paused" : ""}`}
                        >
                          {statusFor(entry)}
                          {verify && " · "}
                          {verify}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {weeklyUsed && !weeklyOver.length && <p className="nl-caption nl-sites-used">{weeklyUsed}</p>}
          <ListPager
            first={first}
            noun="sites"
            onPage={setPage}
            shown={Math.min(PAGE_SIZE, found.length - first)}
            total={found.length}
          />
        </>
      )}
      {accounts}
    </div>
  );
}

/** @param {{ onRunAudit?: () => void }} props */
export function SiteNoAuditNew({ onRunAudit }) {
  return (
    <div className="nl-site-noaudit">
      <p className="nl-site-noaudit-title">No audit yet</p>
      <p className="nl-caption">Run an audit to see this site’s score, what to fix first and every page.</p>
      {onRunAudit && (
        <button className="app-button" onClick={onRunAudit} type="button">
          Run an audit
        </button>
      )}
    </div>
  );
}

/** @param {{ progress: any, latestPath: string, report?: any, crawlMap: import("react").ReactNode, loadingPages: boolean,
 *   notes: import("react").ReactNode, onRunAudit?: () => void }} props
 */
export function SiteOverviewNew({ progress, latestPath, report, crawlMap, loadingPages, notes, onRunAudit }) {
  if (!progress) return <SiteNoAuditNew onRunAudit={onRunAudit} />;
  const points = (progress.points || []).map((point) => ({
    label: shortDate(point.createdAt),
    value: Number(point.score)
  }));
  const pages = Number(progress.pagesNow) || 0;
  const change = lastCheckChange(progress);
  const toFix = report ? problemGroups(openFindings(report)).length : toFixOf(progress);
  const listed = report ? fixNextList(report, Infinity) : progress.fixNext || [];
  const scored = listed.filter((fix) => Number(fix.points) > 0);
  const top = (scored.length ? scored : listed).slice(0, 3);
  const fixHref = (fix) =>
    latestPath && fix.issueId
      ? `${latestPath}?problem=${encodeURIComponent(fix.issueId)}`
      : latestPath || "/beta/reports";
  const checkedAt = progress.points?.at(-1)?.createdAt;
  return (
    <div className="nl-site-overview">
      <Columns
        main={
          <Panel className={points.length >= TREND_CHECKS ? "" : "nl-site-notrend"}>
            <Card>
              <div className="nl-figures">
                <Figure
                  bad={change != null && change < 0}
                  change={change == null ? "" : signed(change)}
                  label="Score"
                  note={change == null ? "first check" : "since the last check"}
                  value={progress.scoreNow}
                />
                <Figure label="To fix" value={<span data-testid="site-to-fix">{count(toFix)}</span>} />
                {pages > 0 && <Figure label="Pages" value={count(pages)} />}
              </div>
              {points.length >= TREND_CHECKS ? (
                <ScoreChart height={180} label="Score at each check" points={points} scale />
              ) : (
                <p className="nl-caption nl-trend-wait">{trendWait(points.length)}</p>
              )}
            </Card>
          </Panel>
        }
        side={
          <Card fill title="Fix next">
            {top.length ? (
              <ol className="nl-home-fixes nl-site-fixes">
                {top.map((fix, index) => (
                  <li key={`${fix.title}-${index}`}>
                    <Link className="nl-home-fix" title={fix.title} to={fixHref(fix)}>
                      <span className={`nl-home-sev nl-home-sev-${fix.severity || "notice"}`} aria-hidden="true" />
                      <span>
                        <strong>{fix.title}</strong>
                      </span>
                      {Number(fix.points) > 0 ? (
                        <span className="nl-home-gain">
                          +{fix.points}
                          <span className="nl-visually-hidden"> points</span>
                        </span>
                      ) : (
                        <span className="nl-home-gain nl-zero">
                          –<span className="nl-visually-hidden"> points not known yet</span>
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="nl-caption">Nothing to fix in the latest audit.</p>
            )}
            {notes}
            <p className="nl-caption nl-home-next">
              {latestPath ? (
                <Link to={latestPath}>
                  {toFix > top.length ? `See all ${count(toFix)} in the report` : "Open the report"}
                </Link>
              ) : null}
              {latestPath ? " · " : ""}
              {`Checked ${shortDate(checkedAt)}`}
            </p>
          </Card>
        }
      />
      {loadingPages ? <LoadingState label="Loading every page" rows={4} /> : crawlMap}
    </div>
  );
}

const changeCell = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return { text: "–", className: "nl-num nl-zero" };
  const change = Number(value);
  if (change < 0) return { text: signed(change), className: "nl-num nl-bad" };
  return { text: signed(change), className: "nl-num" };
};

function reportPath(item) {
  try {
    const path = new URL(item.url).pathname;
    return path === "/" ? "" : path;
  } catch {
    return "";
  }
}

const REPORT_SORTS = {
  date: (item) => Date.parse(item.createdAt) || 0,
  score: (item) => (item.notScored || item.score == null ? null : Number(item.score)),
  change: (item) => (item.notScored || !Number.isFinite(Number(item.scoreChange)) ? null : Number(item.scoreChange)),
  toFix: (item) => (item.notScored ? null : Number(item.toFix ?? item.totalFindings) || 0),
  pages: (item) => (item.pagesScanned ? Number(item.pagesScanned) : null)
};

/** @param {any[]} items
 * @param {{ key: keyof typeof REPORT_SORTS, dir: "asc" | "desc" }} sort
 * @returns {any[]} reports in the order the sorted column says, with blank cells last and the newest first on ties */
function reportOrder(items, sort) {
  const value = REPORT_SORTS[sort.key];
  const flip = sort.dir === "desc" ? -1 : 1;
  return [...items].sort((a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null || right === null) return (left === null ? 1 : 0) - (right === null ? 1 : 0);
    return flip * (left - right) || REPORT_SORTS.date(b) - REPORT_SORTS.date(a);
  });
}

/** @param {{ reports: import("@tanstack/react-query").UseInfiniteQueryResult<any, any> }} props */
export function SiteReportsNew({ reports }) {
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState(
    /** @type {{ key: keyof typeof REPORT_SORTS, dir: "asc" | "desc" }} */ ({ key: "date", dir: "desc" })
  );
  const needAll = sort.key !== "date" || sort.dir !== "desc";
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = reports;
  useEffect(() => {
    if (needAll && hasNextPage && !isFetchingNextPage && !isError) fetchNextPage();
  }, [needAll, hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
  const onSort = (key) => {
    setPage(0);
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "score" ? "asc" : "desc" }
    );
  };
  if (reports.isPending) return <LoadingState label="Loading this site’s reports" rows={4} />;
  if (reports.isError) {
    return <LoadError message="This site’s reports didn’t load." onRetry={() => reports.refetch()} />;
  }
  const items = reportOrder(
    reports.data.pages.flatMap((part) => part.reports || []),
    sort
  );
  const total = Number(reports.data.pages[0]?.total ?? items.length);
  if (!items.length) {
    return <p className="nl-caption nl-site-none">No reports for this site yet.</p>;
  }
  const first = page * PAGE_SIZE;
  const shown = items.slice(first, first + PAGE_SIZE);
  const onPage = (next) => {
    setPage(next);
    if ((next + 1) * PAGE_SIZE > items.length && reports.hasNextPage) reports.fetchNextPage();
  };
  if (!shown.length) return <LoadingState label="Loading older reports" rows={4} />;
  return (
    <>
      <div className="nl-table-wrap">
        <table className="nl-table nl-site-reports" aria-label="Reports for this site">
          <colgroup>
            <col />
            <col className="nl-sites-col-num" />
            <col className="nl-sites-col-num" />
            <col className="nl-sites-col-num" />
            <col className="nl-sites-col-num nl-wide-only" />
          </colgroup>
          <thead>
            <tr>
              <SortHead field="date" label="Date" onSort={onSort} sort={sort} />
              <SortHead className="nl-num" field="score" label="Score" onSort={onSort} sort={sort} />
              <SortHead className="nl-num" field="change" label="Change" onSort={onSort} sort={sort} />
              <SortHead className="nl-num" field="toFix" label="To fix" onSort={onSort} sort={sort} />
              <SortHead className="nl-num nl-wide-only" field="pages" label="Pages" onSort={onSort} sort={sort} />
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const change = changeCell(item.notScored ? null : item.scoreChange);
              const path = reportPath(item);
              return (
                <tr key={item.id}>
                  <td className="nl-sites-name">
                    <Link className="nl-home-site" to={item.reportPath}>
                      {shortDate(item.createdAt)}
                    </Link>
                    {path && (
                      <span className="nl-caption nl-site-report-path" title={path}>
                        {path}
                      </span>
                    )}
                  </td>
                  <td className="nl-num">{item.notScored || item.score == null ? "–" : item.score}</td>
                  <td className={change.className}>{change.text}</td>
                  <td className="nl-num">{item.notScored ? "–" : count(item.toFix ?? item.totalFindings)}</td>
                  <td className="nl-num nl-wide-only">{item.pagesScanned ? count(item.pagesScanned) : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ListPager
        first={first}
        more={Boolean(reports.hasNextPage)}
        noun="reports"
        onPage={onPage}
        shown={shown.length}
        total={Math.max(total, items.length)}
      />
    </>
  );
}

const PAGE_SORTS = {
  path: (item) => String(item.path || item.url),
  score: (item) => (Number.isFinite(Number(item.score)) && item.score !== null ? Number(item.score) : null),
  problems: (item) => item.problems,
  words: (item) => Number(item.wordCount) || 0
};

/** @param {any[]} rows
 * @param {{ key: keyof typeof PAGE_SORTS, dir: "asc" | "desc" }} sort
 * @returns {any[]} pages in the order the sorted column says, with unscored pages last as on the report's Pages tab;
 * critical problems, then the address, break ties. */
function pageOrder(rows, sort) {
  const value = PAGE_SORTS[sort.key];
  const flip = sort.dir === "desc" ? -1 : 1;
  const compare = (a, b) => {
    const left = value(a);
    const right = value(b);
    if (left === null || right === null) return flip * ((left === null ? 1 : 0) - (right === null ? 1 : 0));
    return typeof left === "string" ? left.localeCompare(String(right)) : Number(left) - Number(right);
  };
  return [...rows].sort(
    (a, b) =>
      flip * compare(a, b) || (b.critical || 0) - (a.critical || 0) || String(a.url).localeCompare(String(b.url))
  );
}

/** @param {{ pages: any[], latestPath: string }} props */
export function SitePagesNew({ pages, latestPath }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState(
    /** @type {{ key: keyof typeof PAGE_SORTS, dir: "asc" | "desc" }} */ ({ key: "score", dir: "asc" })
  );
  const onSort = (key) => {
    setPage(0);
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "path" || key === "score" ? "asc" : "desc" }
    );
  };
  const words = query.trim().toLowerCase();
  const rows = pageOrder(
    pages.map((item) => ({ ...item, problems: (item.critical || 0) + (item.warnings || 0) + (item.notices || 0) })),
    sort
  );
  const found = rows.filter(
    (item) => !words || `${item.path || item.url} ${item.h1 || ""}`.toLowerCase().includes(words)
  );
  const first = firstOnPage(page, found.length);
  const onQuery = (value) => {
    setQuery(value);
    setPage(0);
  };
  return (
    <>
      <ListSearch label="Search pages" onChange={onQuery} placeholder="Search by path or H1" value={query} />
      {words && !found.length ? (
        <NoMatches
          actions={
            <button className="rl-text-link" onClick={() => onQuery("")} type="button">
              Clear search
            </button>
          }
          title={`No pages match “${query.trim()}”.`}
        />
      ) : (
        <div className="nl-table-wrap">
          <table className="nl-table nl-site-pages" aria-label="Pages in the latest audit">
            <colgroup>
              <col />
              <col className="nl-sites-col-num" />
              <col className="nl-sites-col-num" />
              <col className="nl-site-col-h1 nl-wide-only" />
              <col className="nl-sites-col-num nl-wide-only" />
            </colgroup>
            <thead>
              <tr>
                <SortHead field="path" label="Page" onSort={onSort} sort={sort} />
                <SortHead className="nl-num" field="score" label="Score" onSort={onSort} sort={sort} />
                <SortHead className="nl-num" field="problems" label="Problems" onSort={onSort} sort={sort} />
                <th className="nl-wide-only" scope="col">
                  H1
                </th>
                <SortHead className="nl-num nl-wide-only" field="words" label="Words" onSort={onSort} sort={sort} />
              </tr>
            </thead>
            <tbody>
              {found.slice(first, first + PAGE_SIZE).map((item) => (
                <tr key={item.url}>
                  <td className="nl-sites-name">
                    <span className="nl-site-page-path" title={item.path || item.url}>
                      {item.path || item.url}
                    </span>
                  </td>
                  <td className="nl-num">{Number.isFinite(Number(item.score)) ? item.score : "–"}</td>
                  <td className="nl-num">{count(item.problems)}</td>
                  <td className="nl-wide-only nl-sites-name">
                    <span title={item.h1 || ""}>{item.h1 || "–"}</span>
                  </td>
                  <td className="nl-num nl-wide-only">{item.wordCount ? count(item.wordCount) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ListPager
        first={first}
        noun="pages"
        onPage={setPage}
        shown={Math.min(PAGE_SIZE, found.length - first)}
        total={found.length}
      />
      <p className="nl-caption nl-site-pages-foot">
        <Link to={`${latestPath}#pages`}>Open every page in the report</Link>
      </p>
    </>
  );
}

export { StaleNotice };
