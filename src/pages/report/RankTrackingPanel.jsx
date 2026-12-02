import { KeywordRankRow } from "./ImportedDataPanels.jsx";

function place(position) {
  return position ? `#${position}` : "not in top 10";
}

export default function RankTrackingPanel({ tracking }) {
  const { summary } = tracking;
  const rows = [...tracking.keywords].sort(
    (a, b) => (a.position || 99) - (b.position || 99) || (a.difficulty ?? 101) - (b.difficulty ?? 101)
  );
  return (
    <section className="keyword-rank-panel" aria-labelledby="rank-tracking-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google rankings · {tracking.market}</p>
        <h2 id="rank-tracking-title">Where {tracking.domain} ranks on Google</h2>
        <p>
          Top 10 for {summary.top10} of {summary.tracked} keywords, top 3 for {summary.top3}.
          {summary.averageDifficulty !== null && ` Average difficulty ${summary.averageDifficulty}/100.`} Checked{" "}
          {new Date(tracking.checkedAt).toLocaleDateString()}; weekly with monitoring.
        </p>
      </div>
      <div className="keyword-rank-grid">
        {rows.slice(0, 20).map((row) => {
          const rivals = Object.entries(row.competitors || {})
            .filter(([, position]) => position && (!row.position || position < row.position))
            .map(([domain, position]) => `${domain} #${position}`);
          return (
            <KeywordRankRow
              key={row.keyword}
              label={row.difficulty === null ? "Difficulty unknown" : `Difficulty ${row.difficulty}/100`}
              title={row.keyword}
              detail={`You: ${place(row.position)}`}
              proof={
                rivals.length ? `Ahead of you: ${rivals.join(", ")}.` : `Top result: ${row.top[0]?.domain || "none"}.`
              }
              tone={row.position && row.position <= 10 ? "is-live" : "is-lost"}
            />
          );
        })}
      </div>
    </section>
  );
}
