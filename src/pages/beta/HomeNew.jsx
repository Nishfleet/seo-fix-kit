import { useMemo, useState } from "react";
import { Link } from "../../lib/router.jsx";
import { LoadError } from "../../components/AppStates.jsx";
import {
  Card,
  Columns,
  EmptyState,
  Figure,
  LoadingState,
  Panel,
  SectionHead,
  Segmented
} from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { CrawlBandRows } from "../../components/look/CrawlBand.jsx";
import { bandFromCounts, pagesPerSquare } from "../../lib/crawl-band.js";
import { shortDate } from "../../lib/look-date.js";
import { homeTitle, sinceLastCheck, weeklyAverage } from "../../lib/home-summary.js";
import "./home-new.css";

const RANGES = [
  { value: "4", label: "4 weeks" },
  { value: "12", label: "12 weeks" },
  { value: "52", label: "1 year" }
];

const count = (value, word) =>
  `${value.toLocaleString("en-GB")} ${word}${value === 1 ? "" : word.endsWith("x") ? "es" : "s"}`;
const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return url;
  }
};
const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "±0");

function hasPageCounts(site) {
  return Number(site.pagesNow) > 0 && site.pageStates != null;
}

/** @param {{ sites: any[] }} props */
function SiteBands({ sites }) {
  const per = pagesPerSquare(Math.max(...sites.map((site) => Number(site.pagesNow) || 0)), 160);
  const rows = sites.map((site) => ({
    key: site.host,
    label: site.host,
    href: `/beta/sites/${encodeURIComponent(site.host)}`,
    pages: Number(site.pagesNow),
    losing: Number(site.pageStates.critical) || 0,
    cells: bandFromCounts({ pages: Number(site.pagesNow), ...site.pageStates }, per),
    meta: (
      <>
        {site.scoreNow}{" "}
        {site.checks > 1 && <span className={site.scoreChange < 0 ? "nl-bad" : ""}>{signed(site.scoreChange)}</span>}
      </>
    )
  }));
  return <CrawlBandRows per={per} rows={rows} />;
}

