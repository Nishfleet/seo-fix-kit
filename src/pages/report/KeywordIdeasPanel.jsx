import { formatCount } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";
import { TableExport } from "../../components/TableExport.jsx";
import { forCount } from "../../../shared/for-count.js";

export default function KeywordIdeasPanel({ ideas }) {
  return (
    <section className="keyword-rank-panel" aria-labelledby="keyword-ideas-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Keyword ideas · {ideas.market}</p>
        <h2 id="keyword-ideas-title">Keywords you don't target yet</h2>
        <p>
          From {ideas.source}, seeded with your site
          {ideas.seeds.length ? <> and {ideas.seeds.slice(0, 3).join(", ")}</> : ""}. Busiest first; low competition is
          the quickest win.
        </p>
      </div>
      <TableExport
        filename="keyword-ideas"
        label="keyword ideas"
        rows={[
          ["Keyword", "Monthly searches", "Competition", "Top of page bid"],
          ...ideas.ideas.map((idea) => [idea.keyword, idea.monthly, idea.competition, idea.topOfPageBid])
        ]}
      />
      <div className="keyword-rank-grid">
        {ideas.ideas.slice(0, 24).map((idea) => (
          <KeywordRankRow
            key={idea.keyword}
            label={<>{idea.competition} competition</>}
            title={idea.keyword}
            detail={
              <>
                ~{formatCount(idea.monthly)} Google {forCount(idea.monthly, "search", "searches")} a month
              </>
            }
            proof={idea.topOfPageBid ? <>Advertisers bid up to ${idea.topOfPageBid} a click.</> : ""}
            tone={idea.competition === "low" ? "is-live" : "is-lost"}
          />
        ))}
      </div>
    </section>
  );
}
