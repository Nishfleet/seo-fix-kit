import "./rank-tracking.css";
import { useQuery } from "@tanstack/react-query";
import { RANK_RANGES, positionChange, rangeComparison } from "../../../shared/rank-history.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import RankDevices from "./RankDevices.jsx";
import TrackedKeywords from "./TrackedKeywords.jsx";
import EngineRankings from "./EngineRankings.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import RankImport from "./RankImport.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { rankTrend, trendWithin } from "../../../shared/rank-trend.js";
import RankTrendChart from "./RankTrendChart.jsx";
import { formatDay } from "../../lib/format.js";
import { newLookOn } from "../../lib/new-look.js";
import { shortDate } from "../../lib/look-date.js";
import { serpInsightsQuery } from "./report-view-queries.js";
import { forCount } from "../../../shared/for-count.js";
import { useViewFilter } from "../../lib/use-view-filter.js";

export function RankSpark({ history, keyword }) {
  if (!history || history.length < 2) return null;
  const width = 96;
  const height = 28;
  const worst = Math.max(10, ...history.map(([, position]) => position || 0));
  const floor = worst + 2;
  const xy = history.map(([, position], index) => [
    2 + (index * (width - 4)) / (history.length - 1),
    2 + (height - 4) * ((Math.min(position || floor, floor) - 1) / (floor - 1))
  ]);
  const [lastX, lastY] = xy[xy.length - 1];
  const first = history[0];
  const last = history[history.length - 1];
  const label = (position) => (position ? `#${position}` : "not ranked");
  return (
    <svg
      aria-label={`${keyword}: ${label(first[1])} on ${first[0]}, ${label(last[1])} on ${last[0]}`}
      className="rank-spark"
      height={height}
      role="img"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <title>{history.map(([day, position]) => `${day}: ${label(position)}`).join("\n")}</title>
      <polyline fill="none" points={xy.map(([x, y]) => `${x},${y}`).join(" ")} />
      <circle cx={lastX} cy={lastY} r="3" />
    </svg>
  );
}

export function ChangeBadge({ change }) {
  if (change === null || change === 0) return null;
  if (change === "new") return <span className="progress-change good">New</span>;
  if (change === "lost") return <span className="progress-change bad">Dropped out</span>;
  return (
    <span className={`progress-change ${change > 0 ? "good" : "bad"}`}>
      {change > 0 ? "▲" : "▼"} {Math.abs(change)}
    </span>
  );
}

function PeriodStat({ label, now, before, betterWhen = "up" }) {
  const delta = now !== null && now !== undefined && before !== null && before !== undefined ? now - before : null;
  const good = delta !== null && (betterWhen === "down" ? delta < 0 : delta > 0);
  return (
    <div className="rank-period-stat">
      <span>{label}</span>
      <strong>{now ?? "–"}</strong>
      {delta !== null && delta !== 0 && (
        <small className={`progress-change ${good ? "good" : "bad"}`}>
          {delta > 0 ? "▲" : "▼"} {Math.abs(Math.round(delta * 10) / 10)} vs previous
        </small>
      )}
    </div>
  );
}

