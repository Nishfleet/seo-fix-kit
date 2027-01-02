import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useLayoutEffect, useRef, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { ClickRow } from "../../components/look/ClickRow.jsx";
import { PageFailed, PagerButtons } from "../../components/look/PagerButtons.jsx";
import { useNavigate } from "../../lib/router-hooks.js";
import { useArrivalHeading } from "../../lib/use-arrival-heading.js";
import { useUrlState } from "../../lib/use-url-state.js";
import { useBatchedPage, useUrlPage, useUrlSort } from "../../lib/use-url-list.js";
import { Card, Columns, EmptyState, Figure, LoadingState, NoMatches, Panel } from "../../components/look/Look.jsx";
import { GhostView } from "../../components/GhostView.jsx";
import { PageMapKey } from "../../components/look/PageMapKey.jsx";
import { SortHead } from "../../components/look/SortHead.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import { StaleNotice } from "../../components/look/RefreshStateNew.jsx";
import { useRefreshing } from "../../lib/use-refreshing.js";
import { Icon } from "../../components/Icon.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { fixNextList, openFindings, problemGroups } from "../../../shared/fix-order.js";
import {
  fixNextRows,
  lastCheckChange,
  lastCheckFigure,
  toFixOf,
  toFixText,
  toFixTotal,
  TREND_CHECKS,
  trendWait
} from "../../lib/home-summary.js";
import { shortDate } from "../../lib/look-date.js";
import { countBy, crawlMapSections } from "../../lib/crawl-map.js";
import { PAGE_MAP_PER_SQUARE, pageMapHeight } from "../../lib/crawl-band.js";
import { sitePath } from "../../lib/site-paths.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSummary } from "../../lib/requests.js";
import "./home-new.css";
import "./reports-new.css";
import "./sites-new.css";
import { holdsTerm, searchTerm } from "../../../shared/quoted-value.js";

const CrawlMap = lazy(() => import("./CrawlMap.jsx").then((module) => ({ default: module.CrawlMap })));

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");
const PAGE_SIZE = 25;
const count = (value) => Number(value || 0).toLocaleString("en-GB");

/** @param {{ label: string, placeholder: string, value: string, onChange: (value: string) => void, ref?: import("react").Ref<HTMLInputElement>,
 *   rowRef?: import("react").Ref<HTMLLabelElement> }} props */
function ListSearch({ label, placeholder, value, onChange, ref = undefined, rowRef = undefined }) {
  return (
    <label className="rl-search nl-list-search" ref={rowRef}>
      <Icon name="search" size={16} />
      <span className="nl-visually-hidden">{label}</span>
      <input
        ref={ref}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type="search"
        value={value}
      />
    </label>
  );
}

const REPORT_COLUMNS = [
  ["Date", "", "date", "00 000 0000"],
  ["Score", "nl-num", "score", "00"],
  ["Change", "nl-num", "change", "+0"],
  ["To fix", "nl-num", "toFix", "00"],
  ["Pages", "nl-num nl-wide-only", "pages", "00"]
];
const PAGE_COLUMNS = [
  ["Page", "", "path", "/00000000/000000000"],
  ["Score", "nl-num", "score", "00"],
  ["Problems", "nl-num", "problems", "0"],
  ["H1", "nl-wide-only", "", "0000000 000 000000"],
  ["Words", "nl-num nl-wide-only", "words", "000"]
];
const COLUMN_CLASS = { H1: "nl-site-col-h1 nl-wide-only" };
const UNEVEN_COLUMNS = ["Page", "H1"];

