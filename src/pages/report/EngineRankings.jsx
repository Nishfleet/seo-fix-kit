import { positionChange } from "../../../shared/rank-history.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { ChangeBadge } from "./RankTrackingPanel.jsx";
import { formatDay } from "../../lib/format.js";
import { forCount } from "../../../shared/for-count.js";

const where = (position) => (position ? `#${position}` : "not in top 10");

export default function EngineRankings({ engines, domain, queued = 0 }) {
  if (!engines?.length) return null;
  return (
    <div className="engine-rankings">
      {engines.map(({ engine, key, label, summary, rows }) => (
        <div className="engine-rankings-block" key={key || engine}>
          <h3>{label}</h3>
          <p className="field-note">
            {rows.length
              ? forCount(
                  summary.tracked,
                  `Top 10 for ${summary.top10} of 1 keyword, top 3 for ${summary.top3}.`,
                  `Top 10 for ${summary.top10} of ${summary.tracked} keywords, top 3 for ${summary.top3}.`
                )
              : `No ${label} results yet.`}
            {summary.waiting > 0 &&
              ` ${summary.waiting} ${summary.waiting === 1 ? "keyword is" : "keywords are"} waiting on ${label}${queued ? " and should show within an hour" : ""}.`}
          </p>
          {rows.length > 0 && (
            <>
              <TableExport
                filename={`${domain}-${key || engine}-rankings`}
                label={`${label} rankings`}
                rows={[
                  ["Keyword", "Position", "Previous position", "URL", "Checked"],
                  ...rows.map((row) => [row.keyword, row.position, row.previousPosition, row.url, row.checkedAt])
                ]}
              />
              <div className="keyword-rank-grid">
                {rows.slice(0, 20).map((row) => (
                  <div className="rank-row-wrap" key={row.keyword}>
                    <KeywordRankRow
                      label={formatDay(row.checkedAt)}
                      title={row.keyword}
                      detail={<>You: {where(row.position)}</>}
                      proof={row.url ? <>Ranking page: {row.url}</> : <>No page of yours in the top 10.</>}
                      tone={row.position ? "is-live" : "is-lost"}
                    />
                    {row.previousPosition !== null && (
                      <div className="rank-row-trend">
                        <ChangeBadge change={positionChange(row.position, row.previousPosition)} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      ))}
    </div>
  );
}