export default function RankTrackingPanel({ tracking, reportId = "" }) {
  const { summary } = tracking;
  const [dayCount, setDays] = useViewFilter(
    "rank-days",
    "30",
    RANK_RANGES.map((range) => String(range.days))
  );
  const days = Number(dayCount);
  const [group, setGroup] = useViewFilter("rank-group", "");
  const serp = useQuery({ ...serpInsightsQuery(reportId), enabled: Boolean(reportId) });
  const rows = [...tracking.keywords].sort(
    (a, b) => (a.position || 99) - (b.position || 99) || (a.difficulty ?? 101) - (b.difficulty ?? 101)
  );
  const liveTags = new Map(
    (serp.data?.tags || []).map((row) => [
      String(row.keyword).toLowerCase(),
      [...(row.tags || []), ...(row.autoTags || [])]
    ])
  );
  const tagsOf = (row) => liveTags.get(row.keyword.toLowerCase()) || row.tags || [];
  const groups = [...new Set(rows.flatMap(tagsOf))].sort((a, b) => a.localeCompare(b));
  const chosen = groups.includes(group) ? group : "";
  const inGroup = chosen ? rows.filter((row) => tagsOf(row).includes(chosen)) : rows;
  const hasHistory = rows.some((row) => (row.history || []).length > 1);
  const checkedAt = Date.parse(tracking.checkedAt) || 0;
  const comparison = hasHistory && checkedAt ? rangeComparison(inGroup, days, checkedAt) : null;
  const trend = comparison ? trendWithin(rankTrend(inGroup), days, checkedAt) : [];
  return (
    <section className="keyword-rank-panel" aria-labelledby="rank-tracking-title">
      <div className="section-heading">
        <p className="beta-eyebrow">
          Google rankings · {tracking.market}
          {tracking.device === "mobile" ? " · mobile" : tracking.devices === "both" ? " · desktop and mobile" : ""}
        </p>
        <h2 id="rank-tracking-title">
          Where {tracking.domain} ranks on Google <HelpLink article="rank-tracking" label="Rank tracking" />
        </h2>
        <p>
          Top 10 for {summary.top10} of {summary.tracked} {forCount(summary.tracked, "keyword", "keywords")}, top 3 for{" "}
          {summary.top3}.
          {summary.averageDifficulty !== null && <> Average difficulty {summary.averageDifficulty}/100.</>} Checked{" "}
          {newLookOn() ? shortDate(tracking.checkedAt) : formatDay(tracking.checkedAt)}; weekly with monitoring.
          {tracking.mobileSummary && (
            <>
              {" "}
              On mobile: top 10 for {tracking.mobileSummary.top10} of {tracking.mobileSummary.tracked}, top 3 for{" "}
              {tracking.mobileSummary.top3}.
            </>
          )}
        </p>
      </div>
      {reportId && <RankDevices current={tracking.devices} reportId={reportId} />}
      <DataAllowanceMeter />
      {hasHistory && checkedAt > 0 && (comparison?.current || chosen) && (
        <div className="rank-period">
          <div className="severity-filter" role="group" aria-label="Ranking period">
            {RANK_RANGES.map((range) => (
              <button
                aria-pressed={days === range.days}
                data-tone="all"
                key={range.days}
                onClick={() => setDays(String(range.days))}
                type="button"
              >
                {range.label}
              </button>
            ))}
          </div>
          {groups.length > 0 && (
            <label className="rank-market rank-group">
              Keyword group
              <select onChange={(event) => setGroup(event.target.value)} value={chosen}>
                <option value="">All keywords</option>
                {groups.map((name) => (
                  <option key={name} value={name}>
                    {name} ({rows.filter((row) => tagsOf(row).includes(name)).length})
                  </option>
                ))}
              </select>
            </label>
          )}
          <RankTrendChart points={trend} site={tracking.domain} />
          <div className="rank-period-stats">
            <PeriodStat
              betterWhen="down"
              before={comparison.previous?.average}
              label="Average position"
              now={comparison.current?.average}
            />
            <PeriodStat before={comparison.previous?.top10} label="In the top 10" now={comparison.current?.top10} />
            <PeriodStat before={comparison.previous?.top3} label="In the top 3" now={comparison.current?.top3} />
          </div>
          {!comparison.previous && (
            <p className="field-note">The comparison starts once there are checks from before this period.</p>
          )}
        </div>
      )}
      <TableExport
        filename={`${tracking.domain}-rankings`}
        label="rankings"
        rows={[
          ["Keyword", "Position", "Previous position", "Difficulty", "Top result", "Competitors"],
          ...rows.map((row) => [
            row.keyword,
            row.position,
            row.previousPosition,
            row.difficulty,
            row.top?.[0]?.domain,
            Object.entries(row.competitors || {})
              .map(([domain, position]) => `${domain} ${position ? `#${position}` : "not in top 10"}`)
              .join("; ")
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {rows.slice(0, 20).map((row) => {
          const rivals = Object.entries(row.competitors || {})
            .filter(([, position]) => position && (!row.position || position < row.position))
            .map(([domain, position]) => `${domain} #${position}`);
          return (
            <div className="rank-row-wrap" key={row.keyword}>
              <KeywordRankRow
                label={row.difficulty === null ? "Difficulty unknown" : <>Difficulty {row.difficulty}/100</>}
                title={row.keyword}
                detail={
                  <>
                    You: {row.position ? <>#{row.position}</> : "not in top 10"}
                    {row.mobile ? (
                      <> on desktop, {row.mobile.position ? `#${row.mobile.position}` : "not in top 10"} on mobile</>
                    ) : (
                      ""
                    )}
                  </>
                }
                proof={
                  rivals.length ? (
                    <>Ahead of you: {rivals.join(", ")}.</>
                  ) : (
                    <>Top result: {row.top[0]?.domain || "none"}.</>
                  )
                }
                tone={row.position && row.position <= 10 ? "is-live" : "is-lost"}
              />
              {row.history?.length > 1 && (
                <div className="rank-row-trend">
                  <ChangeBadge change={positionChange(row.position, row.previousPosition ?? null)} />
                  <RankSpark history={row.history} keyword={row.keyword} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      <EngineRankings domain={tracking.domain} engines={tracking.engines} queued={tracking.depth?.engineQueued || 0} />
      {reportId && <TrackedKeywords reportId={reportId} />}
      {reportId && <RankImport reportId={reportId} />}
    </section>
  );
}
