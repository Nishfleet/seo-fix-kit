import DataAge from "../../components/DataAge.jsx";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import DataAllowanceMeter from "../../components/DataAllowanceMeter.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { forCount } from "../../../shared/for-count.js";

export default function AiOverviewsPanel({ tracking }) {
  const summary = tracking.aiOverviews || { shown: 0, checked: 0, cited: 0, rivals: [], topSources: [] };
  const aiMode = tracking.aiModes;
  const brandCard = tracking.brandCard;
  const modeRows = tracking.keywords.filter((row) => row.aiMode?.shown);
  const rows = tracking.keywords
    .filter((row) => row.aiOverview?.shown)
    .sort((a, b) => Number(a.aiOverview.cited) - Number(b.aiOverview.cited));
  return (
    <section className="keyword-rank-panel" aria-labelledby="ai-overviews-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google AI Overviews · {tracking.market}</p>
        <h2 id="ai-overviews-title">Does Google's AI Overview cite {tracking.domain}?</h2>
        <p>
          Google showed an AI Overview for {summary.shown} of {summary.checked}{" "}
          {forCount(summary.checked, "keyword", "keywords")} and cited you in {summary.cited}.
          {summary.rivals.length > 0 && (
            <> Competitors cited: {summary.rivals.map((rival) => `${rival.domain} (${rival.count})`).join(", ")}.</>
          )}
        </p>
        {summary.topSources.length > 0 && (
          <p className="quiet-note">
            Sources Google cites most for these searches:{" "}
            {summary.topSources.map((source) => `${source.domain} (${source.count})`).join(", ")}. Pages it cites answer
            the question in the first lines, with clear headings and facts it can quote.
          </p>
        )}
      </div>
      <DataAllowanceMeter />
      {aiMode?.checked > 0 && (
        <p>
          In Google's AI Mode, {tracking.domain} is cited for {aiMode.cited} of {aiMode.shown}{" "}
          {forCount(aiMode.shown, "keyword", "keywords")} checked
          {aiMode.rivals.length > 0 && (
            <>; competitors cited: {aiMode.rivals.map((rival) => `${rival.domain} (${rival.count})`).join(", ")}</>
          )}
          {aiMode.topSources.length > 0 && (
            <>
              . AI Mode cites most:{" "}
              {aiMode.topSources
                .slice(0, 5)
                .map((source) => `${source.domain} (${source.count})`)
                .join(", ")}
            </>
          )}
          .
        </p>
      )}
      {brandCard && (
        <p>
          {brandCard.owner === "you" ? (
            <>
              Searching "{brandCard.query}" in AI Mode shows your site card ({brandCard.domain}).
            </>
          ) : brandCard.owner === "rival" ? (
            <>
              Searching "{brandCard.query}" in AI Mode shows a competitor's site card ({brandCard.domain}) instead of
              yours.
            </>
          ) : brandCard.owner === "other" ? (
            <>
              Searching "{brandCard.query}" in AI Mode shows a site card for {brandCard.domain}, not you.
            </>
          ) : (
            <>
              Searching "{brandCard.query}" in AI Mode shows no site card. Clear Organization schema with your logo and
              sameAs links helps Google show one.
            </>
          )}
        </p>
      )}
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
      <TableExport
        filename={`${tracking.domain}-ai-overviews`}
        label="AI Overview citations"
        rows={[
          [
            "Keyword",
            "Google rank",
            "AI Overview",
            "Cited",
            "Cited rank",
            "Cited page",
            "Sources cited",
            "AI Mode",
            "AI Mode cited page"
          ],
          ...tracking.keywords.map((row) => [
            row.keyword,
            row.position,
            row.aiOverview?.shown ? "Shown" : "None",
            row.aiOverview?.shown ? (row.aiOverview.cited ? "Yes" : "No") : "",
            row.aiOverview?.citedRank,
            row.aiOverview?.citedUrl,
            (row.aiOverview?.sources || []).join(" "),
            row.aiMode?.shown ? (row.aiMode.cited ? "Cited" : "Not cited") : "",
            row.aiMode?.citedUrl
          ])
        ]}
      />
      <div className="keyword-rank-grid">
        {rows.slice(0, 20).map((row) => (
          <KeywordRankRow
            key={row.keyword}
            label={row.aiOverview.cited ? <>Cited, source #{row.aiOverview.citedRank}</> : "Not cited"}
            title={row.keyword}
            detail={<>Google rank: {row.position ? <>#{row.position}</> : "not in top 10"}</>}
            proof={
              row.aiOverview.cited ? (
                <>Cited page: {row.aiOverview.citedUrl}</>
              ) : (
                <>Cited instead: {row.aiOverview.sources.slice(0, 4).join(", ") || "no links shown"}.</>
              )
            }
            tone={row.aiOverview.cited ? "is-live" : "is-lost"}
          />
        ))}
      </div>
      {modeRows.length > 0 && (
        <details>
          <summary>AI Mode answers, keyword by keyword</summary>
          <div className="keyword-rank-grid">
            {modeRows.slice(0, 20).map((row) => (
              <KeywordRankRow
                key={`mode-${row.keyword}`}
                label={row.aiMode.cited ? <>AI Mode cites you, source #{row.aiMode.citedRank}</> : "AI Mode: not cited"}
                title={row.keyword}
                detail={
                  <>AI Overview: {row.aiOverview?.shown ? (row.aiOverview.cited ? "cited" : "not cited") : "none"}</>
                }
                proof={
                  row.aiMode.cited ? (
                    <>Cited page: {row.aiMode.citedUrl}</>
                  ) : (
                    <>Cited instead: {row.aiMode.sources.slice(0, 4).join(", ") || "no links shown"}.</>
                  )
                }
                tone={row.aiMode.cited ? "is-live" : "is-lost"}
              />
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
