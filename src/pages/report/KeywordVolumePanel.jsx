import { calibrationSourceLabel, sourceAgreementLabel, sourceCheckLines } from "../../../shared/keyword-volume.js";
import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";

export default function KeywordVolumePanel({ volumes }) {
  const calibration = volumes.calibration || {};
  const { multiplier, low, high } = calibration;
  return (
    <section className="keyword-rank-panel" aria-labelledby="keyword-volume-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Search volume · {volumes.market}</p>
        <h2 id="keyword-volume-title">Monthly Google searches for your keywords</h2>
        <p>
          {volumes.note} Google-to-Bing ratio: {multiplier}x ({low}x-{high}x), from{" "}
          {calibrationSourceLabel(calibration)}.
        </p>
        {sourceCheckLines(volumes.sourceChecks).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
      <TableExport
        filename="keyword-volumes"
        label="keyword volumes"
        rows={[
          ["Keyword", "Monthly searches", "Low", "High", "Confidence", "Sources", "Peak month", "Lowest month"],
          ...(volumes.keywords || []).map((row) => [
            row.keyword,
            row.monthly,
            row.low,
            row.high,
            row.confidence,
            sourceAgreementLabel(row),
            row.seasonality?.peakMonth,
            row.seasonality?.lowMonth
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {(volumes.keywords || []).slice(0, 12).map((row) => (
          <KeywordRankRow
            key={`volume-${row.keyword}`}
            label={<>{row.confidence} confidence</>}
            title={row.keyword}
            detail={
              <>
                ~{formatCount(row.monthly)} a month ({formatCount(row.low)}-{formatCount(row.high)})
              </>
            }
            proof={
              <>
                {row.sources?.length > 1 && <>{sourceAgreementLabel(row)}. </>}
                {row.seasonality && (
                  <>
                    Peaks in {row.seasonality.peakMonth}, lowest in {row.seasonality.lowMonth}.
                  </>
                )}
              </>
            }
            tone="is-live"
          />
        ))}
      </div>
    </section>
  );
}
