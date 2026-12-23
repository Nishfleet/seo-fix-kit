import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { LoadError } from "../../components/AppStates.jsx";
import { SidePanel } from "../../components/SidePanel.jsx";
import { StaleNotice } from "../../components/look/RefreshStateNew.jsx";
import { useRefreshing } from "../../lib/use-refreshing.js";
import { Card, Columns, Figure, LoadingState, Panel, SectionHead, Segmented } from "../../components/look/Look.jsx";
import { ScoreChart } from "../../components/look/ScoreChart.jsx";
import { SiteRows } from "../../components/look/SiteRows.jsx";
import { CrawlBandRows } from "../../components/look/CrawlBand.jsx";
import { bandFromCounts, sitePagesPerSquare } from "../../lib/crawl-band.js";
import { shortDate } from "../../lib/look-date.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchAccountSummary } from "../../lib/requests.js";
import {
  checkCount,
  fallingSites,
  fixNextFrom,
  homeTitle,
  nextCheckLine,
  periodPhrase,
  scoreSeries,
  sinceLastCheck,
  toFixOf,
  weeklyAverage
} from "../../lib/home-summary.js";
import { issuePatternKey } from "../../../shared/fix-patterns.js";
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

const changeTitle = (entry) => (typeof entry === "string" ? entry : entry?.title || entry?.label || "");
const changeHref = (site) => site.reportPath || `/beta/sites/${encodeURIComponent(site.host)}`;

/** @param {any[]} progress */
function groupedChanges(progress) {
  const groups = new Map();
  let broke = 0;
  let fixed = 0;
  for (const site of progress) {
    const changes = site.changes;
    if (!changes) continue;
    const grouped = [...(changes.broke || []), ...(changes.fixed || [])].some((entry) => entry?.pages != null);
    const seen = { new: new Set(), fixed: new Set() };
    for (const [kind, list] of /** @type {const} */ ([
      ["new", changes.broke || []],
      ["fixed", changes.fixed || []]
    ])) {
      for (const entry of list) {
        const title = issuePatternKey(changeTitle(entry));
        if (!changeTitle(entry)) continue;
        seen[kind].add(title);
        const key = `${kind}:${title}`;
        const group = groups.get(key) || { kind, title, pages: 0, sites: [] };
        group.pages += Number(entry?.pages) || 1;
        if (!group.sites.includes(site)) group.sites.push(site);
        groups.set(key, group);
      }
    }
    broke += grouped ? Number(changes.brokeCount ?? seen.new.size) || 0 : seen.new.size;
    fixed += grouped ? Number(changes.fixedCount ?? seen.fixed.size) || 0 : seen.fixed.size;
  }
  return { broke, fixed, items: [...groups.values()] };
}

