import { Link } from "../../lib/router.jsx";
import { Card, Columns, EmptyState, Figure, LoadingState, Panel, SectionHead } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { CrawlBandRows } from "../../components/look/CrawlBand.jsx";
import { bandFromCounts, pagesPerSquare } from "../../lib/crawl-band.js";
import { shortDate } from "../../lib/look-date.js";
import { sitePath } from "../../lib/site-paths.js";
import "./sites-new.css";

const signed = (value) => (value > 0 ? `+${value}` : value < 0 ? `−${-value}` : "±0");
const plural = (value, word) => `${Number(value || 0).toLocaleString("en-GB")} ${word}${value === 1 ? "" : "s"}`;

function banded(entries) {
  return (
    entries.length > 0 && entries.every((entry) => Number(entry.progress?.pagesNow) > 0 && entry.progress?.pageStates)
  );
}

/** @param {{
 *   entries: any[], loaded: boolean, status: string, error: import("react").ReactNode, statusFor: (entry: any) => string,
 *   addButton: import("react").ReactNode, addPanel: import("react").ReactNode, notices: import("react").ReactNode,
 *   accounts: import("react").ReactNode, weeklyUsed: string
 * }} props
 */
export function SitesListNew({
  entries,
  loaded,
  status,
  error,
  statusFor,
  addButton,
  addPanel,
  notices,
  accounts,
  weeklyUsed
}) {
  const scored = entries.filter((entry) => entry.progress);
  const problems = scored.reduce((sum, entry) => sum + (Number(entry.progress.issuesNow) || 0), 0);
  const weekly = entries.filter((entry) => entry.schedule).length;
  const showBands = banded(entries);
  const per = showBands ? pagesPerSquare(Math.max(...entries.map((entry) => Number(entry.progress.pagesNow))), 160) : 1;
  return (
    <div className="app-page nl-page nl-sites">
      <header className="nl-home-head">
        <div>
          <h1 className="nl-title">Sites</h1>
          <p className="nl-lede">
            {loaded && entries.length
              ? `${plural(entries.length, "site")} · ${plural(problems, "open problem")} · ${weekly} checked weekly`
              : "Each site you own, its score and its weekly check."}
          </p>
        </div>
        {addButton}
      </header>
      {error}
      {addPanel}
      {notices}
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
              minHeight={200}
              text="Add your first site above. Its first check runs straight away."
              title="No sites yet"
            />
          </Card>
        </Panel>
      ) : showBands ? (
        <Panel
          actions={weeklyUsed ? <span className="nl-caption">{weeklyUsed}</span> : null}
          title="Every page, by site"
        >
          <Card>
            <CrawlBandRows
              per={per}
              rows={entries.map((entry) => ({
                key: entry.host,
                label: entry.host,
                href: sitePath(entry.host),
                pages: Number(entry.progress.pagesNow),
                losing: Number(entry.progress.pageStates.critical) || 0,
                cells: bandFromCounts({ pages: Number(entry.progress.pagesNow), ...entry.progress.pageStates }, per),
                meta: (
                  <>
                    {entry.progress.scoreNow}{" "}
                    {entry.progress.checks > 1 && (
                      <span className={entry.progress.scoreChange < 0 ? "nl-bad" : ""}>
                        {signed(entry.progress.scoreChange)}
                      </span>
                    )}
                  </>
                )
              }))}
            />
          </Card>
        </Panel>
      ) : (
        <>
          <SectionHead
            actions={weeklyUsed ? <span className="nl-caption">{weeklyUsed}</span> : null}
            title="Your sites"
          />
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
                  <th style={{ width: 200 }} className="nl-wide-only" scope="col">
                    Weekly check
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const progress = entry.progress;
                  return (
                    <tr key={entry.host}>
                      <td>
                        <Link className="nl-home-site" to={sitePath(entry.host)}>
                          {entry.host}
                        </Link>
                      </td>
                      <td className="nl-num">{progress ? progress.scoreNow : "–"}</td>
                      <td className={`nl-num${progress?.scoreChange < 0 ? " nl-bad" : ""}`}>
                        {progress ? (progress.checks > 1 ? signed(progress.scoreChange) : "First check") : ""}
                      </td>
                      <td className="nl-wide-only">
                        {progress && (
                          <TrendLine
                            bad={progress.scoreChange < 0}
                            values={(progress.points || []).map((point) => Number(point.score))}
                          />
                        )}
                      </td>
                      <td className="nl-num">
                        {progress ? Number(progress.issuesNow || 0).toLocaleString("en-GB") : ""}
                      </td>
                      <td className="nl-wide-only nl-caption">{statusFor(entry)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {accounts}
    </div>
  );
}

/** @param {{ progress: any, latestPath: string, crawlMap: import("react").ReactNode, loadingPages: boolean, notes: import("react").ReactNode }} props
 */
export function SiteOverviewNew({ progress, latestPath, crawlMap, loadingPages, notes }) {
  if (!progress) {
    return (
      <Panel>
        <Card>
          <EmptyState
            minHeight={200}
            text="Run an audit of this site to see its score and every page here."
            title="No audit yet"
          />
        </Card>
      </Panel>
    );
  }
  const points = (progress.points || []).map((point) => ({
    label: shortDate(point.createdAt),
    value: Number(point.score)
  }));
  const pages = Number(progress.pagesNow) || 0;
  return (
    <div className="nl-site-overview">
      <Columns
        main={
          <Panel title="Score">
            <Card>
              <div className="nl-figures">
                <Figure
                  bad={progress.checks > 1 && progress.scoreChange < 0}
                  change={progress.checks > 1 ? signed(progress.scoreChange) : ""}
                  label="Score"
                  note={progress.checks > 1 ? `since ${shortDate(progress.since)}` : "first check"}
                  value={progress.scoreNow}
                />
                <Figure label="Open problems" value={Number(progress.issuesNow || 0).toLocaleString("en-GB")} />
                {pages > 0 && <Figure label="Pages" value={pages.toLocaleString("en-GB")} />}
              </div>
              {points.length > 1 ? (
                <ScoreChart height={180} label="Score at each check" points={points} />
              ) : (
                <EmptyState minHeight={180} text="The trend starts with the second check." title="One check so far" />
              )}
            </Card>
          </Panel>
        }
        side={
          <>
            <Card title="Latest report">
              <p className="nl-caption">
                {plural(Number(progress.issuesNow) || 0, "problem")} in the{" "}
                {shortDate(progress.points?.at(-1)?.createdAt)} audit.
              </p>
              {latestPath && <Link to={latestPath}>Open the report</Link>}
            </Card>
            <Card fill title="Next check">
              <p className="nl-caption">
                {progress.nextCheckAt
                  ? `${shortDate(progress.nextCheckAt)}, then every week.`
                  : "Weekly checks are off for this site."}
              </p>
              {notes}
            </Card>
          </>
        }
      />
      {loadingPages ? <LoadingState label="Loading every page" rows={4} /> : crawlMap}
    </div>
  );
}
