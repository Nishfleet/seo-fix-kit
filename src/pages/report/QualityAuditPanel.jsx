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
const DIMENSIONS = [
  ["experience", "Experience"],
  ["expertise", "Expertise"],
  ["authority", "Authority"],
  ["trust", "Trust"]
];
const INTENTS = {
  informational: "Guides",
  comparison: "Comparisons",
  transactional: "Product pages",
  local: "Location pages"
};
const tone = (value) => (value >= 75 ? "good" : value < 50 ? "bad" : undefined);

export default function QualityAuditPanel({ audit }) {
  const helpful = audit?.helpfulness || { score: null, questions: [] };
  const plan = audit?.prunePlan || [];
  const decay = audit?.decay || [];
  const ratio = audit?.qualityRatio;
  const score = helpful.score;
  const eeat = audit?.eeat;
  const citability = audit?.citability;
  const intents = audit?.intentMismatches || [];
  const cro = audit?.cro;
  return (
    <section className="quality-audit-panel" aria-labelledby="quality-audit-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Core update readiness</p>
        <h2 id="quality-audit-title">{score === null ? "Content quality" : <>Helpful content score {score}/100</>}</h2>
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
                    {item.into ? <> into {pathOf(item.into)}</> : ""}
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
      {eeat && (
        <>
          <h3>E-E-A-T profile</h3>
          <div className="quality-audit-metrics" aria-label="E-E-A-T profile">
            <Metric label="Overall" value={`${eeat.score}/100`} tone={tone(eeat.score)} />
            {DIMENSIONS.map(([key, label]) => (
              <Metric key={key} label={label} value={`${eeat.dimensions[key]}/100`} tone={tone(eeat.dimensions[key])} />
            ))}
          </div>
          <p className="quiet-note">
            Weighted by page type: experience counts most on articles, trust on product and home pages. Clickbait
            titles, undisclosed affiliate links and contradictions cap a page’s score.
          </p>
          {eeat.capped.length > 0 && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Capped page</th>
                    <th scope="col">Score</th>
                    <th scope="col">Why</th>
                  </tr>
                </thead>
                <tbody>
                  {eeat.capped.map((row) => (
                    <tr key={row.url}>
                      <th scope="row">{pathOf(row.url)}</th>
                      <td>{row.score}/100</td>
                      <td>{row.reasons.join(", ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {citability && (
        <>
          <h3>Passages AI answers can quote</h3>
          <div className="quality-audit-metrics" aria-label="Passage citability">
            <Metric label="Sections checked" value={formatCount(citability.blocks)} />
            <Metric label="Average score" value={`${citability.average}/100`} tone={tone(citability.average)} />
            <Metric
              label="Weak sections"
              value={formatCount(citability.weak)}
              tone={citability.weak ? "bad" : "good"}
            />
          </div>
          <p className="quiet-note">
            A heuristic, not a forecast: each H2 or H3 section scores higher when its first sentence answers the
            heading, it runs 120 to 180 words, it names its subject instead of opening with “it” or “this”, and it cites
            a number or source.
          </p>
          <TableExport
            filename="weak-passages"
            label="weak sections"
            rows={[
              ["Page", "Section", "Score", "Fixes", "Suggested opening"],
              ...citability.weakest.map((row) => [row.url, row.heading, row.score, row.fixes.join("; "), row.rewrite])
            ]}
          />
          {citability.weakest.length > 0 && (
            <div className="search-performance-scroll">
              <table className="search-performance-table">
                <thead>
                  <tr>
                    <th scope="col">Section</th>
                    <th scope="col">Score</th>
                    <th scope="col">Fix</th>
                  </tr>
                </thead>
                <tbody>
                  {citability.weakest.map((row) => (
                    <tr key={`${row.url}#${row.heading}`}>
                      <th scope="row">
                        {row.heading}
                        <br />
                        <small>{pathOf(row.url)}</small>
                      </th>
                      <td>{row.score}/100</td>
                      <td>
                        {row.fixes.join("; ")}
                        {row.rewrite && (
                          <>
                            <br />
                            <small>Try: “{row.rewrite}”</small>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      {intents.length > 0 && (
        <>
          <h3>Pages that don’t match the search</h3>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <thead>
                <tr>
                  <th scope="col">Search</th>
                  <th scope="col">Your page</th>
                  <th scope="col">Google shows</th>
                </tr>
              </thead>
              <tbody>
                {intents.map((row) => (
                  <tr key={row.keyword}>
                    <th scope="row">
                      {row.keyword} <small>#{row.position}</small>
                    </th>
                    <td>
                      {INTENTS[row.ownIntent]} ({pathOf(row.url)})
                    </td>
                    <td>
                      {INTENTS[row.serpIntent]} ({row.share}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {cro && (
        <>
          <h3>First screen on key pages</h3>
          <div className="quality-audit-metrics" aria-label="Conversion checks">
            <Metric label="Key pages checked" value={formatCount(cro.checked)} />
            <Metric
              label="No button in first screen"
              value={formatCount(cro.noCta)}
              tone={cro.noCta ? "bad" : "good"}
            />
            <Metric
              label="No clear value proposition"
              value={formatCount(cro.noValue)}
              tone={cro.noValue ? "bad" : "good"}
            />
            <Metric
              label="Forms over 6 fields"
              value={formatCount(cro.longForms)}
              tone={cro.longForms ? "bad" : "good"}
            />
            <Metric
              label="Testimonials or logos"
              value={cro.socialProof ? "Yes" : "No"}
              tone={cro.socialProof ? "good" : "bad"}
            />
          </div>
        </>
      )}
    </section>
  );
}
