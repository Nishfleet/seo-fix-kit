import { Link } from "../../lib/router.jsx";
import { Card, Columns, EmptyState, Figure, LoadingState, Panel } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { TrendLine } from "../../components/look/TrendLine.jsx";
import { SiteRows } from "../../components/look/SiteRows.jsx";
import { groupByProblem } from "../../../shared/fix-patterns.js";
import { lastCheckChange, toFixOf } from "../../lib/home-summary.js";
import { shortDate } from "../../lib/look-date.js";
import { sitePath } from "../../lib/site-paths.js";
import "./home-new.css";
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
  const problems = scored.reduce((sum, entry) => sum + toFixOf(entry.progress), 0);
  const weekly = entries.filter((entry) => entry.schedule).length;
  const showBands = banded(entries);
  const nextDays = [
    ...new Set(
      entries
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
              ? `${plural(entries.length, "site")} · ${plural(problems, "problem")} to fix · ${weekly} checked weekly${
                  sharedNext ? `, next ${sharedNext}` : ""
                }${weeklyUsed ? ` (${weeklyUsed})` : ""}`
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
      ) : showBands ? (
        <Panel>
          <Card className="nl-home-focal">
            <SiteRows
              detailFor={(site) => {
                const parts = [
                  Number(site.pagesNow) ? plural(Number(site.pagesNow), "page") : "",
                  site.latestAt ? `checked ${shortDate(site.latestAt)}` : "",
                  site.nextCheckAt && shortDate(site.nextCheckAt) !== sharedNext
                    ? `next ${shortDate(site.nextCheckAt)}`
                    : ""
                ];
                return parts.filter(Boolean).join(" · ");
              }}
              hrefFor={sitePath}
              sites={entries.map((entry) => entry.progress)}
            />
          </Card>
        </Panel>
      ) : (
        <>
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
                    To fix
                  </th>
                  <th style={{ width: 160 }} className="nl-wide-only" scope="col">
                    Weekly check
                  </th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry) => {
                  const progress = entry.progress;
                  const change = progress ? lastCheckChange(progress) : null;
                  return (
                    <tr key={entry.host}>
                      <td>
                        <Link className="nl-home-site" to={sitePath(entry.host)}>
                          {entry.host}
                        </Link>
                      </td>
                      <td className="nl-num">{progress ? progress.scoreNow : "–"}</td>
                      <td className={`nl-num${change != null && change < 0 ? " nl-bad" : ""}`}>
                        {progress ? (change == null ? "First check" : signed(change)) : ""}
                      </td>
                      <td className="nl-wide-only">
                        {progress && <TrendLine values={(progress.points || []).map((point) => Number(point.score))} />}
                      </td>
                      <td className="nl-num">{progress ? toFixOf(progress).toLocaleString("en-GB") : ""}</td>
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

/** @param {{ progress: any, latestPath: string, crawlMap: import("react").ReactNode, loadingPages: boolean, notes: import("react").ReactNode, fixes?: any[] }} props
 */
export function SiteOverviewNew({ progress, latestPath, crawlMap, loadingPages, notes, fixes = [] }) {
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
  const change = lastCheckChange(progress);
  const previousAt = progress.points?.at(-2)?.createdAt;
  const top = groupByProblem(fixes)
    .map((group) => {
      const best = [...group.items].sort((a, b) => (Number(b.scoreGain) || 0) - (Number(a.scoreGain) || 0))[0];
      return { ...best, title: group.key, priority: Math.min(...group.items.map((item) => item.priority || 99)) };
    })
    .sort((a, b) => (Number(b.scoreGain) || 0) - (Number(a.scoreGain) || 0) || a.priority - b.priority)
    .slice(0, 3);
  const footer = [`Checked ${shortDate(progress.points?.at(-1)?.createdAt)}`].join(", ");
  return (
    <div className="nl-site-overview">
      <Columns
        main={
          <Panel>
            <Card>
              <div className="nl-figures">
                <Figure
                  bad={change != null && change < 0}
                  change={change == null ? "" : signed(change)}
                  label="Score"
                  note={
                    change == null ? "first check" : previousAt ? `since ${shortDate(previousAt)}` : "since last check"
                  }
                  value={progress.scoreNow}
                />
                <Figure label="To fix" value={toFixOf(progress).toLocaleString("en-GB")} />
                {pages > 0 && <Figure label="Pages" value={pages.toLocaleString("en-GB")} />}
              </div>
              {points.length > 1 ? (
                <ScoreChart height={180} label="Score at each check" points={points} scale />
              ) : (
                <EmptyState minHeight={180} text="The trend starts with the second check." title="One check so far" />
              )}
            </Card>
          </Panel>
        }
        side={
          <Card fill title="Fix next">
            {top.length ? (
              <ol className="nl-home-fixes">
                {top.map((fix, index) => (
                  <li key={`${fix.title}-${index}`}>
                    <Link className="nl-home-fix" to={latestPath || "/beta/reports"}>
                      <span className={`nl-home-sev nl-home-sev-${fix.severity || "notice"}`} aria-hidden="true" />
                      <span>
                        <strong>{fix.title}</strong>
                        {fix.estimatedEffort && <span className="nl-caption">{fix.estimatedEffort}</span>}
                      </span>
                      {Number(fix.scoreGain) > 0 && (
                        <span className="nl-home-gain">
                          +{fix.scoreGain}
                          <span className="nl-visually-hidden"> points</span>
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
              {latestPath ? <Link to={latestPath}>Open the report</Link> : null}
              {latestPath ? " · " : ""}
              {footer}
            </p>
          </Card>
        }
      />
      {loadingPages ? <LoadingState label="Loading every page" rows={4} /> : crawlMap}
    </div>
  );
}
