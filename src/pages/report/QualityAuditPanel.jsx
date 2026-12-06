import { Metric } from "../../components/Metric.jsx";
import { formatCount } from "../../lib/format.js";
import { TableExport } from "../../components/TableExport.jsx";

const pathOf = (url) => {
  try {
    return new URL(url).pathname || "/";
  } catch {
    return url;
  }
};

const ACTIONS = { merge: "Merge", noindex: "Noindex", improve: "Improve" };
const REASONS = {
  lost: "Dropped out of results",
  "rank-slip": "Slipped in rankings",
  "ctr-drop": "Same rank, fewer clicks",
  "demand-drop": "Fewer searches"
};

export default function QualityAuditPanel({ audit }) {
  const helpful = audit?.helpfulness || { score: null, questions: [] };
  const plan = audit?.prunePlan || [];
  const decay = audit?.decay || [];
  const ratio = audit?.qualityRatio;
  const score = helpful.score;
  return (
    <section className="quality-audit-panel" aria-labelledby="quality-audit-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Core update readiness</p>
        <h2 id="quality-audit-title">{score === null ? "Content quality" : `Helpful content score ${score}/100`}</h2>
        <p>
          Google’s own self-assessment questions, answered from what we found on your pages, plus the pages most at risk
          in the next core update.
        </p>
      </div>
      <div className="quality-audit-metrics" aria-label="Content quality summary">
        {score !== null && (
          <Metric label="Helpful content" value={`${score}/100`} tone={score >= 75 ? "good" : "bad"} />
        )}
        {ratio && (
          <Metric
            label="Pages earning clicks"
            value={`${Math.round(ratio.ratio * 100)}%`}
            tone={ratio.ratio >= 0.5 ? "good" : "bad"}
          />
        )}
        <Metric label="Pages to merge, noindex or improve" value={formatCount(audit?.pruneCount || 0)} />
        {audit?.clicksAtRisk !== null && audit?.clicksAtRisk !== undefined && (
          <Metric label="Clicks at risk from pruning" value={formatCount(audit.clicksAtRisk)} />
        )}
        {audit?.hasSearchData && <Metric label="Pages losing clicks" value={formatCount(decay.length)} />}
      </div>
      {!audit?.hasSearchData && (
        <p className="quiet-note">
          Connect Search Console on the Sites page to see the share of pages earning clicks, clicks at risk, why pages
          lost traffic, and noindexed pages Google still shows.
        </p>
      )}
      <TableExport
        filename="helpful-content-questions"
        label="helpful content questions"
        rows={[
          ["Google’s question", "Answer", "Evidence"],
          ...helpful.questions.map((question) => [question.question, question.pass ? "Yes" : "No", question.evidence])
        ]}
      />
      {helpful.questions.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Google’s question</th>
                <th scope="col">Answer</th>
                <th scope="col">Evidence</th>
              </tr>
            </thead>
            <tbody>
              {helpful.questions.map((question) => (
                <tr key={question.id}>
                  <th scope="row">{question.question}</th>
                  <td>{question.pass ? "Yes" : "No"}</td>
                  <td>{question.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TableExport
        filename="prune-plan"
        label="prune plan"
        rows={[
          ["Page", "Action", "Into", ...(audit?.searchComplete ? ["Clicks (90 days)"] : []), "Words"],
          ...plan.map((item) => [
            item.url,
            ACTIONS[item.action] || item.action,
            item.into,
            ...(audit.searchComplete ? [item.clicks || 0] : []),
            item.words
          ])
        ]}
      />
      {plan.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Page</th>
                <th scope="col">Action</th>
                {audit.searchComplete && <th scope="col">Clicks (90 days)</th>}
                <th scope="col">Words</th>
              </tr>
            </thead>
            <tbody>
              {plan.slice(0, 10).map((item) => (
                <tr key={item.url}>
                  <th scope="row">{pathOf(item.url)}</th>
                  <td>
                    {ACTIONS[item.action]}
                    {item.into ? ` into ${pathOf(item.into)}` : ""}
                  </td>
                  {audit.searchComplete && <td>{formatCount(item.clicks || 0)}</td>}
                  <td>{formatCount(item.words)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <TableExport
        filename="pages-losing-clicks"
        label="pages losing clicks"
        rows={[
          ["Page", "Why", "Clicks", "Peak clicks", "Position", "Peak position"],
          ...decay.map((item) => [
            item.url,
            REASONS[item.reason] || item.reason,
            item.clicks,
            item.peakClicks,
            item.position,
            item.peakPosition
          ])
        ]}
      />
      {decay.length > 0 && (
        <div className="search-performance-scroll">
          <table className="search-performance-table">
            <thead>
              <tr>
                <th scope="col">Page losing clicks</th>
                <th scope="col">Why</th>
                <th scope="col">Clicks</th>
                <th scope="col">Position</th>
              </tr>
            </thead>
            <tbody>
              {decay.slice(0, 10).map((item) => (
                <tr key={item.url}>
                  <th scope="row">{pathOf(item.url)}</th>
                  <td>{REASONS[item.reason]}</td>
                  <td>
                    {formatCount(item.clicks)} (was {formatCount(item.peakClicks)})
                  </td>
                  <td>
                    {item.position || "–"} (was {item.peakPosition || "–"})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
