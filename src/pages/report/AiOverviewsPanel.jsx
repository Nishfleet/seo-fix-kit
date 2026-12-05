import DataAge from "../../components/DataAge.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";

export default function AiOverviewsPanel({ tracking }) {
  const summary = tracking.aiOverviews;
  const rows = tracking.keywords
    .filter((row) => row.aiOverview?.shown)
    .sort((a, b) => Number(a.aiOverview.cited) - Number(b.aiOverview.cited));
  return (
    <section className="keyword-rank-panel" aria-labelledby="ai-overviews-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google AI Overviews · {tracking.market}</p>
        <h2 id="ai-overviews-title">Does Google's AI Overview cite {tracking.domain}?</h2>
        <p>
          Google showed an AI Overview for {summary.shown} of {summary.checked} keywords and cited you in{" "}
          {summary.cited}.
          {summary.rivals.length > 0 &&
            ` Competitors cited: ${summary.rivals.map((rival) => `${rival.domain} (${rival.count})`).join(", ")}.`}
        </p>
        {summary.topSources.length > 0 && (
          <p className="quiet-note">
            Sources Google cites most for these searches:{" "}
            {summary.topSources.map((source) => `${source.domain} (${source.count})`).join(", ")}. Pages it cites answer
            the question in the first lines, with clear headings and facts it can quote.
          </p>
        )}
      </div>
      <DataAge
        sources={[
          {
            label: "Oldest Google result",
            at:
              tracking.keywords
                .map((row) => row.checkedAt)
                .filter(Boolean)
                .sort()[0] || tracking.checkedAt
          }
        ]}
      />
      <div className="keyword-rank-grid">
        {rows.slice(0, 20).map((row) => (
          <KeywordRankRow
            key={row.keyword}
            label={row.aiOverview.cited ? `Cited, source #${row.aiOverview.citedRank}` : "Not cited"}
            title={row.keyword}
            detail={`Google rank: ${row.position ? `#${row.position}` : "not in top 10"}`}
            proof={
              row.aiOverview.cited
                ? `Cited page: ${row.aiOverview.citedUrl}`
                : `Cited instead: ${row.aiOverview.sources.slice(0, 4).join(", ") || "no links shown"}.`
            }
            tone={row.aiOverview.cited ? "is-live" : "is-lost"}
          />
        ))}
      </div>
    </section>
  );
}