/** @param {{ view: "reports" | "pages" }} props the site's Reports or Pages table drawn as its loading shape */
export function SiteTableLoading({ view }) {
  const pages = view === "pages";
  const columns = pages ? PAGE_COLUMNS : REPORT_COLUMNS;
  const [sort] = useUrlSort(pages ? PAGE_SORT_FIRST : REPORT_SORT_FIRST, pages ? PAGE_SORT_KEYS : REPORT_SORT_KEYS);
  return (
    <GhostView label={pages ? "Loading pages" : "Loading this site’s reports"}>
      {pages && <ListSearch label="Search pages" onChange={() => {}} placeholder="" value="" />}
      <div className="nl-table-wrap">
        <table className={`nl-table ${pages ? "nl-site-pages" : "nl-site-reports"}`}>
          <colgroup>
            {columns.map(([name, className]) => (
              <col
                className={
                  COLUMN_CLASS[name] || (className ? className.replace("nl-num", "nl-sites-col-num") : undefined)
                }
                key={name}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columns.map(([name, className, field]) =>
                field ? (
                  <SortHead className={className} field={field} key={name} label={name} onSort={() => {}} sort={sort} />
                ) : (
                  <th className={className} key={name}>
                    {name}
                  </th>
                )
              )}
            </tr>
          </thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6].map((row) => (
              <tr key={row}>
                {columns.map(([name, className, , stub]) => (
                  <td className={className} key={name}>
                    <span>{UNEVEN_COLUMNS.includes(name) ? stub.slice(0, stub.length - (row % 3) * 2) : stub}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </GhostView>
  );
}

const firstOnPage = (page, total) => Math.min(page, Math.max(0, Math.ceil(total / PAGE_SIZE) - 1)) * PAGE_SIZE;

/** @param {{ first: number, shown: number, total: number, noun: string, onPage?: (page: number) => void, more?: boolean,
 *   paged?: ReturnType<typeof useBatchedPage>, listStart: import("react").RefObject<HTMLDivElement | null>,
 *   blockStart?: import("react").RefObject<HTMLLabelElement | null> }} props
 *   paged drives the pager of a list fetched in batches */
function ListPager({ first, shown, total, noun, onPage, more = false, paged, listStart, blockStart = undefined }) {
  if (total <= PAGE_SIZE && !more) return null;
  return (
    <footer className="rl-foot nl-list-foot">
      <span aria-live="polite" className="rl-range">
        {paged?.failed && !paged.drawn
          ? ""
          : shown && !paged?.fetching
            ? `${count((paged?.rowsFrom ?? first) + 1)} – ${count((paged?.rowsFrom ?? first) + shown)} of ${count(total)} ${noun}`
            : "Loading…"}
      </span>
      <PagerButtons
        canNext={paged?.failed || (!paged?.fetching && (first + PAGE_SIZE < total || more))}
        canPrevious={first > 0}
        className="nl-list-pager"
        drawn={paged?.rowsFrom ?? first}
        listStart={listStart}
        blockStart={blockStart}
        onNext={paged?.next ?? (() => onPage(first / PAGE_SIZE + 1))}
        onPrevious={paged?.previous ?? (() => onPage(first / PAGE_SIZE - 1))}
      />
    </footer>
  );
}

const SITE_SORTS = {
  host: (entry) => String(entry.host),
  score: (entry) => Number(entry.progress?.scoreNow ?? 0),
  change: (entry) => (entry.progress ? (lastCheckChange(entry.progress) ?? 0) : 0),
  toFix: (entry) => (entry.progress ? toFixOf(entry.progress) : 0)
};
const SITE_SORT_KEYS = /** @type {(keyof typeof SITE_SORTS)[]} */ (Object.keys(SITE_SORTS));
const SITE_SORT_FIRST = /** @type {{ key: keyof typeof SITE_SORTS, dir: "asc" | "desc" }} */ ({
  key: "score",
  dir: "asc"
});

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
function shortStatus(entry, monitoringLocked) {
  if (entry.site && entry.site.status !== "verified") return "Not verified yet";
  if (!entry.site && !entry.schedule) return "Audited, not verified yet";
  if (!entry.schedule) return monitoringLocked ? "Weekly checks come with Pro" : "Weekly checks are off";
  if (entry.schedule.overLimit) return "Paused, over plan limit";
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
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const searchRow = useRef(/** @type {HTMLLabelElement | null} */ (null));
  const statusFor = (entry) => shortStatus(entry, monitoringLocked);
  const navigate = useNavigate();
  const heading = useArrivalHeading();
  const account = useQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummary, enabled: loaded });
  const refreshing = useRefreshing(account.isFetching && loaded);
  const [query, onQuery] = useUrlState("q", "", { resets: ["page"] });
  const searchBox = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [page, setPage] = useUrlPage();
  const [sort, setSort] = useUrlSort(SITE_SORT_FIRST, SITE_SORT_KEYS);
  const onSort = (key) => {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "host" || key === "score" || key === "change" ? "asc" : "desc" }
    );
  };
  const words = searchTerm(query).toLowerCase();
  const found = siteOrder(entries, sort).filter(
    (entry) => !words || holdsTerm(String(entry.host).toLowerCase(), words)
  );
  const first = firstOnPage(page, found.length);
  const scored = entries.filter((entry) => entry.progress);
  const problems = toFixTotal(scored.map((entry) => entry.progress));
  const checked = entries.filter((entry) => !entry.schedule?.overLimit);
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
          <h1 className="nl-title" ref={heading} tabIndex={-1}>
            Sites
          </h1>
          <p className="nl-lede">
            {loaded && entries.length
              ? [
                  plural(entries.length, "site"),
                  problems == null ? "counting older reports" : `${count(problems)} to fix`,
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
        <Panel>
          <Card>
            <EmptyState
              minHeight={addPanel ? undefined : 200}
              text="Add your first site above. Then verify it, and you can turn on weekly checks."
              title="No sites yet"
              art="site"
            />
          </Card>
        </Panel>
      ) : (
        <>
          {entries.length > PAGE_SIZE && (
            <ListSearch
              ref={searchBox}
              rowRef={searchRow}
              label="Search sites"
              onChange={onQuery}
              placeholder="Search by domain"
              value={query}
            />
          )}
          {words && !found.length ? (
            <NoMatches
              actions={
                <button
                  className="rl-text-link"
                  onClick={() => {
                    onQuery("");
                    searchBox.current?.focus();
                  }}
                  type="button"
                >
                  Clear search
                </button>
              }
              title={`No sites match “${query.trim()}”.`}
            />
          ) : (
            <div
              className="nl-table-wrap"
              ref={listStart}
              role="group"
              aria-label="Current page"
              data-paged-list=""
              tabIndex={-1}
            >
              <table aria-label="Sites" className="nl-table nl-sites-table">
                <colgroup>
                  <col />
                  <col className="nl-sites-col-num" />
                  <col className="nl-sites-col-num nl-sites-col-change" />
                  <col className="nl-sites-col-trend nl-sites-trend nl-wide-only" />
                  <col className="nl-sites-col-num" />
                  <col className="nl-sites-col-check nl-wide-only" />
                </colgroup>
                <thead>
                  <tr>
                    <SortHead field="host" label="Site" onSort={onSort} sort={sort} />
                    <SortHead className="nl-num" field="score" label="Score" onSort={onSort} sort={sort} />
                    <SortHead className="nl-num" field="change" label="Change" onSort={onSort} sort={sort} />
                    <th className="nl-sites-trend nl-wide-only" scope="col">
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
                      <ClickRow key={entry.host} onOpen={() => navigate(sitePath(entry.host))}>
                        <td className="nl-sites-name">
                          <Link
                            className="nl-home-site nl-host-cell"
                            data-row-link=""
                            title={entry.host}
                            to={sitePath(entry.host)}
                          >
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
                        <td className="nl-sites-trend nl-wide-only">
                          {(progress?.points || []).length >= TREND_CHECKS ? (
                            <TrendLine values={progress.points.map((point) => Number(point.score))} />
                          ) : (
                            <span className="nl-zero">–</span>
                          )}
                        </td>
                        <td className="nl-num">{progress ? toFixText(progress) : "–"}</td>
                        <td
                          className={`nl-wide-only nl-caption${weeklyOver.includes(entry.schedule?.targetHost) ? " nl-sites-paused" : ""}`}
                        >
                          {statusFor(entry)}
                          {verify && " · "}
                          {verify}
                        </td>
                      </ClickRow>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {weeklyUsed && !weeklyOver.length && <p className="nl-caption nl-sites-used">{weeklyUsed}</p>}
          <ListPager
            blockStart={searchRow}
            listStart={listStart}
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
    <EmptyState
      action={
        onRunAudit && (
          <button className="app-button" onClick={onRunAudit} type="button">
            Run an audit
          </button>
        )
      }
      art="first-check"
      size="page"
      text="Run an audit to see this site’s score, what to fix first and every page."
      title="No audit yet"
    />
  );
}

/** @param {{ sections: Array<{ label: string, pages: any[] }>, counts: Record<string, number> }} props
 * The page map's stand-in while its code loads: the same heading, key and section labels, and a block where each
 * section's squares go, as tall as those squares will be at this width (pageMapHeight), so nothing moves when the
 * map arrives.
 */
function PageMapPlaceholder({ sections, counts }) {
  const squares = useRef(/** @type {HTMLElement | null} */ (null));
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const node = squares.current;
    if (!node) return undefined;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <section aria-busy="true" aria-label="Loading every page" className="crawl-map nl-map-placeholder" role="status">
      <div className="crawl-map-head">
        <h2>Every page, by section</h2>
        <PageMapKey counts={counts} per={PAGE_MAP_PER_SQUARE} />
      </div>
      <ul className="crawl-map-sections">
        {sections.map((section, index) => (
          <li key={section.label || index}>
            <span aria-hidden="true" className="crawl-map-label">
              {section.label.startsWith("/") ? <code>{section.label}</code> : <strong>{section.label}</strong>}
              <span>{`${count(section.pages.length)} ${section.pages.length === 1 ? "page" : "pages"}`}</span>
            </span>
            <span aria-hidden="true" className="crawl-map-squares" ref={index === 0 ? squares : undefined}>
              <span className="nl-map-ghost" style={{ height: pageMapHeight(section.pages.length, width) }} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** @param {{ pages: any[], previous: any[] | null, pagesNow: number, loading: boolean,
 *   error: import("react").ReactNode }} props
 * The site's page map, full width under the score and Fix next. Its code loads on its own (lazy), and until then,
 * or while the report loads, a stand-in of the map's own size holds its place.
 */
function SitePageMap({ pages, previous, pagesNow, loading, error }) {
  if (error) return error;
  if (!loading && !pages.length) return null;
  const sections = pages.length
    ? crawlMapSections(pages, previous)
    : [{ label: "", pages: Array.from({ length: Math.max(1, pagesNow) }) }];
  const placeholder = <PageMapPlaceholder counts={pages.length ? countBy(sections) : null} sections={sections} />;
  if (loading || !pages.length) return placeholder;
  return (
    <Suspense fallback={placeholder}>
      <CrawlMap pages={pages} previous={previous} />
    </Suspense>
  );
}

/** @param {{ progress: any, latestPath: string, report?: any, mapPages: any[], mapPrevious: any[] | null,
 *   loadingPages: boolean, mapError: import("react").ReactNode, notes: import("react").ReactNode, markers?: import("react").ReactNode,
 *   onRunAudit?: () => void }} props
 * With a trend line the score card and Fix next sit side by side (flow columns, so the card fills beside a taller
 * Fix next). Before the third check the card is only figures and a line, so it and Fix next stack full width instead
 * of leaving a hole beside the short card. The page map always runs the full width under both.
 */
export function SiteOverviewNew({
  progress,
  latestPath,
  report,
  mapPages,
  mapPrevious,
  loadingPages,
  mapError,
  notes,
  markers = null,
  onRunAudit
}) {
  if (!progress) return <SiteNoAuditNew onRunAudit={onRunAudit} />;
  const points = (progress.points || []).map((point) => ({
    label: shortDate(point.createdAt),
    value: Number(point.score)
  }));
  const trend = points.length >= TREND_CHECKS;
  const pages = Number(progress.pagesNow) || 0;
  const change = lastCheckChange(progress);
  const toFix = report ? problemGroups(openFindings(report)).length : toFixOf(progress);
  const listed = report ? fixNextList(report, Infinity) : progress.fixNext || [];
  const top = fixNextRows(listed);
  const fixHref = (fix) =>
    latestPath && fix.issueId
      ? `${latestPath}?problem=${encodeURIComponent(fix.issueId)}`
      : latestPath || "/beta/reports";
  const checkedAt = progress.points?.at(-1)?.createdAt;
  const score = (
    <Panel className={trend ? "" : "nl-site-notrend"}>
      <Card>
        <div className="nl-figures">
          <Figure
            bad={change != null && change < 0}
            label="Score"
            value={progress.scoreNow}
            {...lastCheckFigure(change, { first: "first check" })}
          />
          <Figure
            label="To fix"
            value={<span data-testid="site-to-fix">{!report && progress.toFixPending ? "–" : count(toFix)}</span>}
          />
          {pages > 0 && <Figure label="Pages" value={count(pages)} />}
        </div>
        {trend ? (
          <ScoreChart height={180} label="Score at each check" overlay={markers} points={points} scale />
        ) : (
          <p className="nl-caption nl-trend-wait">{trendWait(points.length)}</p>
        )}
        {trend && notes}
      </Card>
    </Panel>
  );
  const fixNext = (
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
                {Number(fix.points) > 0 && (
                  <span className="nl-home-gain">
                    +{fix.points}
                    <span className="nl-visually-hidden">{Number(fix.points) === 1 ? " point" : " points"}</span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ol>
      ) : (
        <p className="nl-caption">Nothing to fix in the latest audit.</p>
      )}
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
  );
  return (
    <div className="nl-site-overview">
      {trend ? (
        <Columns flow main={score} side={fixNext} />
      ) : (
        <Columns flow main={fixNext} side={score} sideLabel="Site summary" />
      )}
      <SitePageMap error={mapError} loading={loadingPages} pages={mapPages} pagesNow={pages} previous={mapPrevious} />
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
  toFix: (item) => (item.notScored || item.toFixPending ? null : Number(item.toFix ?? item.totalFindings) || 0),
  pages: (item) => (item.pagesScanned ? Number(item.pagesScanned) : null)
};
const REPORT_SORT_KEYS = /** @type {(keyof typeof REPORT_SORTS)[]} */ (Object.keys(REPORT_SORTS));
const REPORT_SORT_FIRST = /** @type {{ key: keyof typeof REPORT_SORTS, dir: "asc" | "desc" }} */ ({
  key: "date",
  dir: "desc"
});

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
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const navigate = useNavigate();
  const [page, setPage] = useUrlPage();
  const [sort, setSort] = useUrlSort(REPORT_SORT_FIRST, REPORT_SORT_KEYS);
  const needAll = sort.key !== "date" || sort.dir !== "desc";
  const loaded = (reports.data?.pages || []).flatMap((part) => part.reports || []);
  const total = Number(reports.data?.pages[0]?.total ?? loaded.length);
  const first = firstOnPage(page, total);
  const short = first + PAGE_SIZE > loaded.length;
  const paged = useBatchedPage(reports, { first, size: PAGE_SIZE, short, every: needAll, setPage });
  const { failed, fetching, rowsFrom } = paged;
  const onSort = (key) => {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "score" ? "asc" : "desc" }
    );
  };
  if (reports.isPending) return <SiteTableLoading view="reports" />;
  if (reports.isError && !reports.isFetchNextPageError) {
    return (
      <LoadError error={reports.error} message="This site’s reports didn’t load." onRetry={() => reports.refetch()} />
    );
  }
  const items = reportOrder(loaded, sort);
  if (!items.length) {
    return <EmptyState art="report" text="No reports for this site yet." />;
  }
  const shown = items.slice(rowsFrom, rowsFrom + PAGE_SIZE);
  const unfetched = !shown.length || (fetching && !paged.drawn);
  return (
    <>
      {needAll && reports.isFetchNextPageError && !failed && !reports.isFetchingNextPage && (
        <LoadError
          error={reports.error}
          message="The full list didn’t load, so only your newest reports are showing."
          onRetry={() => reports.fetchNextPage()}
        />
      )}
      {unfetched && !failed && <LoadingState label="Loading older reports" rows={4} />}
      <div
        aria-busy={fetching || undefined}
        className="nl-table-wrap"
        ref={listStart}
        role="group"
        aria-label="Current page"
        data-paged-list=""
        tabIndex={-1}
        hidden={unfetched}
      >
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
                <ClickRow key={item.id} onOpen={() => navigate(item.reportPath)}>
                  <td className="nl-sites-name">
                    <Link className="nl-home-site" data-row-link="" to={item.reportPath}>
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
                  <td className="nl-num">
                    {item.notScored || item.toFixPending ? "–" : count(item.toFix ?? item.totalFindings)}
                  </td>
                  <td className="nl-num nl-wide-only">{item.pagesScanned ? count(item.pagesScanned) : "–"}</td>
                </ClickRow>
              );
            })}
          </tbody>
        </table>
      </div>
      <ListPager
        listStart={listStart}
        first={first}
        more={Boolean(reports.hasNextPage)}
        noun="reports"
        paged={paged}
        shown={failed && !paged.drawn ? 0 : shown.length}
        total={Math.max(total, items.length)}
      />
      {failed && <PageFailed error={reports.error} onRetry={() => reports.fetchNextPage()} />}
    </>
  );
}

const PAGE_SORTS = {
  path: (item) => String(item.path || item.url),
  score: (item) => (Number.isFinite(Number(item.score)) && item.score !== null ? Number(item.score) : null),
  problems: (item) => item.problems,
  words: (item) => Number(item.wordCount) || 0
};
const PAGE_SORT_KEYS = /** @type {(keyof typeof PAGE_SORTS)[]} */ (Object.keys(PAGE_SORTS));
const PAGE_SORT_FIRST = /** @type {{ key: keyof typeof PAGE_SORTS, dir: "asc" | "desc" }} */ ({
  key: "score",
  dir: "asc"
});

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
  const listStart = useRef(/** @type {HTMLDivElement | null} */ (null));
  const searchRow = useRef(/** @type {HTMLLabelElement | null} */ (null));
  const [query, onQuery] = useUrlState("q", "", { resets: ["page"] });
  const searchBox = useRef(/** @type {HTMLInputElement | null} */ (null));
  const [page, setPage] = useUrlPage();
  const [sort, setSort] = useUrlSort(PAGE_SORT_FIRST, PAGE_SORT_KEYS);
  const onSort = (key) => {
    setSort((current) =>
      current.key === key
        ? { key, dir: current.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "path" || key === "score" ? "asc" : "desc" }
    );
  };
  const words = searchTerm(query).toLowerCase();
  const rows = pageOrder(
    pages.map((item) => ({ ...item, problems: (item.critical || 0) + (item.warnings || 0) + (item.notices || 0) })),
    sort
  );
  const found = rows.filter(
    (item) => !words || holdsTerm(`${item.path || item.url} ${item.h1 || ""}`.toLowerCase(), words)
  );
  const first = firstOnPage(page, found.length);
  return (
    <>
      <ListSearch
        ref={searchBox}
        rowRef={searchRow}
        label="Search pages"
        onChange={onQuery}
        placeholder="Search by path or H1"
        value={query}
      />
      {words && !found.length ? (
        <NoMatches
          actions={
            <button
              className="rl-text-link"
              onClick={() => {
                onQuery("");
                searchBox.current?.focus();
              }}
              type="button"
            >
              Clear search
            </button>
          }
          title={`No pages match “${query.trim()}”.`}
        />
      ) : (
        <div
          className="nl-table-wrap"
          ref={listStart}
          role="group"
          aria-label="Current page"
          data-paged-list=""
          tabIndex={-1}
        >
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
        blockStart={searchRow}
        listStart={listStart}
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
