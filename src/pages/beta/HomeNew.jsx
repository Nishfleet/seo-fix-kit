import { useMemo, useState } from "react";
import { LoadError } from "../../components/AppStates.jsx";
import { Card, Columns, Figure, LoadingState, Panel, SectionHead, Segmented } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { SiteRows } from "../../components/look/SiteRows.jsx";
import { CrawlBandRows } from "../../components/look/CrawlBand.jsx";
import { bandFromCounts, pagesPerSquare } from "../../lib/crawl-band.js";
import { shortDate } from "../../lib/look-date.js";
import {
  fallingSites,
  homeTitle,
  nextCheckLine,
  sinceLastCheck,
  toFixOf,
  weeklyAverage
} from "../../lib/home-summary.js";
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
const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "0");
const PERIOD = { 4: "over 4 weeks", 12: "over 12 weeks", 52: "over the year" };

const changeTitle = (entry) => (typeof entry === "string" ? entry : entry?.title || entry?.label || "");

/** @param {{ progress: any[], lastCheck: string }} props */
function SinceLastCheck({ progress, lastCheck }) {
  const known = progress.some((site) => site.changes);
  if (known) {
    const broke = progress.reduce(
      (sum, site) => sum + (Number(site.changes?.brokeCount ?? site.changes?.broke?.length) || 0),
      0
    );
    const fixed = progress.reduce(
      (sum, site) => sum + (Number(site.changes?.fixedCount ?? site.changes?.fixed?.length) || 0),
      0
    );
    if (!broke && !fixed) return <p className="nl-caption">Nothing changed at the last check on {lastCheck}.</p>;
    const items = progress
      .flatMap((site) => [
        ...(site.changes?.broke || []).map((entry) => ({ kind: "new", site, title: changeTitle(entry) })),
        ...(site.changes?.fixed || []).map((entry) => ({ kind: "fixed", site, title: changeTitle(entry) }))
      ])
      .filter((item, index, all) => item.title && all.findIndex((other) => other.title === item.title) === index);
    const newOnes = items.filter((item) => item.kind === "new");
    const fixedOnes = items.filter((item) => item.kind === "fixed");
    const firstNew = newOnes.slice(0, fixedOnes.length ? 2 : 3);
    const shown = [...firstNew, ...fixedOnes.slice(0, 3 - firstNew.length)];
    const more = broke + fixed - shown.length;
    return (
      <>
        <p className="nl-home-tally">
          {[fixed ? `${fixed.toLocaleString("en-GB")} fixed` : "", broke ? `${broke.toLocaleString("en-GB")} new` : ""]
            .filter(Boolean)
            .join(", ")}
        </p>
        {shown.length > 0 && (
          <ul className="nl-home-changes">
            {shown.map((item, index) => (
              <li key={`${item.site.host}-${index}`}>
                <a href={item.site.reportPath || `/beta/sites/${encodeURIComponent(item.site.host)}`}>
                  <span className={`nl-home-tag${item.kind === "new" ? " nl-bad" : ""}`}>
                    {item.kind === "new" ? "New" : "Fixed"}
                  </span>
                  <span className="nl-home-change-title">{item.title}</span>
                  <span className="nl-caption">{item.site.host}</span>
                </a>
              </li>
            ))}
            {more > 0 && (
              <li>
                <a className="nl-home-more" href="/beta/reports">
                  {more.toLocaleString("en-GB")} more
                </a>
              </li>
            )}
          </ul>
        )}
      </>
    );
  }
  const changes = sinceLastCheck(progress).filter((change) => change.score !== 0 || change.problems !== 0);
  if (!progress.some((site) => (site.points || []).length > 1))
    return <p className="nl-caption">Nothing to compare yet. Each site needs two checks.</p>;
  if (!changes.length) return <p className="nl-caption">Nothing changed at the last check on {lastCheck}.</p>;
  const fixedTotal = changes.reduce((sum, change) => sum + Math.max(0, -change.problems), 0);
  const newTotal = changes.reduce((sum, change) => sum + Math.max(0, change.problems), 0);
  return (
    <>
      <p className="nl-home-tally">
        {[
          fixedTotal ? `${fixedTotal.toLocaleString("en-GB")} fixed` : "",
          newTotal ? `${newTotal.toLocaleString("en-GB")} new` : ""
        ]
          .filter(Boolean)
          .join(", ") || "Scores moved, problems held"}
      </p>
      <ul className="nl-home-changes">
        {changes.slice(0, 4).map((change) => {
          const site = progress.find((entry) => entry.host === change.host);
          return (
            <li key={change.host}>
              <a href={site?.reportPath || `/beta/sites/${encodeURIComponent(change.host)}`}>
                <span className={`nl-home-tag${change.score < 0 ? " nl-bad" : ""}`}>{signed(change.score)}</span>
                <span className="nl-home-change-title">{change.host}</span>
                <span className="nl-caption">
                  {[
                    change.problems < 0 ? `${count(-change.problems, "problem")} fixed` : "",
                    change.problems > 0 ? count(change.problems, "new problem") : ""
                  ]
                    .filter(Boolean)
                    .join(", ") || "Same problems"}
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const EXAMPLE = [
  { host: "fernwaysupply.example", pages: 1248, critical: 72, warning: 160, fixed: 41, score: 71, toFix: 34 }
];

function ExampleMap() {
  const per = pagesPerSquare(1248, 160);
  return (
    <Card className="nl-home-example" title="What one audit shows">
      <p className="nl-caption">
        An example site. Each square is a group of its pages, coloured by what the audit found on them.
      </p>
      <CrawlBandRows
        per={per}
        rows={EXAMPLE.map((site) => ({
          key: site.host,
          label: site.host,
          pages: site.pages,
          losing: site.critical,
          name: `Example: ${site.host}, ${site.pages} pages, ${site.critical} losing points`,
          cells: bandFromCounts(site, per),
          meta: (
            <span className="nl-home-rowmeta nl-home-rowmeta-two">
              <span>
                <small className="nl-home-rowlabel">Score </small>
                {site.score}
              </span>
              <span>
                <small className="nl-home-rowlabel">To fix </small>
                {site.toFix}
              </span>
            </span>
          )
        }))}
      />
    </Card>
  );
}

function fixHref(item, hosts, fallback) {
  if (hosts.length > 1) return "/beta/reports";
  if (!item.reportPath) return fallback || "/beta";
  return item.issueId ? `${item.reportPath}?problem=${encodeURIComponent(item.issueId)}` : item.reportPath;
}

/** @param {{
 *   accountData: any, auditPanel: import("react").ReactNode, status: string, message: string, onRetry: () => void,
 *   showAudit: boolean, onOpenAudit: (event?: any) => void, onCloseAudit: () => void, auditRef: any,
 *   fixes: Array<{ item: any, count: number, hosts: string[] }>, fixesHref: string, openFixes: number,
 *   footer: import("react").ReactNode, auditRun?: { status: string, host?: string }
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
  footer,
  auditRun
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
  const problems = progress.reduce((sum, site) => sum + toFixOf(site), 0);
  const changesKnown = progress.some((site) => site.changes);
  const problemsChange = changesKnown
    ? progress.reduce(
        (sum, site) =>
          sum +
          (Number(site.changes?.brokeCount ?? site.changes?.broke?.length) || 0) -
          (Number(site.changes?.fixedCount ?? site.changes?.fixed?.length) || 0),
        0
      )
    : changes.reduce((sum, change) => sum + change.problems, 0);
  const lastCheck = shortDate(
    progress
      .map((site) => site.latestAt)
      .sort()
      .at(-1)
  );
  const latestAt = progress
    .map((site) => site.latestAt)
    .sort()
    .at(-1);
  const recent = Boolean(latestAt) && now - new Date(latestAt).getTime() < 7 * 86400000;
  const title =
    loaded && hasReports
      ? homeTitle({
          now: latest,
          before: first,
          sites: progress.length,
          period: PERIOD[weeks] || `over ${weeks} weeks`,
          recent,
          problems,
          falling: fallingSites(progress)
        })
      : loaded
        ? { lead: "Start with one audit.", rest: "Fix what it finds, then rerun to confirm." }
        : { lead: "Home", rest: "" };
  const several = progress.length > 1;
  const points = series.map((point) => ({ label: shortDate(point.at), value: point.value }));
  const compare = before.map((point) => ({ label: shortDate(point.at), value: point.value }));
  const nextCheck = nextCheckLine(progress, shortDate);
  const losers = progress
    .flatMap((site) => site.topLosers || [])
    .filter((page, index, all) => all.findIndex((other) => other.url === page.url) === index)
    .sort((a, b) => Number(b.points) - Number(a.points))
    .slice(0, 5);

  return (
    <div className="app-page app-home nl-page nl-home">
      <header className="nl-home-head">
        <h1 className="nl-title nl-home-title">
          {title.lead}
          {title.rest && <span className="nl-title-rest"> {title.rest}</span>}
        </h1>
        {loaded && hasReports && !showAudit && (
          <button className="app-button" onClick={onOpenAudit} type="button">
            Run an audit
          </button>
        )}
      </header>

      {!loaded && status === "loading" && (
        <Columns
          main={
            <Card>
              <LoadingState label="Loading your scores" minHeight={360} rows={4} />
            </Card>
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
          title={hasReports && !["loading", "done"].includes(auditRun?.status || "") ? "New audit" : undefined}
        >
          <Card>
            <div id="new-audit" ref={auditRef}>
              {auditPanel}
            </div>
          </Card>
        </Panel>
      )}

      {loaded && !hasReports && showAudit && (!auditRun || auditRun.status === "idle") && <ExampleMap />}

      {loaded && hasReports && (
        <>
          <Columns
            main={
              <Panel className="nl-home-panel">
                <Card className="nl-home-focal">
                  <div className="nl-home-focal-head">
                    <div className="nl-figures">
                      <Figure
                        bad={first != null && latest != null && latest < first}
                        change={first != null && latest != null ? signed(Math.round(latest - first)) : ""}
                        label={several ? "Average score" : "Score"}
                        note={first != null ? PERIOD[weeks] : ""}
                        value={latest == null ? "—" : Math.round(latest)}
                      />
                      <Figure
                        bad={problemsChange > 0}
                        change={changesKnown || changes.length ? signed(problemsChange) : ""}
                        label="To fix"
                        note={changesKnown || changes.length ? (recent ? "this week" : "at the last check") : ""}
                        value={problems.toLocaleString("en-GB")}
                      />
                      <Figure label="Fixes under way" value={openFixes.toLocaleString("en-GB")} />
                    </div>
                    {points.length > 1 && (
                      <Segmented label="Range" onChange={setRange} options={RANGES} value={range} />
                    )}
                  </div>
                  {points.length > 1 ? (
                    <ScoreChart
                      compare={compare.length > 1 ? compare : undefined}
                      compareLabel={`${RANGES.find((option) => option.value === range)?.label} before`}
                      height={180}
                      label={several ? "Average score by week" : "Score by week"}
                      points={points}
                      seriesLabel={several ? "Average score" : "Score"}
                    />
                  ) : (
                    <p className="nl-caption nl-home-onecheck">
                      One check so far.{" "}
                      {nextCheck
                        ? `The trend starts with the next check (${nextCheck.replace(/^Next check /, "")}).`
                        : "Rerun the audit after a fix and the trend starts here."}
                    </p>
                  )}
                  <SiteRows changeLabel={recent ? "This week" : "Last check"} sites={progress} />
                </Card>
              </Panel>
            }
            side={
              <>
                <Card title="Since the last check">
                  <SinceLastCheck lastCheck={lastCheck} progress={progress} />
                </Card>
                <Card action={fixesHref ? <a href={fixesHref}>All fixes</a> : null} fill title="Fix next">
                  {fixes.length ? (
                    <ol className="nl-home-fixes">
                      {[...fixes]
                        .sort((a, b) => (Number(b.item.points) || 0) - (Number(a.item.points) || 0))
                        .map(({ item, hosts }) => (
                          <li key={item.id}>
                            <a className="nl-home-fix" href={fixHref(item, hosts, fixesHref)}>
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
                              {Number(item.points) > 0 && (
                                <span className="nl-home-gain">
                                  +{item.points}
                                  <span className="nl-visually-hidden"> points</span>
                                </span>
                              )}
                            </a>
                          </li>
                        ))}
                    </ol>
                  ) : (
                    <p className="nl-caption">Nothing open. The next check will tell you if anything breaks.</p>
                  )}
                  {nextCheck && <p className="nl-caption nl-home-next">{nextCheck}</p>}
                </Card>
              </>
            }
          />

          {losers.length > 0 && (
            <>
              <SectionHead title="Pages losing the most points" />
              <div className="nl-table-wrap">
                <table className="nl-table">
                  <thead>
                    <tr>
                      <th scope="col">Page</th>
                      <th className="nl-wide-only" scope="col" style={{ width: 200 }}>
                        Site
                      </th>
                      <th className="nl-num" scope="col" style={{ width: 120 }}>
                        Points lost
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {losers.map((page) => (
                      <tr key={page.url}>
                        <td className="nl-home-url">{pathOf(page.url)}</td>
                        <td className="nl-wide-only">{page.host}</td>
                        <td className="nl-num">{page.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
      {footer}
    </div>
  );
}