/** @param {{ progress: any[], lastCheck: string }} props */
function SinceLastCheck({ progress, lastCheck }) {
  const known = progress.some((site) => site.changes);
  const grouped = known ? groupedChanges(progress) : null;
  if (grouped && (grouped.broke || grouped.fixed)) {
    const { broke, fixed, items } = grouped;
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
              <li key={`${item.kind}-${item.title}-${index}`}>
                <a href={item.sites.length > 1 ? "/beta/reports" : changeHref(item.sites[0])}>
                  <span className={`nl-home-tag${item.kind === "new" ? " nl-bad" : ""}`}>
                    {item.kind === "new" ? "New" : "Fixed"}
                  </span>
                  <span className="nl-home-change-title">{item.title}</span>
                  <span className="nl-caption">
                    {[
                      item.pages > 1 ? count(item.pages, "page") : "",
                      item.sites.length > 1 ? count(item.sites.length, "site") : item.sites[0].host
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </a>
              </li>
            ))}
            {more > 0 && (
              <li>
                <a className="nl-home-more" href="/beta/reports">
                  {`${more.toLocaleString("en-GB")} more`}
                </a>
              </li>
            )}
          </ul>
        )}
      </>
    );
  }
  const changes = sinceLastCheck(progress).filter((change) => change.score !== 0 || (!known && change.problems !== 0));
  if (!changes.length) return <p className="nl-caption">{`Nothing changed at the last check on ${lastCheck}.`}</p>;
  const fixedTotal = known ? 0 : changes.reduce((sum, change) => sum + Math.max(0, -change.problems), 0);
  const newTotal = known ? 0 : changes.reduce((sum, change) => sum + Math.max(0, change.problems), 0);
  const fell = changes.filter((change) => change.score < 0).length;
  const rose = changes.filter((change) => change.score > 0).length;
  const shown = progress.length > 1 ? changes.slice(0, 4) : [];
  return (
    <>
      <p className="nl-home-tally">
        {[
          fixedTotal ? `${fixedTotal.toLocaleString("en-GB")} fixed` : "",
          newTotal ? `${newTotal.toLocaleString("en-GB")} new` : ""
        ]
          .filter(Boolean)
          .join(", ") ||
          [fell ? `${count(fell, "site")} fell` : "", rose ? `${count(rose, "site")} rose` : ""]
            .filter(Boolean)
            .join(", ")}
      </p>
      {shown.length > 0 && (
        <ul className="nl-home-changes">
          {shown.map((change) => {
            const site = progress.find((entry) => entry.host === change.host);
            return (
              <li key={change.host}>
                <a href={site?.reportPath || `/beta/sites/${encodeURIComponent(change.host)}`}>
                  <span className={`nl-home-tag${change.score < 0 ? " nl-bad" : ""}`}>{signed(change.score)}</span>
                  <span className="nl-home-change-title nl-host-cell" title={change.host}>
                    {change.host}
                  </span>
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
          {changes.length > shown.length && (
            <li>
              <a className="nl-home-more" href="/beta/sites">
                {`${(changes.length - shown.length).toLocaleString("en-GB")} more`}
              </a>
            </li>
          )}
        </ul>
      )}
    </>
  );
}

const EXAMPLE = [{ host: "sample-store.example", pages: 1248, critical: 72, warning: 160, score: 71, toFix: 34 }];

function ExampleMap() {
  const per = sitePagesPerSquare(1248);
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
          name: `Example: ${site.host}, ${site.pages} pages, ${site.critical} with critical problems`,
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

const percent = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}%`;

/** @param {{ glance?: { ai?: { named: number, answers: number, namedBefore: number | null, answersBefore: number | null } | null, clicks?: { clicks: number, clicksBefore: number | null, days: number, through: string, host?: string } | null } | null }} props */
function Glance({ glance }) {
  const ai = glance?.ai;
  const clicks = glance?.clicks;
  if (!ai && !clicks) return null;
  const clickChange =
    clicks && clicks.clicksBefore
      ? Math.round(((clicks.clicks - clicks.clicksBefore) / clicks.clicksBefore) * 100)
      : null;
  return (
    <Panel className="nl-home-panel">
      <Card className="nl-home-glance">
        {ai && (
          <a className="nl-home-glance-item" href="/beta/ai-visibility">
            <Figure
              label="AI visibility"
              note={
                ai.answersBefore
                  ? `answers named you, ${ai.namedBefore} of ${ai.answersBefore} at the check before`
                  : "answers named you"
              }
              value={`${ai.named} of ${ai.answers}`}
            />
          </a>
        )}
        {clicks && (
          <a
            className="nl-home-glance-item"
            href={clicks.host ? `/beta/sites/${encodeURIComponent(clicks.host)}#connections` : "/beta/sites"}
          >
            <Figure
              bad={clickChange != null && clickChange < 0}
              change={clickChange == null ? "" : percent(clickChange)}
              label="Google clicks"
              note={`last ${clicks.days} days, to ${shortDate(clicks.through)}`}
              value={clicks.clicks.toLocaleString("en-GB")}
            />
          </a>
        )}
      </Card>
    </Panel>
  );
}

const NO_RANK = 99;
const TREND_CHECKS = 3;
const MONTH_MS = 28 * 86_400_000;

/** @param {Array<{ item: any, count: number, hosts: string[], rank?: number }>} fixes */
function byProblem(fixes) {
  const groups = new Map();
  for (const fix of fixes) {
    const key = fix.item.title ? issuePatternKey(fix.item.title) : fix.item.nextActionLabel || fix.item.id;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...fix, hosts: [...fix.hosts], rank: fix.rank ?? NO_RANK });
      continue;
    }
    group.count += fix.count;
    group.rank = Math.min(group.rank, fix.rank ?? NO_RANK);
    for (const host of fix.hosts) if (!group.hosts.includes(host)) group.hosts.push(host);
    if ((Number(fix.item.points) || 0) > (Number(group.item.points) || 0)) group.item = fix.item;
  }
  return [...groups.values()];
}

function fixHref(item, hosts, fallback) {
  if (hosts.length > 1) return "/beta/reports";
  if (!item.reportPath) return fallback || "/beta";
  return item.issueId ? `${item.reportPath}?problem=${encodeURIComponent(item.issueId)}` : item.reportPath;
}