/** @param {{ sites: any[] }} props */
function SiteTable({ sites }) {
  return (
    <div className="nl-table-wrap">
      <table className="nl-table">
        <thead>
          <tr>
            <th scope="col">Site</th>
            <th style={{ width: 120 }} className="nl-num" scope="col">
              Score
            </th>
            <th style={{ width: 120 }} className="nl-num" scope="col">
              Change
            </th>
            <th style={{ width: 120 }} className="nl-wide-only" scope="col">
              Trend
            </th>
            <th style={{ width: 120 }} className="nl-num" scope="col">
              Problems
            </th>
            <th style={{ width: 120 }} className="nl-wide-only" scope="col">
              Last check
            </th>
          </tr>
        </thead>
        <tbody>
          {sites.map((site) => (
            <tr key={site.host}>
              <td>
                <Link className="nl-home-site" to={`/beta/sites/${encodeURIComponent(site.host)}`}>
                  {site.host}
                </Link>
              </td>
              <td className="nl-num">{site.scoreNow}</td>
              <td className={`nl-num${site.scoreChange < 0 ? " nl-bad" : ""}`}>
                {site.checks > 1 ? signed(site.scoreChange) : "First check"}
              </td>
              <td className="nl-wide-only">
                <TrendLine
                  bad={site.scoreChange < 0}
                  values={(site.points || []).map((point) => Number(point.score))}
                />
              </td>
              <td className="nl-num">{Number(site.issuesNow || 0).toLocaleString("en-GB")}</td>
              <td className="nl-wide-only">{shortDate(site.latestAt || site.points?.at(-1)?.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** @param {{
 *   accountData: any, auditPanel: import("react").ReactNode, status: string, message: string, onRetry: () => void,
 *   showAudit: boolean, onOpenAudit: (event?: any) => void, onCloseAudit: () => void, auditRef: any,
 *   fixes: Array<{ item: any, count: number, hosts: string[] }>, fixesHref: string, openFixes: number,
 *   footer: import("react").ReactNode
 * }} props
 */
export function HomeNew({
  accountData,
  auditPanel,
  status,
  message,
  onRetry,
  showAudit,
  onOpenAudit,
  onCloseAudit,
  auditRef,
  fixes,
  fixesHref,
  openFixes,
  footer
}) {
  const [range, setRange] = useState("12");
  const loaded = Boolean(accountData);
  const hasReports = (accountData?.recentReports || []).length > 0;
  const progress = useMemo(() => accountData?.progress || [], [accountData]);
  const weeks = Number(range);
  const [now] = useState(() => Date.now());
  const series = useMemo(() => weeklyAverage(progress, { weeks, now }), [progress, weeks, now]);
  const before = useMemo(() => weeklyAverage(progress, { weeks, now, offsetWeeks: weeks }), [progress, weeks, now]);
  const changes = useMemo(() => sinceLastCheck(progress), [progress]);
  const latest = series.at(-1)?.value ?? null;
  const first = series.length > 1 ? series[0].value : null;
  const problems = progress.reduce((sum, site) => sum + (Number(site.issuesNow) || 0), 0);
  const problemsChange = changes.reduce((sum, change) => sum + change.problems, 0);
  const title =
    loaded && hasReports
      ? homeTitle({
          now: latest,
          before: first,
          sites: progress.length,
          since: series[0] ? shortDate(series[0].at) : ""
        })
      : "Home";
  const lede =
    loaded && hasReports
      ? `${count(progress.length, "site")} · ${count(problems, "open problem")} · last check ${shortDate(
          progress
            .map((site) => site.latestAt)
            .sort()
            .at(-1)
        )}`
      : "Run an audit, fix what it finds, then rerun to confirm.";
  const points = series.map((point) => ({ label: shortDate(point.at), value: point.value }));
  const compare = before.map((point) => ({ label: shortDate(point.at), value: point.value }));
  const nextChecks = progress
    .filter((site) => site.nextCheckAt)
    .sort((a, b) => String(a.nextCheckAt).localeCompare(String(b.nextCheckAt)))
    .slice(0, 3);
  const banded = progress.length > 0 && progress.every(hasPageCounts);
  const losers = progress
    .flatMap((site) => site.topLosers || [])
    .sort((a, b) => Number(b.points) - Number(a.points))
    .slice(0, 5);
  const brokeCount = progress.reduce(
    (sum, site) => sum + (Number(site.changes?.brokeCount ?? site.changes?.broke?.length) || 0),
    0
  );
  const fixedCount = progress.reduce(
    (sum, site) => sum + (Number(site.changes?.fixedCount ?? site.changes?.fixed?.length) || 0),
    0
  );
  const hasChanges = progress.some((site) => site.changes);
  const losersKnown = progress.some((site) => Array.isArray(site.topLosers));

  return (
    <div className="app-page app-home nl-page nl-home">
      <header className="nl-home-head">
        <div>
          <h1 className="nl-title">{title}</h1>
          <p className="nl-lede">{lede}</p>
        </div>
        {loaded && hasReports && !showAudit && (
          <button className="app-button" onClick={onOpenAudit} type="button">
            Run an audit
          </button>
        )}
      </header>

      {!loaded && status === "loading" && (
        <Columns
          main={
            <Panel label="Loading your scores">
              <Card>
                <LoadingState label="Loading your scores" minHeight={300} rows={4} />
              </Card>
            </Panel>
          }
          side={
            <Card fill>
              <LoadingState label="Loading what changed" rows={3} />
            </Card>
          }
        />
      )}
      {status === "error" && <LoadError message={message} onRetry={onRetry} />}

      {loaded && showAudit && (
        <Panel
          actions={
            hasReports ? (
              <button className="app-button-secondary" onClick={onCloseAudit} type="button">
                Close
              </button>
            ) : null
          }
          className="nl-home-audit"
          title={hasReports ? "New audit" : "Run your first audit"}
        >
          <Card>
            <div id="new-audit" ref={auditRef}>
              {auditPanel}
            </div>
          </Card>
        </Panel>
      )}

      {loaded && hasReports && (
        <>
          <Columns
            main={
              <Panel
                actions={<Segmented label="Range" onChange={setRange} options={RANGES} value={range} />}
                title={progress.length > 1 ? "Average score" : "Score"}
              >
                <Card>
                  <div className="nl-figures">
                    <Figure
                      bad={first != null && latest != null && latest < first}
                      change={first != null && latest != null ? signed(Math.round(latest - first)) : ""}
                      label={progress.length > 1 ? "Average score" : "Score"}
                      value={latest == null ? "—" : Math.round(latest)}
                    />
                    <Figure
                      bad={problemsChange > 0}
                      change={changes.length ? signed(problemsChange) : ""}
                      label="Open problems"
                      value={problems.toLocaleString("en-GB")}
                    />
                    <Figure label="Fixes to do" value={openFixes.toLocaleString("en-GB")} />
                  </div>
                  {points.length > 1 ? (
                    <ScoreChart
                      compare={compare.length > 1 ? compare : undefined}
                      compareLabel={`${RANGES.find((option) => option.value === range)?.label} before`}
                      label={progress.length > 1 ? "Average score by week" : "Score by week"}
                      points={points}
                      seriesLabel={progress.length > 1 ? "Average score" : "Score"}
                    />
                  ) : (
                    <EmptyState
                      minHeight={220}
                      text={
                        nextChecks[0]
                          ? `Your trend starts with the next check on ${shortDate(nextChecks[0].nextCheckAt)}.`
                          : "Rerun the audit after a fix and your trend starts here."
                      }
                      title="One check so far"
                    />
                  )}
                </Card>
              </Panel>
            }
            side={
              <>
                <Card title="Since the last check">
                  {hasChanges && (
                    <p className="nl-home-tally">
                      <span className={brokeCount ? "nl-bad" : ""}>{count(brokeCount, "new problem")}</span>
                      <span>{count(fixedCount, "fix")} confirmed</span>
                    </p>
                  )}
                  {changes.length ? (
                    <ul className="nl-home-changes">
                      {changes.slice(0, 4).map((change) => (
                        <li key={change.host}>
                          <span className="nl-home-host">{change.host}</span>
                          <span className={change.score < 0 ? "nl-bad" : ""}>{signed(change.score)}</span>
                          <span className="nl-caption">
                            {change.problems === 0
                              ? "same problems"
                              : change.problems < 0
                                ? `${count(-change.problems, "problem")} fixed`
                                : `${count(change.problems, "new problem")}`}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="nl-caption">Nothing to compare yet. Each site needs two checks.</p>
                  )}
                </Card>
                <Card action={fixesHref ? <a href={fixesHref}>All fixes</a> : null} fill title="Fix next">
                  {fixes.length ? (
                    <ol className="nl-home-fixes">
                      {fixes.map(({ item, hosts }) => (
                        <li key={item.id}>
                          <a
                            className="nl-home-fix"
                            href={hosts.length > 1 ? "/beta/reports" : item.reportPath || fixesHref || "/beta"}
                          >
                            <span
                              className={`nl-home-sev nl-home-sev-${item.severity || "notice"}`}
                              aria-hidden="true"
                            />
                            <span>
                              <strong>{item.title || item.nextActionLabel}</strong>
                              <span className="nl-caption">
                                {hosts.length > 1 ? `${hosts.length} sites` : item.targetHost || "Saved report"}
                                <span className="nl-visually-hidden">, {item.severity || "notice"}</span>
                              </span>
                            </span>
                          </a>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="nl-caption">Nothing open. The next check will tell you if anything breaks.</p>
                  )}
                  {nextChecks.length > 0 && (
                    <p className="nl-caption nl-home-next">
                      Next check:{" "}
                      {nextChecks.map((site) => `${site.host} on ${shortDate(site.nextCheckAt)}`).join(", ")}
                    </p>
                  )}
                </Card>
              </>
            }
          />

          <SectionHead
            actions={<Link to="/beta/sites">All sites</Link>}
            id="home-sites-title"
            title={banded ? "Every page, by site" : "Your sites"}
          />
          {banded ? <SiteBands sites={progress} /> : <SiteTable sites={progress} />}

          <SectionHead title="Pages losing the most points" />
          {losers.length ? (
            <table className="nl-table">
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Site</th>
                  <th className="nl-num" scope="col">
                    Points lost
                  </th>
                </tr>
              </thead>
              <tbody>
                {losers.map((page) => (
                  <tr key={page.url}>
                    <td className="nl-home-url">{pathOf(page.url)}</td>
                    <td>{page.host}</td>
                    <td className="nl-num">{page.points}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <EmptyState
              minHeight={120}
              text={
                losersKnown
                  ? "Your problems are shared across page templates, so fixing one template lifts many pages at once."
                  : "The pages costing you the most points show up after the next check."
              }
              title={losersKnown ? "No single page costs points" : "Shows after the next check"}
            />
          )}
        </>
      )}
      {footer}
    </div>
  );
}
