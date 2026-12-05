import { Metric } from "../../components/Metric.jsx";
import { formatCount, formatPercent, formatPosition } from "../../lib/format.js";
import { KeywordRankRow } from "./ImportedDataPanels.jsx";

function safePath(url) {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
}

export default function SearchOpportunitiesPanel({ opportunities: report }) {
  const index = report.index || { inspected: 0, notIndexed: [] };
  const missed = (report.ctrLeaks || []).reduce((sum, leak) => sum + (leak.missedClicks || 0), 0);
  return (
    <section className="keyword-rank-panel" aria-labelledby="search-opportunities-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Search Console opportunities</p>
        <h2 id="search-opportunities-title">Where your next clicks are hiding</h2>
        <p>
          From your own Search Console data
          {report.range ? ` (${report.range.startDate} to ${report.range.endDate})` : ""}. Searches containing your
          brand name are left out of click-rate and striking-distance checks.
        </p>
      </div>
      <div className="keyword-rank-metrics" aria-label="Search opportunity summary">
        <Metric label="Striking-distance pages" value={formatCount(report.strikingDistance?.length || 0)} />
        <Metric label="Clicks missed to low CTR" value={formatCount(missed)} tone={missed ? "bad" : undefined} />
        <Metric label="Split searches" value={formatCount(report.cannibalization?.length || 0)} />
        <Metric label="Breakout searches" value={formatCount(report.breakouts?.length || 0)} />
        <Metric label="Comparison searches" value={formatCount(report.comparisons?.length || 0)} />
        <Metric label="Unanswered questions" value={formatCount(report.questions?.length || 0)} />
        {index.inspected > 0 && (
          <Metric
            label="Pages with index problems"
            value={`${formatCount(index.notIndexed.length)} of ${formatCount(index.inspected)}`}
            tone={index.notIndexed.length ? "bad" : "good"}
          />
        )}
      </div>
      <div className="keyword-rank-grid">
        {index.notIndexed.slice(0, 4).map((entry) => (
          <KeywordRankRow
            key={`index-${entry.url}`}
            label="Not indexed"
            title={safePath(entry.url)}
            detail={entry.coverageState || entry.verdict}
            proof={entry.problems.join("; ") || "Google has not indexed this page."}
          />
        ))}
        {(report.vanishedPages || []).slice(0, 3).map((page) => (
          <KeywordRankRow
            key={`vanished-${page.url}`}
            label="Vanished"
            title={safePath(page.url)}
            detail={`${formatCount(page.previousImpressions)} impressions before, none now`}
            proof="This page stopped showing in Google search in the last 28 days."
          />
        ))}
        {(report.sitemaps || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`sitemap-${item.path}-${item.problem}`}
            label="Sitemap"
            title={item.path ? safePath(item.path) : "Sitemaps"}
            detail={item.problem}
            proof="Reported by Search Console."
          />
        ))}
        {(report.ctrLeaks || []).slice(0, 4).map((leak) => (
          <KeywordRankRow
            key={`leak-${leak.query}-${leak.url}`}
            label="CTR leak"
            title={leak.query}
            detail={`${safePath(leak.url)} · ${formatPercent(leak.ctr)} at position ${formatPosition(leak.position)}, expected ${formatPercent(leak.expectedCtr)}`}
            proof={`About ${formatCount(leak.missedClicks)} clicks missed from ${formatCount(leak.impressions)} impressions.`}
          />
        ))}
        {(report.strikingDistance || []).slice(0, 4).map((page) => (
          <KeywordRankRow
            key={`striking-${page.url}`}
            label="Striking distance"
            title={safePath(page.url)}
            detail={`${formatCount(page.impressions)} impressions at positions 5 to 20`}
            proof={page.queries.map((query) => `“${query.query}” #${formatPosition(query.position)}`).join(", ")}
            tone="is-live"
          />
        ))}
        {(report.cannibalization || []).slice(0, 3).map((group) => (
          <KeywordRankRow
            key={`split-${group.query}`}
            label="Split search"
            title={group.query}
            detail={`${group.pages.length} pages at average position ${formatPosition(group.position)}`}
            proof={group.pages.map((page) => `${safePath(page.url)} ${formatPercent(page.share)}`).join(", ")}
          />
        ))}
        {(report.breakouts || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`breakout-${item.query}`}
            label={item.kind === "new" ? "New search" : "Tripled"}
            title={item.query}
            detail={`${formatCount(item.previousImpressions)} to ${formatCount(item.impressions)} impressions`}
            proof={`Lands on ${safePath(item.url)}.`}
            tone="is-live"
          />
        ))}
        {(report.fanOut || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`fanout-${item.query}`}
            label="Long question"
            title={item.query}
            detail={`${formatCount(item.impressions)} impressions`}
            proof={`Lands on ${safePath(item.url)}.`}
            tone="is-live"
          />
        ))}
        {(report.comparisons || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`compare-${item.query}`}
            label={item.action === "create" ? "Needs a comparison page" : "Comparison"}
            title={item.query}
            detail={`${formatCount(item.impressions)} impressions at position ${formatPosition(item.position)}, ${formatPercent(item.ctr)} clicked`}
            proof={
              item.action === "create"
                ? `A general page ranks (${safePath(item.url)}). Publish ${item.suggestedPath} with a side-by-side table, pricing and pros and cons.`
                : `Lands on ${safePath(item.url)}. Add a side-by-side table, pricing and honest pros and cons.`
            }
            tone="is-live"
          />
        ))}
        {(report.questions || []).slice(0, 3).map((item) => (
          <KeywordRankRow
            key={`question-${item.query}`}
            label="Unanswered question"
            title={item.heading}
            detail={`${formatCount(item.impressions)} impressions, ${formatCount(item.clicks)} clicks`}
            proof={`Add it as a heading on ${safePath(item.url)} with a direct answer underneath.`}
            tone="is-live"
          />
        ))}
        {(report.unseenCrawledPages || []).slice(0, 3).map((url) => (
          <KeywordRankRow
            key={`unseen-${url}`}
            label="No impressions"
            title={safePath(url)}
            detail="Loaded in this audit, absent from Search Console"
            proof="Google showed this page in no search in 28 days. It may not be indexed."
          />
        ))}
      </div>
      <p className="app-card-subtle">
        Checks adapted from the MIT-licensed{" "}
        <a href="https://github.com/Illyism/seo-skills" rel="noreferrer" target="_blank">
          seo-skills
        </a>{" "}
        google-search-console skill by Ilias Ism.
      </p>
    </section>
  );
}