/** @param {{
 *   accountData: any, auditPanel: import("react").ReactNode, status: string, message: string, onRetry: () => void,
 *   showAudit: boolean, onOpenAudit: (event?: any) => void, onCloseAudit: () => void, auditRef: any,
 *   fixes: Array<{ item: any, count: number, hosts: string[] }>, fixesHref: string,
 *   footer: import("react").ReactNode, auditRun?: { status: string, host?: string },
 *   notice?: import("react").ReactNode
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
  footer,
  notice = null,
  auditRun
}) {
  const [range, setRange] = useState("12");
  const loaded = Boolean(accountData);
  const hasReports = (accountData?.recentReports || []).length > 0;
  const progress = useMemo(() => accountData?.progress || [], [accountData]);
  const weeks = Number(range);
  const [now] = useState(() => Date.now());
  const checks = checkCount(progress);
  const longerThanMonth = progress.some((site) =>
    (site.points || []).some((point) => now - Date.parse(point.createdAt) > MONTH_MS)
  );
  const account = useQuery({ queryKey: queryKeys.account, queryFn: fetchAccountSummary, enabled: loaded });
  const refreshing = useRefreshing(account.isFetching && loaded);
  const series = useMemo(() => scoreSeries(progress, { weeks, now }), [progress, weeks, now]);
  const before = useMemo(() => weeklyAverage(progress, { weeks, now, offsetWeeks: weeks }), [progress, weeks, now]);
  const changes = useMemo(() => sinceLastCheck(progress), [progress]);
  const fixList = useMemo(() => fixNextFrom(progress, fixes), [progress, fixes]);
  const latest = series.at(-1)?.value ?? null;
  const first = series.length > 1 ? series[0].value : null;
  const problems = progress.reduce((sum, site) => sum + toFixOf(site), 0);
  const changesKnown = progress.some((site) => site.changes);
  const grouped = useMemo(() => groupedChanges(progress), [progress]);
  const problemsChange = changesKnown
    ? grouped.broke - grouped.fixed
    : changes.reduce((sum, change) => sum + change.problems, 0);
  const pagesKnown = progress.some((site) => site.pageStates && Number(site.pagesNow) > 0);
  const pagesWithProblems = progress.reduce(
    (sum, site) =>
      sum +
      (Number(site.pageStates?.critical) || 0) +
      (Number(site.pageStates?.warning) || 0) +
      (Number(site.pageStates?.notice) || 0),
    0
  );
  const pagesTotal = progress.reduce((sum, site) => sum + (Number(site.pagesNow) || 0), 0);
  const lastCheck = shortDate(
    progress
      .map((site) => site.latestAt)
      .sort()
      .at(-1)
  );
  const period = periodPhrase(series, weeks, shortDate);
  const title =
    loaded && hasReports
      ? homeTitle({
          now: latest,
          before: first,
          checks,
          sites: progress.length,
          period,
          problems,
          falling: fallingSites(progress),
          reasonFor: (host) => {
            const worst = progress.find((site) => site.host === host)?.changes?.broke?.[0];
            if (!worst?.title) return "";
            const pages = Number(worst.pages) || 0;
            return `${issuePatternKey(worst.title)}${pages > 1 ? ` on ${count(pages, "page")}` : ""}.`;
          }
        })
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
        <div>
          <h1 className="nl-title nl-home-title">
            {title.lead}
            {title.rest && <span className="nl-title-rest"> {title.rest}</span>}
          </h1>
          {loaded && !hasReports && (
            <p className="nl-lede">Start with one audit. Fix what it finds, then rerun to confirm.</p>
          )}
        </div>
        <div className="nl-home-head-actions">
          <span aria-live="polite" className="nl-caption nl-refreshing">
            {refreshing ? "Updating…" : ""}
          </span>
          {loaded && hasReports && (
            <button className="app-button" onClick={onOpenAudit} type="button">
              Run an audit
            </button>
          )}
        </div>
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
      {status === "error" && !loaded && <LoadError message={message} onRetry={onRetry} />}
      {status === "error" && loaded && <StaleNotice at={account.dataUpdatedAt} onRetry={onRetry} />}
      {notice}

      {loaded && showAudit && hasReports && (
        <SidePanel className="nl-audit-sheet" onClose={onCloseAudit} title="New audit">
          <div id="new-audit" ref={auditRef}>
            {auditPanel}
          </div>
        </SidePanel>
      )}
      {loaded && showAudit && !hasReports && (
        <Panel className="nl-home-audit">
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
              <>
                <Panel className="nl-home-panel">
                  <Card className="nl-home-focal">
                    <div className="nl-home-focal-head">
                      <div className="nl-figures">
                        <Figure
                          bad={first != null && latest != null && latest < first}
                          change={first != null && latest != null ? signed(Math.round(latest - first)) : ""}
                          label={several ? "Average score" : "Score"}
                          note={first != null ? period : ""}
                          value={latest == null ? "—" : Math.round(latest)}
                        />
                        <Figure
                          bad={problemsChange > 0}
                          change={changesKnown || changes.length ? signed(problemsChange) : ""}
                          label="To fix"
                          note={changesKnown || changes.length ? "since the last check" : "problems"}
                          value={problems.toLocaleString("en-GB")}
                        />
                        {pagesKnown && (
                          <Figure
                            label="Problem pages"
                            note={`of ${pagesTotal.toLocaleString("en-GB")} pages`}
                            value={pagesWithProblems.toLocaleString("en-GB")}
                          />
                        )}
                      </div>
                      {points.length >= TREND_CHECKS && longerThanMonth && (
                        <Segmented label="Range" onChange={setRange} options={RANGES} value={range} />
                      )}
                    </div>
                    {points.length >= TREND_CHECKS ? (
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
                        {checks > 1
                          ? "Not enough checks for a trend yet. It starts at the third weekly check."
                          : nextCheck
                            ? `One check so far. The trend starts with the next check (${nextCheck.replace(/^Next check /, "")}).`
                            : "One check so far. Rerun the audit after a fix and the trend starts here."}
                      </p>
                    )}
                    <SiteRows sites={progress} />
                  </Card>
                </Panel>
                <Glance glance={accountData?.glance} />
              </>
            }
            side={
              <>
                {checks > 1 && (
                  <Card title="Since the last check">
                    <SinceLastCheck lastCheck={lastCheck} progress={progress} />
                  </Card>
                )}
                <Card action={fixesHref ? <a href={fixesHref}>All fixes</a> : null} fill title="Fix next">
                  {fixList.length ? (
                    <ol className="nl-home-fixes">
                      {byProblem(fixList)
                        .sort((a, b) => a.rank - b.rank || (Number(b.item.points) || 0) - (Number(a.item.points) || 0))
                        .slice(0, 5)
                        .map(({ item, hosts }) => (
                          <li key={item.id}>
                            <a className="nl-home-fix" href={fixHref(item, hosts, fixesHref)}>
                              <span
                                className={`nl-home-sev nl-home-sev-${item.severity || "notice"}`}
                                aria-hidden="true"
                              />
                              <span>
                                <strong>{item.title ? issuePatternKey(item.title) : item.nextActionLabel}</strong>
                                <span className="nl-caption">
                                  <span className="nl-host-cell" title={hosts.length > 1 ? undefined : item.targetHost}>
                                    {hosts.length > 1 ? `${hosts.length} sites` : item.targetHost || "Saved report"}
                                  </span>
                                  <span className="nl-visually-hidden">, {item.severity || "notice"}</span>
                                </span>
                              </span>
                              {Number(item.points) > 0 ? (
                                <span className="nl-home-gain">
                                  +{item.points}
                                  <span className="nl-visually-hidden"> points</span>
                                </span>
                              ) : (
                                <span className="nl-home-gain nl-zero">
                                  –<span className="nl-visually-hidden"> points not known yet</span>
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
              <SectionHead title="Pages worth the most points" />
              <p className="nl-caption nl-home-losers-note">
                {`Points the score gains once every problem on that page is fixed. Fix next counts one problem on every page that has it.`}
              </p>
              <div className="nl-table-wrap">
                <table className="nl-table">
                  <thead>
                    <tr>
                      <th scope="col">Page</th>
                      {losers.some((page) => page.problem) && (
                        <th className="nl-wide-only" scope="col" style={{ width: "34%" }}>
                          Worst problem
                        </th>
                      )}
                      <th className="nl-wide-only" scope="col" style={{ width: 220 }}>
                        Site
                      </th>
                      <th className="nl-num" scope="col" style={{ width: 120 }}>
                        Points back
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {losers.map((page) => (
                      <tr key={page.url}>
                        <td className="nl-home-url">
                          {pathOf(page.url)}
                          <small className="nl-home-loser-sub">
                            {[page.host, page.problem].filter(Boolean).join(" · ")}
                          </small>
                        </td>
                        {losers.some((entry) => entry.problem) && (
                          <td className="nl-wide-only">{page.problem || "—"}</td>
                        )}
                        <td className="nl-wide-only">{page.host}</td>
                        <td className="nl-num nl-home-gain-cell">
                          +{page.points}
                          <span className="nl-visually-hidden"> points</span>
                        </td>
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
